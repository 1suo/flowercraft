import { defineStore } from "pinia";
import { ref, computed } from "vue";
import exampleGenotypes from "../data/exampleGenotypes.json";
import { Flower } from "../flower/flower";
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

export const useFlowerStore = defineStore("flower", () => {
  const flowers = ref([]);
  const activeGenotype = ref(decodeDefaultChampionGenotype());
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

  const genotypeFromExample = (example) => {
    return Genotype.fromHexString(example?.genotypeHex || "");
  };

  const setActiveGenotype = (genotype) => {
    activeGenotype.value = genotype;
  };

  const getActiveGenotype = () => {
    return activeGenotype.value;
  };

  const createFlower = (genotype) => {
    const flower = new Flower(genotype, {
      defaultContextAmount: defaultContextAmount.value,
      defaultContextCount: defaultContextCount.value,
    });
    return flower;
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
  };

  const setDefaultContextCount = (count) => {
    const normalized = Math.round(Number(count));
    if (!Number.isFinite(normalized)) return;
    defaultContextCount.value = Math.max(1, Math.min(64, normalized));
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

  const setEnvironmentContextSource = (source) => {
    environmentContextSource.value = Array.isArray(source) ? source : null;
  };

  const getSimulationSettings = () => ({
    contextMode: contextMode.value,
    contextFluxRate: contextFluxRate.value,
    contextSource: environmentContextSource.value,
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
    environmentContextSource: computed(() => environmentContextSource.value),
    exampleGenotypes: computed(() => exampleGenotypeList),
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
    getSimulationSettings,
    createFlower,
    generateGenotype,
    genotypeFromHexString,
    genotypeFromExample,
    setActiveGenotype,
    getActiveGenotype,
    getFlowers,
    deployActiveDna,
    contract,
  };
});
