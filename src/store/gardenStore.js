import { ref } from 'vue';
import { defineStore } from 'pinia';
import { useStore } from './index.js';
import { useFlowerStore } from './flowerStore.js';
import { useLineageStore } from './lineageStore.js';

export const useGardenStore = defineStore('garden', () => {
  const items = ref([]);
  const loading = ref(false);
  const error = ref('');
  const mainStore = useStore();
  const flowerStore = useFlowerStore();
  const lineageStore = useLineageStore();

  const load = async () => {
    loading.value = true;
    error.value = '';
    try {
      const result = await mainStore.lineageAction('listGarden');
      items.value = Array.isArray(result?.items) ? result.items : [];
      return items.value;
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : 'Garden could not be loaded.';
      throw cause;
    } finally {
      loading.value = false;
    }
  };

  const bakeSelected = async (bakedMesh, stats = {}) => {
    const node = lineageStore.selectedNode;
    if (!node || !bakedMesh) return null;
    await lineageStore.flushPersistence();
    const result = await mainStore.lineageAction('saveGarden', {
      nodeId: node.id,
      bakedMesh,
      age: stats.age,
      cellCount: stats.rootCellCount || stats.cellCount || bakedMesh.vertexCount,
    });
    const item = result.item;
    items.value = [item, ...items.value.filter((candidate) => candidate.nodeId !== item.nodeId && candidate.nodeId !== item.primaryParentNodeId)];
    return item;
  };

  const setStatus = async (item, status) => {
    const result = await mainStore.lineageAction('setGardenStatus', { nodeId: item.nodeId, status });
    items.value = items.value.map((candidate) => candidate.nodeId === item.nodeId ? result.item : candidate);
    return result.item;
  };

  const remove = async (item) => {
    await mainStore.lineageAction('deleteGarden', { nodeId: item.nodeId });
    items.value = items.value.filter((candidate) => candidate.nodeId !== item.nodeId);
    lineageStore.removeLocalNode(item.nodeId);
  };

  const openInLab = async (item) => {
    const savedAge = Math.max(0, Number(item.age) || flowerStore.mutationAutoGrowAge);
    let node = lineageStore.nodes[item.nodeId];
    if (!node) {
      const loaded = await mainStore.lineageAction('loadNode', { nodeId: item.nodeId });
      flowerStore.setEnvironmentContextSource(loaded.context.source, 'garden');
      const genotype = flowerStore.genotypeFromHexString(loaded.node.genotypeHex);
      const flower = flowerStore.createFlower(genotype);
      flower.previewAutoGrowAge = savedAge;
      node = lineageStore.addAcquiredNode(loaded.node, flower, loaded.context.source);
    } else {
      node.flower.previewAutoGrowAge = savedAge;
      lineageStore.select(item.nodeId);
    }
    return node;
  };

  return { items, loading, error, load, bakeSelected, setStatus, remove, openInLab };
});
