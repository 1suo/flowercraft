import { computed, ref } from 'vue';
import { defineStore } from 'pinia';
import { useStore } from './index.js';
import { useFlowerStore } from './flowerStore.js';

const clone = (value) => JSON.parse(JSON.stringify(value));

export const useLineageStore = defineStore('lineage', () => {
  const nodes = ref(/** @type {Record<string, any>} */ ({}));
  const selectedNodeId = ref(/** @type {string|null} */ (null));
  const mintingProgress = ref(/** @type {any} */ (null));
  const mainStore = useStore();
  const flowerStore = useFlowerStore();
  let rootCreation = null;

  const selectedNode = computed(() => selectedNodeId.value ? nodes.value[selectedNodeId.value] || null : null);
  const selectedPath = computed(() => {
    const path = [];
    let node = selectedNode.value;
    const visited = new Set();
    while (node && !visited.has(node.id)) {
      visited.add(node.id);
      path.unshift(node);
      node = node.primaryParentNodeId ? nodes.value[node.primaryParentNodeId] : null;
    }
    return path;
  });
  const childrenByParent = computed(() => Object.values(nodes.value).reduce((result, node) => {
    for (const parentId of node.parentNodeIds || []) {
      (result[parentId] ||= []).push(node);
    }
    return result;
  }, {}));

  const persistContext = async (source, name) => {
    const normalized = clone(source || []);
    if (!normalized.length) throw new Error('A lineage requires a non-empty chemical context.');
    return mainStore.lineageAction('saveContext', { source: normalized, name });
  };

  const storeNode = (serverNode, flower, contextSource) => {
    nodes.value[serverNode.id] = { ...serverNode, flower, contextSource: clone(contextSource || []) };
    selectedNodeId.value = serverNode.id;
    flowerStore.setActiveGenotype(flower.genotype);
    if (contextSource?.length) flowerStore.setEnvironmentContextSource(contextSource, serverNode.contextOverrideId ? 'lineage-override' : 'lineage-inherited');
    return nodes.value[serverNode.id];
  };

  const createRoot = async (flower, contextSource, source = 'generated') => {
    if (rootCreation) return rootCreation;
    rootCreation = (async () => {
      const context = await persistContext(contextSource, 'Lineage root context');
      const result = await mainStore.lineageAction('saveNode', {
        genotypeHex: flower.genotype.toHexString(),
        parentNodeIds: [],
        primaryParentNodeId: null,
        contextOverrideId: context.contextId,
        source,
      });
      return storeNode(result.node, flower, contextSource);
    })();
    try {
      return await rootCreation;
    } finally {
      rootCreation = null;
    }
  };

  const createChild = async (parent, flower, contextOverrideSource = /** @type {any} */ (null), source = 'mutation') => {
    if (!parent) throw new Error('Select a parent generation first.');
    const context = contextOverrideSource?.length
      ? await persistContext(contextOverrideSource, `Generation ${Number(parent.generation || 0) + 1} context`)
      : null;
    const contextSource = contextOverrideSource?.length ? contextOverrideSource : parent.contextSource;
    const result = await mainStore.lineageAction('saveNode', {
      genotypeHex: flower.genotype.toHexString(),
      parentNodeIds: [parent.id],
      primaryParentNodeId: parent.id,
      contextOverrideId: context?.contextId || null,
      source,
    });
    return storeNode(result.node, flower, contextSource);
  };

  const relinkContext = async (node, contextSource) => {
    if (!node) throw new Error('Select a genotype before changing its context.');
    const context = await persistContext(contextSource, `Generation ${node.generation} context`);
    const result = await mainStore.lineageAction('setContext', { nodeId: node.id, contextId: context.contextId });
    for (const updated of result.nodes || []) {
      const local = nodes.value[updated.id];
      if (local) nodes.value[updated.id] = { ...local, ...updated, contextSource: clone(contextSource) };
    }
    flowerStore.setEnvironmentContextSource(contextSource, 'lineage-override');
    return nodes.value[node.id];
  };

  const select = (nodeId) => {
    const node = nodes.value[nodeId];
    if (!node) return null;
    selectedNodeId.value = nodeId;
    flowerStore.setActiveGenotype(node.flower.genotype);
    flowerStore.setEnvironmentContextSource(node.contextSource, node.contextOverrideId ? 'lineage-override' : 'lineage-inherited');
    return node;
  };

  const addAcquiredNode = (serverNode, flower, contextSource) => storeNode(serverNode, flower, contextSource);

  const mintSelected = async (tonConnectUI) => {
    const path = selectedPath.value;
    if (!path.length) throw new Error('No lineage path is selected.');
    const walletAddress = tonConnectUI?.account?.address;
    if (!walletAddress) throw new Error('Connect a TON wallet before minting.');
    const unminted = path.filter((node) => node.tonDnaId === null || node.tonDnaId === undefined);
    for (let index = 0; index < unminted.length; index += 1) {
      const node = unminted[index];
      const primaryParent = node.primaryParentNodeId ? nodes.value[node.primaryParentNodeId] : null;
      if (primaryParent && (primaryParent.tonDnaId === null || primaryParent.tonDnaId === undefined)) {
        throw new Error('Parent DNA must be confirmed before its child can be minted.');
      }
      mintingProgress.value = { current: index + 1, total: unminted.length, generation: node.generation };
      const entry = await flowerStore.deployDna(tonConnectUI, {
        genotype: node.flower.genotype,
        parentDnaIds: primaryParent ? [primaryParent.tonDnaId] : [],
        primaryParentDnaId: primaryParent?.tonDnaId ?? null,
        contextOverrideHash: node.contextOverrideId,
      });
      await mainStore.lineageAction('attachTon', {
        nodeId: node.id,
        tonDnaId: Number(entry.id),
        walletAddress,
      });
      nodes.value[node.id] = { ...node, tonDnaId: Number(entry.id), tonOwnerAddress: walletAddress };
    }
    if (unminted.length) await mainStore.gameAction('recordMint', { nodeId: selectedNodeId.value });
    mintingProgress.value = null;
    return selectedNode.value;
  };

  const reset = () => {
    nodes.value = {};
    selectedNodeId.value = null;
    mintingProgress.value = null;
  };

  return {
    nodes,
    selectedNodeId,
    selectedNode,
    selectedPath,
    childrenByParent,
    mintingProgress,
    createRoot,
    createChild,
    relinkContext,
    addAcquiredNode,
    select,
    mintSelected,
    reset,
  };
});
