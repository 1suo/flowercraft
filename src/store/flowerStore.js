import { defineStore } from "pinia";
import { ref, computed } from "vue";
import exampleGenotypes from "../data/exampleGenotypes.json";
import { Flower } from "../flower/flower";
import { Chemical } from "../flower/chemical";
import {
  contextContractFromSource,
  contextSourceFromContract,
  generateContextContract,
  isContextChemistryVersion,
} from "../flower/contextChemistry.js";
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
import { paceTonClientGetters, TonRpcRateLimitError } from "../contracts/tonRpc.js";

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
  const mutationAutoGrowAge = ref(10);
  const mutationGeneRate = ref(0.35);
  const mutationOpcodeRate = ref(0.2);
  const mutationContextEnabled = ref(false);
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
    if (protocol.version !== 5n || protocol.thumbnailCodec !== 0x55n || protocol.thumbnailHashFunction !== 0x12n) {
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
