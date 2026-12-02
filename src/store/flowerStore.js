import { defineStore } from "pinia";
import { ref, computed } from "vue";
import exampleGenotypes from "../data/exampleGenotypes.json";
import { Flower } from "../flower/flower";
import { Chemical } from "../flower/chemical";
import {
  CONTEXT_CHEMISTRY_VERSION,
  CONTEXT_MATTER_BASIS,
  MAX_CONTEXT_TOTAL_MATTER,
  contextContractFromSource,
  contextSourceFromContract,
  generateContextContract,
  isContextChemistryVersion,
} from "../flower/contextChemistry.js";
import { DeterministicRng, stableHashString } from "../flower/determinism.js";
import { Genotype, Gene } from "../flower/genotype";
import { config } from "../config";
import { Address, beginCell, Cell, Dictionary, storeMessage, toNano } from "@ton/core";
import { TonClient } from "@ton/ton";
import { sha256_sync } from "@ton/crypto";
import { UserRejectsError } from "@tonconnect/sdk";
import {
  DnaStore,
  loadDeployDna,
  storeBuyDna,
  storeDeployDna,
  storeSetDnaPrice,
  storeToggleDnaSale,
} from "./DnaStore_DnaStore.ts";
import { tonMessageAddress } from "../contracts/tonAddress.js";
import { MAX_CHAIN_GENOTYPE_BYTES, nodeIdFromUint128, nodeIdToUint128 } from "../contracts/lineage.js";
import { isDnaStoreProtocolV5 } from "../contracts/tonProtocol.js";
import { paceTonClientGetters, TonRpcRateLimitError } from "../contracts/tonRpc.js";

const phenotypeSelectionModules = import.meta.glob("../flower/phenotypeSelection.js");
const contextAtomMatter = (source = []) => (Array.isArray(source) ? source : []).reduce((sum, item) => {
  const nodes = item?.molecule?.nodes || item?.chemical?.nodes || item?.nodes;
  const atomCount = Array.isArray(nodes) ? nodes.length : 1;
  return sum + atomCount * Math.max(0, Number(item?.quantity ?? item?.amount) || 0);
}, 0);

const validateContextChemistry = (source = []) => {
  if (!Array.isArray(source) || !source.length || source.length > 64) {
    return { ok: false, totalMatter: 0, error: "Context must have 1 to 64 species." };
  }
  const seenIds = new Set();
  for (const item of source) {
    const molecule = item?.molecule;
    const amount = Number(item?.amount);
    const quantity = Number(item?.quantity);
    if (!molecule || !Array.isArray(molecule.nodes) || !molecule.nodes.length) {
      return { ok: false, totalMatter: 0, error: "Invalid context molecule." };
    }
    if (!Number.isFinite(amount) || !Number.isFinite(quantity) || amount <= 0 || amount !== quantity) {
      return { ok: false, totalMatter: 0, error: "Invalid context molecule quantity." };
    }
    if (molecule.id) {
      if (seenIds.has(molecule.id)) return { ok: false, totalMatter: 0, error: "Duplicate molecule id." };
      seenIds.add(molecule.id);
    }
  }
  const totalMatter = contextAtomMatter(source);
  if (!Number.isFinite(totalMatter) || totalMatter <= 0 || totalMatter > MAX_CONTEXT_TOTAL_MATTER) {
    return { ok: false, totalMatter, error: `Context atom matter exceeds ${MAX_CONTEXT_TOTAL_MATTER}.` };
  }
  try {
    contextContractFromSource(source);
    return { ok: true, totalMatter };
  } catch (error) {
    return { ok: false, totalMatter, error: error instanceof Error ? error.message : "Invalid context chemistry." };
  }
};

class DefinitiveTonFailure extends Error {}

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

const uniformGenotypeBytes = (geneCount, geneLength) => (
  8 + geneCount * (4 + Math.ceil(geneLength / 4) * 2)
);
const maxGeneCountForLength = (geneLength) => Math.max(1, Math.min(
  config.genotype.numGenes.max,
  Math.floor((MAX_CHAIN_GENOTYPE_BYTES - 8) / (4 + Math.ceil(geneLength / 4) * 2)),
));
const maxGeneLengthForCount = (geneCount) => {
  for (let length = config.genotype.geneLength.max; length >= 2; length -= 1) {
    if (uniformGenotypeBytes(geneCount, length) <= MAX_CHAIN_GENOTYPE_BYTES) return length;
  }
  return 2;
};

