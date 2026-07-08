import { defineStore } from "pinia";
import { ref, computed } from "vue";
import exampleGenotypes from "../data/exampleGenotypes.json";
import { Flower } from "../flower/flower";
import { Chemical } from "../flower/chemical";
import { Genotype, Gene } from "../flower/genotype";
import { config } from "../config";
import {
  Address,
  Cell,
  toNano,
  beginCell,
  Dictionary,
  TonClient,
} from "@ton/ton";
import { DnaStore } from "./DnaStore_DnaStore.ts";

const exampleGenotypeList = Array.isArray(exampleGenotypes.examples)
  ? exampleGenotypes.examples
  : [];

const decodeDefaultChampionGenotype = () => {
  const championHex = exampleGenotypeList[0]?.genotypeHex;
  if (!championHex) return null;

  try {
    const genotype = Genotype.fromHexString(championHex);
    return genotype.genes.length ? genotype : null;
  } catch {
    return null;
  }
};

const decodeChampionGenotype = (candidate) => {
  if (!candidate?.genotypeHex) return null;
  try {
    const genotype = Genotype.fromHexString(candidate.genotypeHex);
    return genotype.genes.length ? genotype : null;
  } catch {
    return null;
  }
};

export const useFlowerStore = defineStore("flower", () => {
  const flowers = ref([]);
  const activeGenotype = ref(decodeDefaultChampionGenotype());
  const activeGenotypeSource = ref(activeGenotype.value ? "bundled-champion" : "random");
  const championDefaultLoaded = ref(false);
  const customChemicals = ref([]);
  const contextMode = ref("autoinject");
  const contextFluxRate = ref(0.08);
  const mutationAutoGrowAge = ref(10);
  const mutationGeneRate = ref(0.35);
  const mutationOpcodeRate = ref(0.2);
  const mutationRangeStart = ref(0);
  const mutationRangeEnd = ref(config.genotype.defaults.geneCount * config.genotype.defaults.geneLength);
  const contextMultiplier = ref(1);
  const defaultContextAmount = ref(2000);
  const defaultContextCount = ref(12);
  const newLineageGeneCount = ref(config.genotype.defaults.geneCount);
  const newLineageGeneLength = ref(config.genotype.defaults.geneLength);
  const environmentContextSource = ref(null);
  const environmentContextSourceKind = ref("generated");

  const contractAddress = "kQCWMbeNKUUZWzjLEa5t8AoMGnExGS7z1NxBrgx1Jb-DIPO0";
  const client = new TonClient({
    endpoint: "https://testnet.toncenter.com/api/v2/jsonRPC",
  });

  const generateGenotype = (genes) => {
    if (genes) return new Genotype(genes);
    const generatedGenes = [];
    for (let i = 0; i < newLineageGeneCount.value; i++) {
      generatedGenes.push(new Gene(newLineageGeneLength.value));
    }
    return new Genotype(generatedGenes);
  };

  const genotypeFromHexString = (hex) => {
    return Genotype.fromHexString(hex);
  };

  const serializeContextChemical = (chemical, amount) => ({
    molecule: chemical.serialize(),
    amount,
  });

  const createGeneratedContextItem = (index) => {
    const chemical = new Chemical(`env_${index}`);
    chemical.generateRandom(Math.floor(Math.random() * 8) + 2);
    return serializeContextChemical(chemical, defaultContextAmount.value);
  };

  const normalizeContextSource = (source) => {
    if (!Array.isArray(source)) return null;
    return source
      .map((item) => {
        const molecule = item?.molecule
          || item?.chemical?.serialize?.()
          || item?.serialize?.()
          || (Array.isArray(item?.nodes) ? item : null)
          || (item?.notation ? item : null);
        const amount = Math.max(1, Number(item?.amount) || defaultContextAmount.value);
        return molecule ? { molecule, amount } : null;
      })
      .filter(Boolean);
  };

  const cloneContextSource = (source) => {
    const normalized = normalizeContextSource(source);
    if (!normalized?.length) return null;
    return normalized.map((item) => ({
      molecule: JSON.parse(JSON.stringify(item.molecule)),
      amount: item.amount,
    }));
  };

  const ensureEnvironmentContextSource = () => {
    if (!environmentContextSource.value?.length) {
      environmentContextSource.value = Array.from(
        { length: defaultContextCount.value },
        (_, index) => createGeneratedContextItem(index),
      );
      environmentContextSourceKind.value = "generated";
    }
    return environmentContextSource.value;
  };

  const regenerateEnvironmentContextSource = () => {
    environmentContextSource.value = Array.from(
      { length: defaultContextCount.value },
      (_, index) => createGeneratedContextItem(index),
    );
    environmentContextSourceKind.value = "generated";
    return cloneContextSource(environmentContextSource.value);
  };

  const updateGeneratedContextSource = () => {
    if (environmentContextSourceKind.value !== "generated" || !environmentContextSource.value?.length) return;

    const nextSource = environmentContextSource.value
      .slice(0, defaultContextCount.value)
      .map((item) => ({ ...item, amount: defaultContextAmount.value }));

    while (nextSource.length < defaultContextCount.value) {
      nextSource.push(createGeneratedContextItem(nextSource.length));
    }

    environmentContextSource.value = nextSource;
  };

  const instantiateEnvironmentContextSource = (source) => (
    (cloneContextSource(source || ensureEnvironmentContextSource()) || []).map((item) => ({
      chemical: Chemical.fromSerialized(item.molecule),
      amount: item.amount,
    }))
  );

  const setActiveGenotype = (genotype) => {
    activeGenotype.value = genotype;
    activeGenotypeSource.value = "user";
  };

  const getActiveGenotype = () => {
    return activeGenotype.value;
  };

  const createFlower = (genotype) => {
    const creationContextSource = cloneContextSource(ensureEnvironmentContextSource()) || [];
    const flower = new Flower(genotype, {
      defaultContextAmount: defaultContextAmount.value,
      defaultContextCount: defaultContextCount.value,
      contextSource: instantiateEnvironmentContextSource(creationContextSource),
    });
    flower.creationContextSource = cloneContextSource(creationContextSource) || [];
    return flower;
  };

  const adoptChampionCandidate = (candidate, source) => {
    const genotype = decodeChampionGenotype(candidate);
    if (!genotype) return false;
    activeGenotype.value = genotype;
    activeGenotypeSource.value = source;
    if (candidate.contextSource?.length) {
      setEnvironmentContextSource(candidate.contextSource, "champion");
    }
    return true;
  };

  const loadCurrentChampionDefault = async () => {
    if (championDefaultLoaded.value) return activeGenotype.value;
    championDefaultLoaded.value = true;

    const fetchJson = async (path) => {
      const response = await fetch(`${path}?t=${Date.now()}`, { cache: "no-store" });
      if (!response.ok) throw new Error(`${path} ${response.status}`);
      return response.json();
    };

    try {
      const status = await fetchJson("/evolution/status.json");
      if (adoptChampionCandidate(status?.current || status?.champion || status?.best?.[0], "live-champion")) {
        return activeGenotype.value;
      }
    } catch {
      // Static/bundled fallback below is expected before any local evaluator run.
    }

    try {
      const best = await fetchJson("/evolution/best.json");
      if (adoptChampionCandidate(best?.examples?.[0] || best?.candidates?.[0], "saved-champion")) {
        return activeGenotype.value;
      }
    } catch {
      // Bundled fallback below is expected when evolution JSON is unavailable.
    }

    if (!activeGenotype.value && adoptChampionCandidate(exampleGenotypeList[0], "bundled-champion")) {
      return activeGenotype.value;
    }
    return activeGenotype.value;
  };

  const getFlowers = () => {
    return flowers;
  };

  const addCustomChemical = (chemical) => {
    customChemicals.value.push(chemical);
  };

  const removeCustomChemical = (index) => {
    customChemicals.value.splice(index, 1);
  };

  const setContextMode = (mode) => {
    if (!["autoinject", "endless", "manual"].includes(mode)) return;
    contextMode.value = mode;
  };

  const setContextFluxRate = (rate) => {
    const normalized = Number(rate);
    if (!Number.isFinite(normalized)) return;
    contextFluxRate.value = Math.max(0, Math.min(1, normalized));
  };

  const setMutationAutoGrowAge = (age) => {
    const normalized = Math.round(Number(age));
    if (!Number.isFinite(normalized)) return;
    mutationAutoGrowAge.value = Math.max(1, Math.min(1000, normalized));
  };

  const setMutationGeneRate = (rate) => {
    const normalized = Number(rate);
    if (!Number.isFinite(normalized)) return;
    mutationGeneRate.value = Math.max(0, Math.min(1, normalized));
  };

  const setMutationOpcodeRate = (rate) => {
    const normalized = Number(rate);
    if (!Number.isFinite(normalized)) return;
    mutationOpcodeRate.value = Math.max(0, Math.min(1, normalized));
  };

  const setMutationRangeStart = (start) => {
    const normalized = Math.round(Number(start));
    if (!Number.isFinite(normalized)) return;
    mutationRangeStart.value = Math.max(0, Math.min(1000000, normalized));
  };

  const setMutationRangeEnd = (end) => {
    const normalized = Math.round(Number(end));
    if (!Number.isFinite(normalized)) return;
    mutationRangeEnd.value = Math.max(1, Math.min(1000000, normalized));
  };

  const getMutationSettings = (genomeLength = mutationRangeEnd.value) => {
    const maxLength = Math.max(1, Math.round(Number(genomeLength) || mutationRangeEnd.value || 1));
    const rangeStart = Math.max(0, Math.min(maxLength - 1, mutationRangeStart.value));
    const rangeEnd = Math.max(rangeStart + 1, Math.min(maxLength, mutationRangeEnd.value));
    return {
      geneRate: mutationGeneRate.value,
      opcodeRate: mutationOpcodeRate.value,
      rangeStart,
      rangeEnd,
      genomeLength: maxLength,
    };
  };

  const setContextMultiplier = (multiplier) => {
    const normalized = Number(multiplier);
    if (!Number.isFinite(normalized)) return;
    contextMultiplier.value = Math.max(1, Math.min(10, normalized));
  };

  const setDefaultContextAmount = (amount) => {
    const normalized = Math.round(Number(amount));
    if (!Number.isFinite(normalized)) return;
    defaultContextAmount.value = Math.max(100, Math.min(50000, normalized));
    updateGeneratedContextSource();
  };

  const setDefaultContextCount = (count) => {
    const normalized = Math.round(Number(count));
    if (!Number.isFinite(normalized)) return;
    defaultContextCount.value = Math.max(1, Math.min(64, normalized));
    updateGeneratedContextSource();
  };

  const setNewLineageGeneCount = (count) => {
    const normalized = Math.round(Number(count));
    if (!Number.isFinite(normalized)) return;
    newLineageGeneCount.value = Math.max(1, Math.min(128, normalized));
  };

  const setNewLineageGeneLength = (length) => {
    const normalized = Math.round(Number(length));
    if (!Number.isFinite(normalized)) return;
    newLineageGeneLength.value = Math.max(2, Math.min(512, normalized));
  };

  const setEnvironmentContextSource = (source, kind = "saved") => {
    const normalized = cloneContextSource(source);
    const stored = normalized?.length ? normalized : null;
    environmentContextSource.value = stored;
    environmentContextSourceKind.value = stored ? kind : "generated";
    return cloneContextSource(stored);
  };

  const getSimulationSettings = () => ({
    contextMode: contextMode.value,
    contextFluxRate: contextFluxRate.value,
    contextSource: cloneContextSource(ensureEnvironmentContextSource()),
    contextMultiplier: contextMultiplier.value,
    defaultContextAmount: defaultContextAmount.value,
    defaultContextCount: defaultContextCount.value,
    newLineageGeneCount: newLineageGeneCount.value,
    newLineageGeneLength: newLineageGeneLength.value,
    mutationAutoGrowAge: mutationAutoGrowAge.value,
    mutation: getMutationSettings(),
  });

  const contract = client.open(
    DnaStore.fromAddress(Address.parse(contractAddress)),
  );

  const deployActiveDna = async (tonConnectUI) => {
    if (!tonConnectUI) {
      throw new Error("TonConnectUI is not provided.");
    }
    if (typeof tonConnectUI.sendTransaction !== "function") {
      throw new Error("Wallet connection is not ready.");
    }
    if (!activeGenotype.value) {
      throw new Error("No active genotype to deploy.");
    }

    const intKeySerializer = {
      serialize: (src, builder) => builder.storeInt(src, 257),
      parse: (src) => src.loadInt(257),
    };
    const boolValueSerializer = {
      serialize: (src, builder) => builder.storeBit(src),
      parse: (src) => src.loadBit(),
    };
    const dnaIdDict = Dictionary.empty(intKeySerializer, boolValueSerializer);

    const messageBody = beginCell()
      .storeUint(16439539, 32)
      .storeUint(0n, 66) // queryId
      .storeStringRefTail(activeGenotype.value.toHexString())
      .storeDict(dnaIdDict)
      .endCell();

    const transaction = {
      validUntil: Math.floor(Date.now() / 1000) + 360,
      messages: [
        {
          address: contractAddress,
          amount: toNano("0.05").toString(),
          payload: messageBody.toBoc().toString("base64"),
        },
      ],
    };

    const result = await tonConnectUI.sendTransaction(transaction);
    return result;
  };

  return {
    flowers,
    activeGenotype: computed(() => activeGenotype.value),
    customChemicals,
    contextMode: computed(() => contextMode.value),
    contextFluxRate: computed(() => contextFluxRate.value),
    mutationAutoGrowAge: computed(() => mutationAutoGrowAge.value),
    mutationGeneRate: computed(() => mutationGeneRate.value),
    mutationOpcodeRate: computed(() => mutationOpcodeRate.value),
    mutationRangeStart: computed(() => mutationRangeStart.value),
    mutationRangeEnd: computed(() => mutationRangeEnd.value),
    contextMultiplier: computed(() => contextMultiplier.value),
    defaultContextAmount: computed(() => defaultContextAmount.value),
    defaultContextCount: computed(() => defaultContextCount.value),
    newLineageGeneCount: computed(() => newLineageGeneCount.value),
    newLineageGeneLength: computed(() => newLineageGeneLength.value),
    newLineageGenomeLength: computed(() => newLineageGeneCount.value * newLineageGeneLength.value),
    environmentContextSource: computed(() => cloneContextSource(environmentContextSource.value)),
    environmentContextSourceKind: computed(() => environmentContextSourceKind.value),
    activeGenotypeSource: computed(() => activeGenotypeSource.value),
    addCustomChemical,
    removeCustomChemical,
    setContextMode,
    setContextFluxRate,
    setMutationAutoGrowAge,
    setMutationGeneRate,
    setMutationOpcodeRate,
    setMutationRangeStart,
    setMutationRangeEnd,
    getMutationSettings,
    setContextMultiplier,
    setDefaultContextAmount,
    setDefaultContextCount,
    setNewLineageGeneCount,
    setNewLineageGeneLength,
    setEnvironmentContextSource,
    regenerateEnvironmentContextSource,
    getSimulationSettings,
    createFlower,
    generateGenotype,
    genotypeFromHexString,
    setActiveGenotype,
    loadCurrentChampionDefault,
    getActiveGenotype,
    getFlowers,
    deployActiveDna,
    contract,
  };
});
