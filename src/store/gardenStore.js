import { ref } from 'vue';
import { defineStore } from 'pinia';
import { useStore } from './index.js';
import { useFlowerStore } from './flowerStore.js';
import { useLineageStore } from './lineageStore.js';

export const useGardenStore = defineStore('garden', () => {
  const items = ref([]);
  const loading = ref(false);
  const error = ref('');
  const spotCount = ref(1);
  const spotPrice = ref(100);
  const mainStore = useStore();
  const flowerStore = useFlowerStore();
  const lineageStore = useLineageStore();

  const meshCacheKey = (nodeId) => `flowercraft:garden-mesh:${mainStore.profile?.id || 'local'}:${nodeId}`;
  const cacheMesh = (item) => {
    try {
      localStorage.setItem(meshCacheKey(item.nodeId), JSON.stringify({ bakedMesh: item.bakedMesh, age: item.age, updatedAt: item.updatedAt }));
    } catch {
      // Database storage remains authoritative when browser quota is unavailable.
    }
  };
  const cachedMesh = (item) => {
    try {
      const cached = JSON.parse(localStorage.getItem(meshCacheKey(item.nodeId)) || 'null');
      return cached?.bakedMesh || item.bakedMesh;
    } catch {
      return item.bakedMesh;
    }
  };

  const load = async () => {
    loading.value = true;
    error.value = '';
    try {
      const result = await mainStore.lineageAction('listGarden');
      items.value = Array.isArray(result?.items) ? result.items : [];
      spotCount.value = Math.max(1, Number(result?.spotCount) || 1);
      spotPrice.value = Math.max(1, Number(result?.spotPrice) || 100);
      return items.value;
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : 'Garden could not be loaded.';
      throw cause;
    } finally {
      loading.value = false;
    }
  };

  const buySpot = async () => {
    const result = await mainStore.lineageAction('buyGardenSpot');
    spotCount.value = result.spotCount;
    spotPrice.value = result.spotPrice;
    if (mainStore.snapshot) mainStore.snapshot.coins = result.coins;
    return result;
  };

  const place = async (item, slotIndex) => {
    const result = await mainStore.lineageAction('setGardenSlot', { nodeId: item.nodeId, slotIndex });
    items.value = items.value.map((candidate) => ({
      ...candidate,
      slotIndex: candidate.nodeId === item.nodeId ? result.slotIndex : (candidate.slotIndex === result.slotIndex ? null : candidate.slotIndex),
    }));
    return result;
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
    cacheMesh(item);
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
    const loaded = await mainStore.lineageAction('loadNode', { nodeId: item.nodeId });
    flowerStore.setEnvironmentContextSource(loaded.context.source, 'garden');
    const genotype = flowerStore.genotypeFromHexString(loaded.node.genotypeHex);
    const flower = flowerStore.createFlower(genotype);
    flower.previewAutoGrowAge = savedAge;
    flower.previewBakedMesh = cachedMesh(item);
    cacheMesh(item);
    const node = lineageStore.addAcquiredNode(loaded.node, flower, loaded.context.source);
    return node;
  };

  return { items, loading, error, spotCount, spotPrice, load, buySpot, place, bakeSelected, setStatus, remove, openInLab };
});