export const useFlowerStore = defineStore("flower", () => {
  const flowers = ref([]);
  const activeGenotype = ref(decodeDefaultChampionGenotype());
  const activeGenotypeSource = ref(activeGenotype.value ? "bundled-champion" : "random");
  const championDefaultLoaded = ref(false);
  const customChemicals = ref([]);
  const contextMode = ref("autoinject");
  const contextFluxRate = ref(0.08);
  const mutationAutoGrowAge = ref(24);
  const mutationGeneRate = ref(0.35);
  const mutationOpcodeRate = ref(0.2);
  const mutationContextEnabled = ref(false);
  const mutationStride = ref("explore");
  const lockShape = ref(false);
  const lockColor = ref(false);
  const secondaryParentNodeId = ref(null);
  const activeFormSummary = ref("");
  const mutationRangeStart = ref(0);
  const mutationRangeEnd = ref(config.genotype.defaults.geneCount * config.genotype.defaults.geneLength);
  const contextMultiplier = ref(1);
  const defaultContextAmount = ref(4);
  const defaultContextCount = ref(12);
  const newLineageGeneCount = ref(config.genotype.defaults.geneCount);
  const newLineageGeneLength = ref(config.genotype.defaults.geneLength);
  const environmentContextSource = ref(null);
  const environmentContextSourceKind = ref("generated");

  const contractAddress = import.meta.env.VITE_DNA_CONTRACT_ADDRESS || "";
  const tonEndpoint = import.meta.env.VITE_TON_RPC_URL || "";
  const tonNetwork = String(import.meta.env.VITE_TON_NETWORK || (tonEndpoint.includes("testnet") ? "testnet" : "mainnet")).toLowerCase();
  // TonConnect CHAIN values are strings in both account and transaction payloads.
  const expectedWalletChain = tonNetwork === "testnet" ? "-3" : "-239";
  const tonApiKey = import.meta.env.VITE_TON_RPC_API_KEY;
  const client = tonEndpoint ? paceTonClientGetters(
    new TonClient({ endpoint: tonEndpoint, apiKey: tonApiKey }),
    { apiKey: tonApiKey },
  ) : null;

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
    quantity: amount,
  });

  let contextGenerationSerial = 0;
  const createGeneratedContextSource = () => {
    const seed = globalThis.crypto?.randomUUID?.()
      || `${Date.now()}:${contextGenerationSerial++}:${Math.random()}`;
    const contract = generateContextContract(seed);
    return contextSourceFromContract(contract);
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
        const amount = Math.max(0.000001, Number(item?.quantity ?? item?.amount) || defaultContextAmount.value);
        return molecule ? {
          molecule,
          amount,
          quantity: amount,
          ...(item?.context && typeof item.context === 'object'
            ? { context: JSON.parse(JSON.stringify(item.context)) }
            : {}),
        } : null;
      })
      .filter(Boolean);
  };

  const cloneContextSource = (source) => {
    const normalized = normalizeContextSource(source);
    if (!normalized?.length) return null;
    return normalized.map((item) => ({
      molecule: JSON.parse(JSON.stringify(item.molecule)),
      amount: item.amount,
      quantity: item.quantity,
      ...(item.context ? { context: JSON.parse(JSON.stringify(item.context)) } : {}),
    }));
  };

  const mergeEquivalentContextSource = (source) => {
    const merged = [];
    const buckets = new Map();
    for (const item of source || []) {
      const chemical = Chemical.fromSerialized(item.molecule);
      const key = chemical.getStructuralKey();
      const bucket = buckets.get(key) || [];
      const existing = bucket.find((candidate) => candidate.chemical.isIsomorphicTo(chemical));
      if (existing) {
        existing.item.amount += item.amount;
        existing.item.quantity = existing.item.amount;
        continue;
      }
      const entry = {
        item: {
          ...item,
          molecule: JSON.parse(JSON.stringify(item.molecule)),
        },
        chemical,
      };
      bucket.push(entry);
      buckets.set(key, bucket);
      merged.push(entry.item);
    }
    return merged;
  };

  const ensureEnvironmentContextSource = () => {
    if (!environmentContextSource.value?.length) {
      environmentContextSource.value = createGeneratedContextSource();
      environmentContextSourceKind.value = "generated";
    }
    return environmentContextSource.value;
  };

  const regenerateEnvironmentContextSource = () => {
    environmentContextSource.value = createGeneratedContextSource();
    environmentContextSourceKind.value = "generated";
    return cloneContextSource(environmentContextSource.value);
  };

  const instantiateEnvironmentContextSource = (source) => (
    (cloneContextSource(source || ensureEnvironmentContextSource()) || []).map((item) => ({
      chemical: Chemical.fromSerialized(item.molecule),
      amount: item.amount,
      ...(item.context ? { context: JSON.parse(JSON.stringify(item.context)) } : {}),
    }))
  );

  const setActiveGenotype = (genotype) => {
    activeGenotype.value = genotype;
    activeGenotypeSource.value = "user";
  };

  const getActiveGenotype = () => {
    return activeGenotype.value;
  };

  const createFlower = (genotype, options = {}) => {
    const creationContextSource = cloneContextSource(options.contextSource || ensureEnvironmentContextSource()) || [];
    const flower = new Flower(genotype, {
      defaultContextAmount: defaultContextAmount.value,
      defaultContextCount: defaultContextCount.value,
      contextSource: instantiateEnvironmentContextSource(creationContextSource),
    });
    flower.creationContextSource = cloneContextSource(creationContextSource) || [];
    return flower;
  };

  const adoptChampionCandidate = (candidate, source, { adoptContext = true } = {}) => {
    const genotype = decodeChampionGenotype(candidate);
    if (!genotype) return false;
    activeGenotype.value = genotype;
    activeGenotypeSource.value = source;
    if (adoptContext && candidate.contextSource?.length) {
      setEnvironmentContextSource(candidate.contextSource, "champion");
    }
    return true;
  };

  const loadCurrentChampionDefault = async ({ adoptContext = true } = {}) => {
    if (championDefaultLoaded.value) return activeGenotype.value;
    championDefaultLoaded.value = true;

    const fetchJson = async (path) => {
      const response = await fetch(`${path}?t=${Date.now()}`, { cache: "no-store" });
      if (!response.ok) throw new Error(`${path} ${response.status}`);
      return response.json();
    };

    try {
      const status = await fetchJson("/evolution/status.json");
      if (adoptChampionCandidate(status?.current || status?.champion || status?.best?.[0], "live-champion", { adoptContext })) {
        return activeGenotype.value;
      }
    } catch {
      // Static/bundled fallback below is expected before any local evaluator run.
    }

    try {
      const best = await fetchJson("/evolution/best.json");
      if (adoptChampionCandidate(best?.examples?.[0] || best?.candidates?.[0], "saved-champion", { adoptContext })) {
        return activeGenotype.value;
      }
    } catch {
      // Bundled fallback below is expected when evolution JSON is unavailable.
    }

    if (!activeGenotype.value && adoptChampionCandidate(exampleGenotypeList[0], "bundled-champion", { adoptContext })) {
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

  const setMutationContextEnabled = (enabled) => {
    mutationContextEnabled.value = Boolean(enabled);
  };

  const setMutationStride = (stride) => {
    if (!["refine", "explore", "wild"].includes(stride)) return;
    mutationStride.value = stride;
  };

  const setLockShape = (locked) => {
    lockShape.value = Boolean(locked);
  };

  const setLockColor = (locked) => {
    lockColor.value = Boolean(locked);
  };

  const setSecondaryParentNodeId = (nodeId) => {
    secondaryParentNodeId.value = nodeId ? String(nodeId) : null;
  };

  const setActiveFormSummary = (summary) => {
    activeFormSummary.value = typeof summary === "string" ? summary : "";
  };

  const createMutatedContextSource = (baseSource, variantIndex = 0, options = {}) => {
    const rawBase = Array.isArray(baseSource) && baseSource.length
      ? baseSource
      : ensureEnvironmentContextSource();
    const cloned = cloneContextSource(rawBase);
    if (!cloned?.length) return createGeneratedContextSource();

    const envelope = rawBase.find((item) => item?.context)?.context;
    const source = cloned.map((item, index) => {
      const amount = Math.max(0.000001, Number(item?.quantity ?? item?.amount) || 0);
      const next = {
        molecule: item.molecule,
        amount,
        quantity: amount,
      };
      if (index === 0) {
        next.context = envelope
          ? JSON.parse(JSON.stringify({
            version: envelope.version || CONTEXT_CHEMISTRY_VERSION,
            mode: envelope.mode || contextMode.value || "autoinject",
            fluxRate: Number.isFinite(Number(envelope.fluxRate)) ? Number(envelope.fluxRate) : contextFluxRate.value,
            ...(envelope.version === CONTEXT_CHEMISTRY_VERSION || !envelope.version
              ? { matterBasis: CONTEXT_MATTER_BASIS }
              : (envelope.matterBasis ? { matterBasis: envelope.matterBasis } : {})),
          }))
          : {
            version: CONTEXT_CHEMISTRY_VERSION,
            mode: contextMode.value || "autoinject",
            fluxRate: contextFluxRate.value,
            matterBasis: CONTEXT_MATTER_BASIS,
          };
      }
      return next;
    });

    const stride = options.stride || mutationStride.value || "explore";
    const amplitude = stride === "refine" ? 0.16 : stride === "wild" ? 0.56 : 0.30;
    const signature = stableHashString(JSON.stringify(source));
    const rng = new DeterministicRng([
      "mutation-context",
      options.seed || "",
      variantIndex,
      stride,
      signature,
    ].join(":"));

    const edits = Math.min(source.length, 1 + Math.floor(rng.next() * 3));
    for (let edit = 0; edit < edits; edit += 1) {
      const target = source[Math.floor(rng.next() * source.length)];
      const multiplier = Math.max(0.25, (1 - amplitude) + rng.next() * amplitude * 2);
      const nextAmount = Math.max(0.000001, Math.floor(target.amount * multiplier * 1e6) / 1e6);
      target.amount = nextAmount;
      target.quantity = nextAmount;
    }

    // Optionally swap one small feedstock molecule for a generated one within budget
    // instead of appending past the 64-atom matter limit.
    const swapChance = stride === "wild" ? 0.65 : stride === "explore" ? 0.35 : 0.15;
    if (source.length >= 2 && rng.next() < swapChance) {
      let smallestIndex = 1;
      let smallestMatter = Infinity;
      for (let i = 1; i < source.length; i += 1) {
        const atomCount = Array.isArray(source[i]?.molecule?.nodes) ? source[i].molecule.nodes.length : 1;
        const matter = atomCount * source[i].amount;
        if (matter < smallestMatter) {
          smallestMatter = matter;
          smallestIndex = i;
        }
      }
      const existingIds = new Set(source.map((entry) => entry?.molecule?.id).filter(Boolean));
      try {
        const donorContract = generateContextContract(`${signature}:${variantIndex}:${stride}:swap`);
        const donorPool = contextSourceFromContract(donorContract)
          .filter((entry) => entry?.molecule?.id && !existingIds.has(entry.molecule.id));
        const donor = donorPool[Math.floor(rng.next() * donorPool.length)];
        if (donor) {
          const donorAtoms = Math.max(1, donor.molecule.nodes.length);
          const slotBudget = Math.max(donorAtoms * 0.25, smallestMatter);
          const nextAmount = Math.max(0.000001, Math.floor((slotBudget / donorAtoms) * 1e6) / 1e6);
          source[smallestIndex] = {
            molecule: JSON.parse(JSON.stringify(donor.molecule)),
            amount: nextAmount,
            quantity: nextAmount,
          };
        }
      } catch {
        // Keep quantity-mutated feedstock if donor generation fails.
      }
    }

    const cap = MAX_CONTEXT_TOTAL_MATTER - 0.0001;
    let totalMatter = contextAtomMatter(source);
    if (totalMatter > MAX_CONTEXT_TOTAL_MATTER) {
      const scale = cap / totalMatter;
      for (const item of source) {
        const scaled = Math.max(0.000001, Math.floor(item.amount * scale * 1e6) / 1e6);
        item.amount = scaled;
        item.quantity = scaled;
      }
      totalMatter = contextAtomMatter(source);
    }

    let safety = 0;
    while (totalMatter > MAX_CONTEXT_TOTAL_MATTER && source.length > 0 && safety < 128) {
      safety += 1;
      const excess = totalMatter - cap;
      let largestIndex = 0;
      let largestMatter = -1;
      for (let i = 0; i < source.length; i += 1) {
        const atoms = Math.max(1, Array.isArray(source[i]?.molecule?.nodes) ? source[i].molecule.nodes.length : 1);
        const matter = atoms * source[i].amount;
        if (matter > largestMatter) {
          largestMatter = matter;
          largestIndex = i;
        }
      }
      const target = source[largestIndex];
      const atoms = Math.max(1, Array.isArray(target?.molecule?.nodes) ? target.molecule.nodes.length : 1);
      const reduced = Math.floor((target.amount - excess / atoms) * 1e6) / 1e6;
      if (reduced >= 0.000001) {
        target.amount = reduced;
        target.quantity = reduced;
      } else if (source.length > 1) {
        const dropIndex = source.length - 1;
        source.splice(dropIndex, 1);
      } else {
        target.amount = Math.max(0.000001, Math.floor((cap / atoms) * 1e6) / 1e6);
        target.quantity = target.amount;
        break;
      }
      totalMatter = contextAtomMatter(source);
    }

    if (validateContextChemistry(source).ok) return source;
    const safeFallback = cloneContextSource(rawBase);
    if (safeFallback?.length) {
      const fallbackMatter = contextAtomMatter(safeFallback);
      if (fallbackMatter > MAX_CONTEXT_TOTAL_MATTER) {
        const scale = cap / fallbackMatter;
        for (const item of safeFallback) {
          const scaled = Math.max(0.000001, Math.floor(item.amount * scale * 1e6) / 1e6);
          item.amount = scaled;
          item.quantity = scaled;
        }
      }
      if (validateContextChemistry(safeFallback).ok) return safeFallback;
    }
    return createGeneratedContextSource();
  };

  const growFlower = async (flower, steps = 1, { streamUpdates = false, maxNewCells = null } = {}) => {
    if (!flower || typeof flower.grow !== "function") return null;
    const totalSteps = Math.max(0, Math.round(Number(steps) || 0));
    const options = maxNewCells === null || maxNewCells === undefined
      ? undefined
      : { maxNewCells: Math.max(0, Math.round(Number(maxNewCells) || 0)) };
    let lastResult = null;
    for (let step = 0; step < totalSteps; step += 1) {
      lastResult = await flower.grow(options);
      if (!streamUpdates && step + 1 < totalSteps) continue;
    }
    return lastResult;
  };

  let activeSelectionWorker = null;
  let activeSelectionCancel = null;
  let selectionWorkerSerial = 0;

  const cancelMutationSelection = () => {
    selectionWorkerSerial += 1;
    if (activeSelectionWorker) {
      try { activeSelectionWorker.terminate(); } catch {}
      activeSelectionWorker = null;
    }
    if (activeSelectionCancel) {
      const cancel = activeSelectionCancel;
      activeSelectionCancel = null;
      cancel();
    }
  };

  const runSelectionInWorker = (payload) => {
    if (typeof Worker === "undefined") return Promise.resolve(null);
    return new Promise((resolve, reject) => {
      let worker = null;
      let settled = false;
      const cleanup = () => {
        if (activeSelectionWorker === worker) activeSelectionWorker = null;
        if (activeSelectionCancel === cancel) activeSelectionCancel = null;
        if (worker) {
          worker.onmessage = null;
          worker.onerror = null;
          try { worker.terminate(); } catch {}
          worker = null;
        }
      };
      const cancel = () => {
        if (settled) return;
        settled = true;
        cleanup();
        const err = new Error("Mutation selection cancelled.");
        err.name = "AbortError";
        reject(err);
      };
      try {
        worker = new Worker(
          new URL("../flower/phenotypeSelectionWorker.js", import.meta.url),
          { type: "module" },
        );
      } catch (error) {
        reject(error);
        return;
      }
      activeSelectionWorker = worker;
      activeSelectionCancel = cancel;
      worker.onmessage = (event) => {
        const data = event?.data || {};
        if (data.requestId != null && data.requestId !== payload.requestId) return;
        if (settled) return;
        settled = true;
        cleanup();
        if (data.error) {
          reject(new Error(data.error));
          return;
        }
        resolve(data.result ?? data);
      };
      worker.onerror = (event) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new Error(event?.message || "Phenotype selection worker failed."));
      };
      worker.postMessage(payload);
    });
  };

  const attachSelectionMetadata = (list, parentSnapshot = null, parentFormLabel = "") => {
    Object.defineProperty(list, "parentSnapshot", {
      value: parentSnapshot || null,
      enumerable: false,
      configurable: true,
    });
    Object.defineProperty(list, "parentFormLabel", {
      value: typeof parentFormLabel === "string" ? parentFormLabel : "",
      enumerable: false,
      configurable: true,
    });
    return list;
  };

  const openMutationSelection = async (options = {}) => {
    const parentNode = options.parentNode || null;
    const parentFlower = options.parentFlower || parentNode?.flower || null;
    const parentGenotype = parentFlower?.genotype || null;
    if (!parentGenotype) return attachSelectionMetadata([]);

    cancelMutationSelection();
    const currentSerial = selectionWorkerSerial;

    const count = Math.max(1, Math.min(16, Math.round(Number(options.count) || 8)));
    const poolSize = Math.max(count, 16);
    const batchId = String(options.batchId || globalThis.crypto?.randomUUID?.() || Date.now());
    const lineageNodes = options.lineageNodes || {};
    const partnerId = options.secondaryParentNodeId ?? secondaryParentNodeId.value;
    const partnerNode = options.secondaryParentNode
      || (partnerId && String(partnerId) !== String(parentNode?.id || "") ? lineageNodes[partnerId] || null : null);
    let secondaryGenotype = null;
    if (partnerNode) {
      secondaryGenotype = partnerNode.flower?.genotype
        || (partnerNode.genotypeHex ? genotypeFromHexString(partnerNode.genotypeHex) : null);
    }

    const expressedSet = new Set();
    const collectGeneIndices = (cellsOrIndices) => {
      if (!cellsOrIndices) return;
      for (const entry of cellsOrIndices) {
        if (Number.isInteger(entry) && entry >= 0) {
          expressedSet.add(entry);
        } else if (entry && typeof entry === "object") {
          const activeIdx = Number(entry.activeGeneIndex);
          const lastIdx = Number(entry.lastExpressionGeneIndex);
          if (Number.isInteger(activeIdx) && activeIdx >= 0) expressedSet.add(activeIdx);
          if (Number.isInteger(lastIdx) && lastIdx >= 0) expressedSet.add(lastIdx);
        }
      }
    };
    collectGeneIndices(options.expressedGeneIndices);
    collectGeneIndices(parentFlower?.getCells?.());
    collectGeneIndices(parentFlower?.cells);
    collectGeneIndices(parentFlower?.expressedGeneIndices);
    collectGeneIndices(parentNode?.specimen?.biology?.cells);
    collectGeneIndices(parentFlower?.previewSpecimenSnapshot?.biology?.cells);

    const baseContextSource = parentNode?.contextSource || ensureEnvironmentContextSource();
    const mutateContext = options.mutateContext ?? mutationContextEnabled.value;
    const stride = options.stride || mutationStride.value;
    const selectionStride = stride === "refine" ? "fine" : stride === "wild" ? "bold" : "explore";
    const serializedContextByIndex = new Map();
    const rawCreateContext = options.createContextForIndex || ((variantIndex) => (
      mutateContext
        ? createMutatedContextSource(baseContextSource, variantIndex, {
          seed: `${batchId}:${parentNode?.id || "root"}`,
          stride,
        })
        : null
    ));
    const createContextForIndex = (variantIndex) => {
      if (!mutateContext) return null;
      if (serializedContextByIndex.has(variantIndex)) return serializedContextByIndex.get(variantIndex);
      const created = rawCreateContext(variantIndex);
      if (Array.isArray(created) && created.length) {
        serializedContextByIndex.set(variantIndex, created);
      }
      return created;
    };
    const settings = getMutationSettings(parentGenotype.getLinearLength());
    const shapeLocked = options.lockShape ?? lockShape.value;
    const colorLocked = options.lockColor ?? lockColor.value;
    const selectionSeed = `${batchId}:${parentNode?.id || "root"}`;
    const resolvedPreviewAge = mutationAutoGrowAge.value;
    const plainParentContextSource = cloneContextSource(baseContextSource) || [];
    const childContextSources = mutateContext
      ? Array.from({ length: poolSize }, (_, variantIndex) => cloneContextSource(createContextForIndex(variantIndex)) || [])
      : null;

    let selectionResult = null;
    let workerCancelled = false;
    if (typeof Worker !== "undefined") {
      try {
        const workerPayload = {
          requestId: `${batchId}:${currentSerial}`,
          parentGenotypeHex: parentGenotype.toHexString(),
          secondaryGenotypeHex: secondaryGenotype
            ? (partnerNode?.genotypeHex || secondaryGenotype.toHexString())
            : null,
          parentContextSource: plainParentContextSource,
          contextMode: parentFlower?.contextMode || contextMode.value,
          contextFluxRate: parentFlower?.contextFluxRate ?? contextFluxRate.value,
          defaultContextAmount: parentFlower?.defaultContextAmount ?? defaultContextAmount.value,
          defaultContextCount: parentFlower?.defaultContextCount ?? defaultContextCount.value,
          expressedGeneIndices: expressedSet.size
            ? [...expressedSet]
            : (parentFlower?.expressedGeneIndices ? [...parentFlower.expressedGeneIndices] : null),
          count,
          screenPoolSize: poolSize,
          previewAge: resolvedPreviewAge,
          stride: selectionStride,
          lockShape: shapeLocked,
          lockColor: colorLocked,
          mutateContext,
          childContextSources,
          seed: selectionSeed,
        };
        selectionResult = await runSelectionInWorker(workerPayload);
      } catch (error) {
        if (error?.name === "AbortError" || currentSerial !== selectionWorkerSerial) {
          workerCancelled = true;
        } else {
          selectionResult = null;
        }
      }
    }

    if (workerCancelled || currentSerial !== selectionWorkerSerial) {
      return attachSelectionMetadata([]);
    }

    if (!selectionResult) {
      try {
        const loader = phenotypeSelectionModules["../flower/phenotypeSelection.js"];
        const selectionModule = loader ? await loader() : null;
        if (typeof selectionModule?.screenDiverseMutationBatch === "function") {
          const screenParentFlower = {
            genotype: parentGenotype,
            genotypeHex: parentGenotype.toHexString(),
            cells: parentFlower?.getCells?.() || parentFlower?.cells || [],
            expressedGeneIndices: expressedSet.size ? expressedSet : (parentFlower?.expressedGeneIndices || null),
            contextSource: baseContextSource,
            contextMode: parentFlower?.contextMode || contextMode.value,
            contextFluxRate: parentFlower?.contextFluxRate ?? contextFluxRate.value,
            defaultContextAmount: parentFlower?.defaultContextAmount ?? defaultContextAmount.value,
            defaultContextCount: parentFlower?.defaultContextCount ?? defaultContextCount.value,
            identityKey: parentFlower?.identityKey || parentNode?.id || "",
          };
          const screenSecondaryFlower = secondaryGenotype
            ? {
              ...(partnerNode?.flower || {}),
              genotype: secondaryGenotype,
              genotypeHex: partnerNode?.genotypeHex || secondaryGenotype.toHexString(),
            }
            : null;
          selectionResult = await selectionModule.screenDiverseMutationBatch({
            parentFlower: screenParentFlower,
            secondaryParentFlower: screenSecondaryFlower,
            count,
            previewAge: resolvedPreviewAge,
            stride: selectionStride,
            lockShape: shapeLocked,
            lockColor: colorLocked,
            mutateContext,
            parentContextSource: baseContextSource,
            createContextForIndex,
            seed: selectionSeed,
          });
        }
      } catch {
        selectionResult = null;
      }
    }

    if (currentSerial !== selectionWorkerSerial) {
      return attachSelectionMetadata([]);
    }

    const screened = Array.isArray(selectionResult)
      ? selectionResult
      : (Array.isArray(selectionResult?.selected) ? selectionResult.selected : (selectionResult?.candidates || []));
    const parentSnapshot = selectionResult?.parentSnapshot || null;
    const parentFormLabel = typeof selectionResult?.parentFormLabel === "string"
      ? selectionResult.parentFormLabel
      : "";

    if (Array.isArray(screened) && screened.length > 0) {
      const hydrated = screened.slice(0, count).map((entry, index) => {
        const genotype = entry?.genotype
          || entry?.flower?.genotype
          || (entry?.genotypeHex ? genotypeFromHexString(entry.genotypeHex) : null)
          || parentGenotype.mutate(settings.geneRate, settings.opcodeRate, settings);
        const contextOverrideSource = mutateContext
          ? (serializedContextByIndex.get(entry?.index ?? index)
            || entry?.contextOverrideSource
            || (Array.isArray(entry?.contextSource) && entry.contextSource.length ? entry.contextSource : null)
            || createContextForIndex(entry?.index ?? index))
          : null;
        const flower = entry?.flower || createFlower(
          genotype,
          contextOverrideSource ? { contextSource: contextOverrideSource } : {},
        );
        if (contextOverrideSource && !flower.creationContextSource?.length) {
          flower.creationContextSource = cloneContextSource(contextOverrideSource) || [];
        }
        flower.previewSpecimenSnapshot = entry?.snapshot
          ? { version: 1, biology: entry.snapshot }
          : (flower.previewSpecimenSnapshot || null);
        flower.traitBadges = Array.isArray(entry?.traitBadges) ? [...entry.traitBadges] : [];
        flower.noveltyPercent = Number.isFinite(Number(entry?.noveltyPercent))
          ? Math.max(0, Math.round(Number(entry.noveltyPercent)))
          : 0;
        flower.formLabel = typeof entry?.formLabel === "string" ? entry.formLabel : "";
        if (entry?.snapshot?.age != null) {
          flower.previewAutoGrowAge = entry.snapshot.age;
        }
        return {
          genotype,
          contextOverrideSource,
          flower,
          metrics: entry?.metrics || {
            diversityScore: entry?.diversityScore ?? null,
            parentDistance: entry?.parentDistance ?? null,
          },
          secondaryParentNodeId: partnerNode?.id || null,
        };
      });
      return attachSelectionMetadata(hydrated, parentSnapshot, parentFormLabel);
    }

    const strideScale = stride === "refine" ? 0.45 : stride === "wild" ? 1.75 : 1.0;
    const geneRate = Math.max(0.04, Math.min(1, settings.geneRate * strideScale + (stride === "wild" ? 0.1 : 0)));
    const opcodeRate = Math.max(0.04, Math.min(1, settings.opcodeRate * strideScale + (stride === "wild" ? 0.08 : 0)));
    const fallbackCandidates = [];
    const seenHex = new Set();
    const maxAttempts = count * 3;
    for (let attempt = 0; attempt < maxAttempts && fallbackCandidates.length < count; attempt += 1) {
      const rng = new DeterministicRng(`selection-fallback:${batchId}:${attempt}`);
      const base = secondaryGenotype
        ? parentGenotype.crossover(secondaryGenotype, { rng })
        : parentGenotype;
      const genotype = base.mutate(geneRate, opcodeRate, { ...settings, rng });
      const hex = genotype.toHexString();
      if (seenHex.has(hex) && attempt < maxAttempts - (count - fallbackCandidates.length)) continue;
      seenHex.add(hex);
      const index = fallbackCandidates.length;
      const contextOverrideSource = mutateContext ? createContextForIndex(index) : null;
      const flower = createFlower(
        genotype,
        contextOverrideSource ? { contextSource: contextOverrideSource } : {},
      );
      flower.traitBadges = [];
      flower.noveltyPercent = 0;
      flower.formLabel = "";
      fallbackCandidates.push({
        genotype,
        contextOverrideSource,
        flower,
        metrics: null,
        secondaryParentNodeId: partnerNode?.id || null,
      });
    }
    return attachSelectionMetadata(fallbackCandidates, null, "");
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
    defaultContextAmount.value = Math.max(1, Math.min(64, normalized));
  };

  const setDefaultContextCount = (count) => {
    const normalized = Math.round(Number(count));
    if (!Number.isFinite(normalized)) return;
    defaultContextCount.value = Math.max(1, Math.min(64, normalized));
  };

  const setNewLineageGeneCount = (count) => {
    const normalized = Math.round(Number(count));
    if (!Number.isFinite(normalized)) return;
    newLineageGeneCount.value = Math.max(1, Math.min(maxGeneCountForLength(newLineageGeneLength.value), normalized));
  };

  const setNewLineageGeneLength = (length) => {
    const normalized = Math.round(Number(length));
    if (!Number.isFinite(normalized)) return;
    newLineageGeneLength.value = Math.max(2, Math.min(maxGeneLengthForCount(newLineageGeneCount.value), normalized));
  };

  const setEnvironmentContextSource = (source, kind = "saved") => {
    const previousEditorEnvelope = kind === "editor"
      ? environmentContextSource.value?.find((item) => item?.context)?.context
      : null;
    const normalized = cloneContextSource(source);
    const envelope = normalized?.find((item) => item?.context)?.context || previousEditorEnvelope;
    const merged = kind === "editor" && normalized?.length
      ? mergeEquivalentContextSource(normalized)
      : normalized;
    const stored = merged?.length ? merged : null;
    if (stored?.length && envelope) {
      for (const item of stored) delete item.context;
      stored[0].context = JSON.parse(JSON.stringify(envelope));
    }
    const hasReplayEnvelope = stored?.some((item) => isContextChemistryVersion(item?.context?.version));
    const contract = hasReplayEnvelope ? contextContractFromSource(stored) : null;
    environmentContextSource.value = stored;
    environmentContextSourceKind.value = stored ? kind : "generated";
    if (hasReplayEnvelope) {
      setContextFluxRate(contract.fluxRate);
      if (["autoinject", "endless", "manual"].includes(contract.mode)) setContextMode(contract.mode);
    }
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

  const contract = client && contractAddress
    ? client.open(DnaStore.fromAddress(Address.parse(contractAddress)))
    : null;
  const contractMessageAddress = contract ? tonMessageAddress(contractAddress, tonNetwork === "testnet") : "";

  const tonConnectionState = (account) => {
    if (!account?.address) return Object.freeze({ connected: false, ready: false, reason: "Connect a TON wallet first." });
    if (!contract) return Object.freeze({ connected: true, ready: false, reason: "DNA contract network is not configured." });
    if (String(account.chain || "") !== String(expectedWalletChain)) {
      return Object.freeze({ connected: true, ready: false, reason: `Switch your wallet to TON ${tonNetwork}, then reconnect it.` });
    }
    try {
      Address.parse(account.address);
    } catch {
      return Object.freeze({ connected: true, ready: false, reason: "Connected TON wallet address is invalid." });
    }
    return Object.freeze({ connected: true, ready: true, reason: "" });
  };

  const requireTon = (tonConnectUI, expectedWalletAddress = '') => {
    const connection = tonConnectionState(tonConnectUI?.account);
    if (!tonConnectUI || typeof tonConnectUI.sendTransaction !== "function" || !connection.connected) throw new Error("Connect a TON wallet before this action.");
    if (!connection.ready) throw new Error(connection.reason);
    const wallet = Address.parse(tonConnectUI.account.address);
    if (expectedWalletAddress && !wallet.equals(Address.parse(expectedWalletAddress))) {
      throw new Error("Connected TON wallet changed before the transaction was submitted.");
    }
    return wallet;
  };

  const sendContractMessage = async (
    tonConnectUI,
    body,
    amount,
    expectedWalletAddress = '',
    validUntil = Math.floor(Date.now() / 1000) + 360,
  ) => {
    requireTon(tonConnectUI, expectedWalletAddress);
    const transactionValidUntil = Number(validUntil);
    if (!Number.isSafeInteger(transactionValidUntil)
      || transactionValidUntil <= Math.floor(Date.now() / 1000)) {
      throw new Error("The TON transaction validity window has expired.");
    }
    const signed = await tonConnectUI.sendTransaction({
      validUntil: transactionValidUntil,
      messages: [{ address: contractMessageAddress, amount: amount.toString(), payload: body.toBoc().toString("base64") }],
    });
    if (!signed?.boc) throw new Error("The wallet did not return a signed TON transaction.");
    return signed;
  };

  const messageHash = (message) => beginCell().store(storeMessage(message)).endCell().hash().toString("hex");

  const waitForWalletBroadcast = async (wallet, signedBoc, attempts = 30) => {
    let signedHash;
    try {
      signedHash = Cell.fromBase64(signedBoc).hash().toString("hex");
    } catch {
      throw new Error("The wallet returned an invalid signed TON transaction.");
    }
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      let transactions = [];
      try {
        transactions = await client.getTransactions(wallet, { limit: 20 });
      } catch {
        // The RPC can briefly lag the wallet broadcast; retry the exact signed message.
      }
      const transaction = transactions.find((candidate) => candidate.inMessage && messageHash(candidate.inMessage) === signedHash);
      if (transaction) {
        if (transaction.description?.aborted) {
          const compute = transaction.description.computePhase;
          const exitCode = compute?.type === "vm" ? compute.exitCode : "unknown";
          throw new DefinitiveTonFailure(`Your wallet rejected the TON transfer on-chain (exit code ${exitCode}).`);
        }
        const contractMessage = transaction.outMessages.values().find((message) => (
          message.info.type === "internal" && message.info.dest.equals(Address.parse(contractAddress))
        ));
        if (!contractMessage) throw new DefinitiveTonFailure("The wallet transaction confirmed but did not send the mint message to the DNA contract.");
        return contractMessage;
      }
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
    throw new Error(`The wallet signed the transaction, but it was not found on TON ${tonNetwork}. Reopen the wallet and check that the transfer was submitted.`);
  };

  const waitForContractExecution = async (wallet, outboundMessage, attempts = 30) => {
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      try {
        const transaction = await client.tryLocateResultTx(
          wallet,
          Address.parse(contractAddress),
          outboundMessage.info.createdLt.toString(),
        );
        if (transaction.description?.aborted) {
          const compute = transaction.description.computePhase;
          const exitCode = compute?.type === "vm" ? compute.exitCode : "unknown";
          throw new DefinitiveTonFailure(`The DNA contract rejected the mint (exit code ${exitCode}).`);
        }
        return transaction;
      } catch (error) {
        if (error instanceof DefinitiveTonFailure) throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
    throw new Error("The wallet transfer is confirmed, but delivery to the DNA contract is still pending.");
  };

  const waitForDna = async (startId, predicate, attempts = 60) => {
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      try {
        const nextId = await contract.getGetNextDnaId();
        for (let id = startId; id < nextId; id += 1n) {
          const entry = await contract.getGetDnaById(id);
          if (predicate(entry)) return entry;
        }
      } catch {
        // TON RPCs can lag or briefly fail after wallet broadcast; keep polling.
      }
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
    throw new Error("TON transaction was sent but confirmation is still pending. Retry mint to recover it without sending a duplicate.");
  };

  const waitForComposition = async (nodeId, contextHash, predicate, attempts = 60) => {
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      try {
        const dnaId = await contract.getGetDnaIdByComposition(nodeId, contextHash);
        if (dnaId !== null) {
          const entry = await contract.getGetDnaById(dnaId);
          if (predicate(entry)) return entry;
          throw new DefinitiveTonFailure("TON registered the composition with data that differs from this mint request.");
        }
      } catch (error) {
        if (error instanceof DefinitiveTonFailure) throw error;
        // TON RPCs can lag or briefly fail after wallet broadcast; keep polling.
      }
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
    throw new Error("TON transaction was sent but composition confirmation is still pending. Retry mint to recover it without sending a duplicate.");
  };

  const deployDna = async (tonConnectUI, options) => {
    const wallet = requireTon(tonConnectUI, options.expectedWalletAddress || '');
    const nodeId = nodeIdToUint128(options.nodeId);
    const genotypeHex = options.genotype?.toHexString?.() || options.genotypeHex;
    if (!genotypeHex) throw new Error("No genotype is available to mint.");
    if (String(genotypeHex).length > MAX_CHAIN_GENOTYPE_BYTES) {
      throw new Error(`This genotype exceeds the ${MAX_CHAIN_GENOTYPE_BYTES}-byte TON mint limit.`);
    }
    const startId = await contract.getGetNextDnaId();
    const requestedContextOverrideHash = options.contextOverrideHash
      ? BigInt(`0x${String(options.contextOverrideHash).replace(/^0x/, "")}`)
      : null;
    const effectiveContextId = String(options.effectiveContextHash || '').replace(/^0x/, '').toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(effectiveContextId)) throw new Error("The selected chemical context identity is invalid.");
    const effectiveContextHash = BigInt(`0x${effectiveContextId}`);
    const thumbnailHashHex = String(options.thumbnailHash || '').replace(/^0x/, '').toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(thumbnailHashHex) || /^0+$/.test(thumbnailHashHex)) {
      throw new Error("Minting requires a published thumbnail for this exact flower composition.");
    }
    const thumbnailHash = BigInt(`0x${thumbnailHashHex}`);
    let expectedParentIds = [...(options.parentDnaIds || [])].map((id) => BigInt(id)).sort((a, b) => a < b ? -1 : a > b ? 1 : 0);
    let expectedPrimaryParentId = options.primaryParentDnaId === null || options.primaryParentDnaId === undefined
      ? null
      : BigInt(options.primaryParentDnaId);
    if (expectedParentIds.length > 2) throw new Error("DNA supports at most two parents.");
    if (requestedContextOverrideHash !== null && requestedContextOverrideHash !== effectiveContextHash) {
      throw new Error("The explicit chemical context does not match the selected composition.");
    }
    const protocol = await contract.getGetProtocolConfig();
    if (!isDnaStoreProtocolV5(protocol)) {
      throw new Error(`The configured DNA contract uses unsupported protocol v${protocol.version}.`);
    }
    if (await contract.getHasNode(nodeId)) {
      const registered = await contract.getGetNodeById(nodeId);
      const genotypeHash = BigInt(`0x${sha256_sync(genotypeHex).toString('hex')}`);
      if (registered.genotypeHash !== genotypeHash) {
        throw new Error("The registered TON node belongs to a different immutable genotype.");
      }
      expectedParentIds = registered.parentDnaIds.keys().sort((a, b) => a < b ? -1 : a > b ? 1 : 0);
      expectedPrimaryParentId = registered.primaryParentDnaId;
    }
    const parents = Dictionary.empty(Dictionary.Keys.BigInt(257), Dictionary.Values.Bool());
    for (const id of expectedParentIds) parents.set(id, true);
    if (!expectedParentIds.length && expectedPrimaryParentId !== null) {
      throw new Error("Root DNA cannot have a primary parent.");
    }
    if (expectedParentIds.length && (expectedPrimaryParentId === null || !parents.has(expectedPrimaryParentId))) {
      throw new Error("Descendant DNA requires a primary parent from its ancestry.");
    }
    const contextExists = await contract.getHasContext(effectiveContextHash);
    const contextData = contextExists ? null : options.contextData;
    if (!contextExists && (typeof contextData !== 'string' || !contextData)) {
      throw new Error("The canonical chemical context is required for its first TON registration.");
    }
    const parentEntries = [];
    for (const parentId of expectedParentIds) {
      let parent;
      try {
        parent = await contract.getGetDnaById(parentId);
      } catch (error) {
        if (error instanceof TonRpcRateLimitError) throw error;
        throw new Error(`Parent DNA ${parentId} does not exist in the configured contract.`);
      }
      if (parent.id !== parentId) {
        throw new Error(`Parent DNA ${parentId} could not be verified in the configured contract.`);
      }
      parentEntries.push(parent);
    }
    const expectedParentNodeIds = [...(options.parentNodeIds || [])].map(String).sort();
    const chainParentNodeIds = parentEntries.map((parent) => nodeIdFromUint128(parent.nodeId)).sort();
    if (JSON.stringify(chainParentNodeIds) !== JSON.stringify(expectedParentNodeIds)) {
      throw new Error("The registered TON ancestry does not match the immutable genotype parents.");
    }
    const expectedPrimaryNodeId = options.primaryParentNodeId == null ? null : String(options.primaryParentNodeId);
    const primaryParent = expectedPrimaryParentId === null
      ? null
      : parentEntries.find((parent) => parent.id === expectedPrimaryParentId) || null;
    if ((primaryParent ? nodeIdFromUint128(primaryParent.nodeId) : null) !== expectedPrimaryNodeId) {
      throw new Error("The registered TON primary parent does not match the immutable genotype ancestry.");
    }
    let contextOverrideHash = requestedContextOverrideHash;
    if (expectedParentIds.length && (
      !primaryParent
      || primaryParent.effectiveContextHash !== effectiveContextHash
      || parentEntries.some((parent) => parent.effectiveContextHash !== primaryParent.effectiveContextHash)
    )) {
      contextOverrideHash = effectiveContextHash;
    }
    if (!expectedParentIds.length && contextOverrideHash === null) contextOverrideHash = effectiveContextHash;
    const message = {
      $$type: "DeployDna",
      queryId: BigInt(Date.now()),
      nodeId,
      dnaData: genotypeHex,
      parentDnaIds: parents,
      primaryParentDnaId: expectedPrimaryParentId,
      contextOverrideHash,
      contextData,
      thumbnailHash,
    };
    const body = beginCell().store(storeDeployDna(message)).endCell();
    const decoded = loadDeployDna(body.beginParse());
    if (decoded.nodeId !== nodeId
      || decoded.dnaData !== genotypeHex
      || decoded.parentDnaIds.size !== parents.size
      || decoded.contextData !== contextData
      || decoded.thumbnailHash !== thumbnailHash) {
      throw new Error("The DNA mint payload could not be encoded safely.");
    }
    if (contextOverrideHash === null && expectedPrimaryParentId !== null) {
      const primaryParent = parentEntries.find((parent) => parent.id === expectedPrimaryParentId);
      if (!primaryParent || primaryParent.effectiveContextHash !== effectiveContextHash) {
        throw new Error("The selected inherited chemical context does not match the primary parent.");
      }
      if (parentEntries.some((parent) => parent.effectiveContextHash !== primaryParent.effectiveContextHash)) {
        throw new Error("Parents with different chemical contexts require an explicit context selection.");
      }
    }
    const mintValue = await contract.getGetMintValue(nodeId, genotypeHex, effectiveContextHash, contextData);
    requireTon(tonConnectUI, wallet.toRawString());
    const preparedResult = await options.onPrepared?.({
      startDnaId: Number(startId),
      parentDnaIds: expectedParentIds.map(Number),
      primaryParentDnaId: expectedPrimaryParentId === null ? null : Number(expectedPrimaryParentId),
      contextOverrideHash: contextOverrideHash === null ? null : contextOverrideHash.toString(16).padStart(64, '0'),
    });
    if (preparedResult?.repeated) {
      throw new Error("This exact mint is already pending confirmation. Retry after its recovery window if it never appears on TON.");
    }
    const cancelPrepared = typeof preparedResult?.cancelPending === 'function'
      ? preparedResult.cancelPending
      : options.onCancelled;
    const transactionValidUntil = Number(preparedResult?.validUntil);
    const currentUnixTime = Math.floor(Date.now() / 1000);
    if (!Number.isSafeInteger(transactionValidUntil)
      || transactionValidUntil <= currentUnixTime + 30
      || transactionValidUntil > currentUnixTime + 600) {
      await cancelPrepared?.().catch(() => {});
      throw new Error("The server returned an invalid or expired TON transaction window. Prepare the mint again.");
    }
    let signed;
    let transactionRequested = false;
    try {
      requireTon(tonConnectUI, wallet.toRawString());
      transactionRequested = true;
      signed = await sendContractMessage(
        tonConnectUI,
        body,
        mintValue,
        wallet.toRawString(),
        transactionValidUntil,
      );
    } catch (error) {
      if (!transactionRequested || error instanceof UserRejectsError) await cancelPrepared?.().catch(() => {});
      throw error;
    }
    try {
      const outboundMessage = await waitForWalletBroadcast(wallet, signed.boc);
      await waitForContractExecution(wallet, outboundMessage);
      return await waitForComposition(nodeId, effectiveContextHash, (entry) => {
        const parentIds = entry.parentDnaIds.keys().sort((a, b) => a < b ? -1 : a > b ? 1 : 0);
        return entry.owner.equals(wallet)
          && entry.nodeId === nodeId
          && entry.dnaData === genotypeHex
          && entry.contextOverrideHash === contextOverrideHash
          && entry.effectiveContextHash === effectiveContextHash
          && entry.thumbnailHash === thumbnailHash
          && entry.primaryParentDnaId === expectedPrimaryParentId
          && parentIds.length === expectedParentIds.length
          && parentIds.every((id, index) => id === expectedParentIds[index]);
      });
    } catch (error) {
      if (error instanceof DefinitiveTonFailure) await cancelPrepared?.().catch(() => {});
      throw error;
    }
  };

  const setDnaPrice = async (tonConnectUI, dnaId, priceNano, expectedWalletAddress = '') => {
    const body = beginCell().store(storeSetDnaPrice({ $$type: "SetDnaPrice", queryId: BigInt(Date.now()), dnaId: BigInt(dnaId), newPrice: BigInt(priceNano) })).endCell();
    return sendContractMessage(tonConnectUI, body, toNano("0.1"), expectedWalletAddress);
  };

  const toggleDnaSale = async (tonConnectUI, dnaId, onSale, expectedWalletAddress = '') => {
    const body = beginCell().store(storeToggleDnaSale({ $$type: "ToggleDnaSale", queryId: BigInt(Date.now()), dnaId: BigInt(dnaId), onSale: Boolean(onSale) })).endCell();
    return sendContractMessage(tonConnectUI, body, toNano("0.1"), expectedWalletAddress);
  };

  const buyDna = async (tonConnectUI, dnaId, priceNano, expectedWalletAddress = '') => {
    const wallet = requireTon(tonConnectUI, expectedWalletAddress);
    const body = beginCell().store(storeBuyDna({ $$type: "BuyDna", queryId: BigInt(Date.now()), dnaId: BigInt(dnaId) })).endCell();
    await sendContractMessage(tonConnectUI, body, BigInt(priceNano) + toNano("0.1"), wallet.toRawString());
    return waitForDna(BigInt(dnaId), (entry) => entry.id === BigInt(dnaId) && entry.owner.equals(wallet), 20);
  };

  const deployActiveDna = (tonConnectUI, options = {}) => deployDna(tonConnectUI, { genotype: activeGenotype.value, parentDnaIds: [], primaryParentDnaId: null, ...options });

  return {
    flowers,
    activeGenotype: computed(() => activeGenotype.value),
    customChemicals,
    contextMode: computed(() => contextMode.value),
    contextFluxRate: computed(() => contextFluxRate.value),
    mutationAutoGrowAge: computed(() => mutationAutoGrowAge.value),
    mutationGeneRate: computed(() => mutationGeneRate.value),
    mutationOpcodeRate: computed(() => mutationOpcodeRate.value),
    mutationContextEnabled: computed(() => mutationContextEnabled.value),
    mutateContextInSelection: computed(() => mutationContextEnabled.value),
    mutationStride: computed(() => mutationStride.value),
    lockShape: computed(() => lockShape.value),
    lockColor: computed(() => lockColor.value),
    secondaryParentNodeId: computed(() => secondaryParentNodeId.value),
    activeFormSummary: computed(() => activeFormSummary.value),
    mutationRangeStart: computed(() => mutationRangeStart.value),
    mutationRangeEnd: computed(() => mutationRangeEnd.value),
    contextMultiplier: computed(() => contextMultiplier.value),
    defaultContextAmount: computed(() => defaultContextAmount.value),
    defaultContextCount: computed(() => defaultContextCount.value),
    newLineageGeneCount: computed(() => newLineageGeneCount.value),
    newLineageGeneLength: computed(() => newLineageGeneLength.value),
    newLineageMaxGeneCount: computed(() => maxGeneCountForLength(newLineageGeneLength.value)),
    newLineageMaxGeneLength: computed(() => maxGeneLengthForCount(newLineageGeneCount.value)),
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
    setMutationContextEnabled,
    setMutateContextInSelection: setMutationContextEnabled,
    setMutationStride,
    setLockShape,
    setLockColor,
    setSecondaryParentNodeId,
    setActiveFormSummary,
    validateContextChemistry,
    createMutatedContextSource,
    openMutationSelection,
    cancelMutationSelection,
    growFlower,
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
    deployDna,
    setDnaPrice,
    toggleDnaSale,
    buyDna,
    tonConnectionState,
    contract,
  };
});
