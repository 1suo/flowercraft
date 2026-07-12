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
  const stateCacheKey = () => `flowercraft:garden-state:${mainStore.profile?.id || 'local'}`;
  const cacheMesh = (item, lineage = null) => {
    try {
      const previous = JSON.parse(localStorage.getItem(meshCacheKey(item.nodeId)) || 'null');
      localStorage.setItem(meshCacheKey(item.nodeId), JSON.stringify({
        ...previous,
        bakedMesh: item.bakedMesh,
        age: item.age,
        updatedAt: item.updatedAt,
        ...(lineage ? { genotypeHex: lineage.node.genotypeHex, contextSource: lineage.contextSource } : {}),
      }));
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
  const cachedLineage = (item) => {
    try { return JSON.parse(localStorage.getItem(meshCacheKey(item.nodeId)) || 'null'); } catch { return null; }
  };
  const persistLocalState = () => {
    try {
      const metadata = items.value.map(({ bakedMesh, specimen, ...item }) => item);
      localStorage.setItem(stateCacheKey(), JSON.stringify({ items: metadata, spotCount: spotCount.value, spotPrice: spotPrice.value }));
    } catch {
      // Server state remains authoritative when browser storage is unavailable.
    }
  };
  const hydrateLocalState = () => {
    try {
      const cached = JSON.parse(localStorage.getItem(stateCacheKey()) || 'null');
      if (!cached || !Array.isArray(cached.items)) return [];
      spotCount.value = Math.max(spotCount.value, Number(cached.spotCount) || 1);
      spotPrice.value = Math.max(1, Number(cached.spotPrice) || 100);
      return cached.items.map((item) => ({ ...item, bakedMesh: cachedMesh(item) })).filter((item) => item.bakedMesh);
    } catch {
      return [];
    }
  };

  const load = async () => {
    loading.value = true;
    error.value = '';
    const locallyStored = hydrateLocalState();
    if (locallyStored.length) items.value = locallyStored;
    try {
      const result = await mainStore.lineageAction('listGarden');
      const serverItems = Array.isArray(result?.items) ? result.items : [];
      const merged = new Map(locallyStored.map((item) => [item.nodeId, item]));
      for (const item of serverItems) merged.set(item.nodeId, { ...merged.get(item.nodeId), ...item });
      items.value = [...merged.values()].sort((a, b) => Number(b.updatedAt) - Number(a.updatedAt));
      for (const item of serverItems) cacheMesh(item);
      spotCount.value = Math.max(spotCount.value, Number(result?.spotCount) || 1);
      spotPrice.value = Math.max(1, Number(result?.spotPrice) || 100);
      persistLocalState();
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
    persistLocalState();
    return result;
  };

  const place = async (item, slotIndex) => {
    const result = await mainStore.lineageAction('setGardenSlot', { nodeId: item.nodeId, slotIndex });
    items.value = items.value.map((candidate) => ({
      ...candidate,
      slotIndex: candidate.nodeId === item.nodeId ? result.slotIndex : (candidate.slotIndex === result.slotIndex ? null : candidate.slotIndex),
    }));
    persistLocalState();
    return result;
  };

  const bakeSelected = async (specimen, stats = {}) => {
    const node = lineageStore.selectedNode;
    if (!node || !specimen?.bakedMesh) return null;
    await lineageStore.flushPersistence();
    const { bakedMesh, ...durableSpecimen } = specimen;
    const existing = items.value.find((candidate) => candidate.nodeId === node.id);
    const userId = String(mainStore.profile?.id || '');
    const optimistic = {
      nodeId: node.id,
      rootNodeId: node.rootNodeId || node.id,
      primaryParentNodeId: node.primaryParentNodeId || null,
      generation: Number(node.generation) || 0,
      tonDnaId: node.tonDnaId ?? null,
      protection: String(node.creatorId) !== userId ? 'acquired' : (node.tonDnaId == null ? 'local' : 'minted'),
      status: 'active',
      age: Number(stats.age) || durableSpecimen.biology?.age || 0,
      cellCount: stats.rootCellCount || stats.cellCount || bakedMesh.vertexCount,
      bakedMesh,
      specimen: durableSpecimen,
      slotIndex: existing?.slotIndex ?? null,
      createdAt: existing?.createdAt || Date.now(),
      updatedAt: Date.now(),
      syncState: 'pending',
    };
    cacheMesh(optimistic, { node, contextSource: node.contextSource || [] });
    items.value = [optimistic, ...items.value.filter((candidate) => candidate.nodeId !== optimistic.nodeId && candidate.nodeId !== optimistic.primaryParentNodeId)];
    persistLocalState();
    try {
      const result = await mainStore.lineageAction('saveGarden', {
        nodeId: node.id,
        bakedMesh,
        specimen: durableSpecimen,
        age: optimistic.age,
        cellCount: optimistic.cellCount,
      });
      items.value = [result.item, ...items.value.filter((candidate) => candidate.nodeId !== result.item.nodeId)];
      persistLocalState();
      return result.item;
    } catch (error) {
      items.value = items.value.map((candidate) => candidate.nodeId === optimistic.nodeId ? { ...candidate, syncState: 'error' } : candidate);
      persistLocalState();
      throw error;
    }
  };

  const setStatus = async (item, status) => {
    const result = await mainStore.lineageAction('setGardenStatus', { nodeId: item.nodeId, status });
    items.value = items.value.map((candidate) => candidate.nodeId === item.nodeId ? result.item : candidate);
    persistLocalState();
    return result.item;
  };

  const remove = async (item) => {
    await mainStore.lineageAction('deleteGarden', { nodeId: item.nodeId });
    items.value = items.value.filter((candidate) => candidate.nodeId !== item.nodeId);
    lineageStore.removeLocalNode(item.nodeId);
    try { localStorage.removeItem(meshCacheKey(item.nodeId)); } catch {}
    persistLocalState();
  };

  const openInLab = async (item) => {
    const savedAge = Math.max(0, Number(item.age) || flowerStore.mutationAutoGrowAge);
    const existing = lineageStore.nodes[item.nodeId];
    if (existing?.flower) {
      existing.flower.previewBakedMesh = cachedMesh(item);
      if (item.specimen?.biology) {
        existing.specimen = { ...item.specimen, bakedMesh: existing.flower.previewBakedMesh };
        existing.flower.previewSpecimenSnapshot = existing.specimen;
        existing.flower.previewAutoGrowAge = item.specimen.biology.age;
        void lineageStore.persistSpecimen(existing.id, existing.specimen).catch(() => {});
      }
      lineageStore.select(existing.id);
      return existing;
    }
    const cached = cachedLineage(item);
    let loaded;
    try {
      loaded = await mainStore.lineageAction('loadNode', { nodeId: item.nodeId });
    } catch (error) {
      if (!cached?.genotypeHex || !Array.isArray(cached.contextSource) || !cached.contextSource.length) throw error;
      loaded = { node: { ...(lineageStore.nodes[item.nodeId] || {}), id: item.nodeId, genotypeHex: cached.genotypeHex, generation: item.generation }, context: { source: cached.contextSource } };
    }
    flowerStore.setEnvironmentContextSource(loaded.context.source, 'garden');
    const genotype = flowerStore.genotypeFromHexString(loaded.node.genotypeHex);
    const flower = flowerStore.createFlower(genotype);
    flower.previewAutoGrowAge = savedAge;
    flower.previewBakedMesh = cachedMesh(item);
    if (item.specimen?.biology) {
      flower.previewSpecimenSnapshot = { ...item.specimen, bakedMesh: flower.previewBakedMesh };
      flower.previewAutoGrowAge = item.specimen.biology.age;
    }
    cacheMesh(item, { node: loaded.node, contextSource: loaded.context.source });
    const node = lineageStore.addAcquiredNode(loaded.node, flower, loaded.context.source);
    if (item.specimen?.biology) await lineageStore.persistSpecimen(node.id, flower.previewSpecimenSnapshot);
    else await lineageStore.attachStoredSpecimen(node);
    return node;
  };

  return { items, loading, error, spotCount, spotPrice, load, buySpot, place, bakeSelected, setStatus, remove, openInLab };
});
