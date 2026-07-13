import { computed, ref } from 'vue';
import { defineStore } from 'pinia';
import { useStore } from './index.js';
import { useFlowerStore } from './flowerStore.js';
import { useLineageStore } from './lineageStore.js';
import { toServerSpecimenRecord } from '../flower/specimenSnapshot.js';

export const useGardenStore = defineStore('garden', () => {
  const items = ref([]);
  const loading = ref(false);
  const error = ref('');
  const spotCount = ref(1);
  const spotPrice = ref(100);
  const mainStore = useStore();
  const flowerStore = useFlowerStore();
  const lineageStore = useLineageStore();
  let relaxationWorker = null;
  const pendingRelaxations = new Map();
  let localStateHydrated = false;
  const inventory = computed(() => {
    const merged = new Map(items.value.map((item) => [item.nodeId, item]));
    for (const node of Object.values(lineageStore.nodes)) {
      const specimen = node.specimen || node.flower?.previewSpecimenSnapshot;
      if (!specimen?.bakedMesh || merged.has(node.id)) continue;
      const userId = String(mainStore.profile?.id || '');
      merged.set(node.id, {
        nodeId: node.id,
        rootNodeId: node.rootNodeId || node.id,
        primaryParentNodeId: node.primaryParentNodeId || null,
        generation: Number(node.generation) || 0,
        tonDnaId: node.tonDnaId ?? null,
        protection: String(node.creatorId) !== userId ? 'acquired' : (node.tonDnaId == null ? 'local' : 'minted'),
        status: 'active',
        age: specimen.biology?.age || 0,
        cellCount: specimen.biology?.cells?.length || specimen.bakedMesh.vertexCount,
        bakedMesh: specimen.bakedMesh,
        specimen,
        slotIndex: null,
        updatedAt: specimen.savedAt || node.updatedAt || node.createdAt,
        localOnly: true,
      });
    }
    return [...merged.values()];
  });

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
    localStateHydrated = false;
    try {
      const cached = JSON.parse(localStorage.getItem(stateCacheKey()) || 'null');
      if (!cached || !Array.isArray(cached.items)) return [];
      localStateHydrated = true;
      spotCount.value = Math.max(spotCount.value, Number(cached.spotCount) || 1);
      spotPrice.value = Math.max(1, Number(cached.spotPrice) || 100);
      return cached.items.map((item) => ({ ...item, bakedMesh: cachedMesh(item) }));
    } catch {
      return [];
    }
  };

  const ensureRelaxationWorker = () => {
    if (relaxationWorker) return relaxationWorker;
    relaxationWorker = new Worker(new URL('../flower/specimenRelaxationWorker.js', import.meta.url), { type: 'module' });
    relaxationWorker.onmessage = async (event) => {
      const { nodeId, specimen, error: workerError } = event.data || {};
      const pending = pendingRelaxations.get(nodeId);
      pendingRelaxations.delete(nodeId);
      if (!pending) return;
      if (workerError || !specimen?.bakedMesh) {
        pending.reject(new Error(workerError || 'Specimen relaxation failed.'));
        return;
      }
      const current = items.value.find((item) => item.nodeId === nodeId);
      if (current) {
        const localItem = { ...current, bakedMesh: specimen.bakedMesh, specimen };
        cacheMesh(localItem);
        items.value = items.value.map((item) => item.nodeId === nodeId ? localItem : item);
        persistLocalState();
        if (lineageStore.nodes[nodeId]) await lineageStore.persistSpecimen(nodeId, specimen).catch(() => {});
      }
      pending.resolve(specimen);
    };
    relaxationWorker.onerror = (event) => {
      const failure = new Error(event.message || 'Specimen relaxation worker failed.');
      for (const pending of pendingRelaxations.values()) pending.reject(failure);
      pendingRelaxations.clear();
      relaxationWorker?.terminate();
      relaxationWorker = null;
    };
    return relaxationWorker;
  };

  const relaxServerItem = (item) => {
    if (item?.bakedMesh || !item?.specimen?.biology) return Promise.resolve(item?.specimen || null);
    if (pendingRelaxations.has(item.nodeId)) return pendingRelaxations.get(item.nodeId).promise;
    let resolve;
    let reject;
    const promise = new Promise((onResolve, onReject) => { resolve = onResolve; reject = onReject; });
    pendingRelaxations.set(item.nodeId, { promise, resolve, reject });
    ensureRelaxationWorker().postMessage({ nodeId: item.nodeId, biology: item.specimen.biology });
    return promise;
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
      for (const item of serverItems) {
        const cached = merged.get(item.nodeId) || items.value.find((candidate) => candidate.nodeId === item.nodeId);
        const localSpecimen = lineageStore.nodes[item.nodeId]?.specimen;
        merged.set(item.nodeId, {
          ...cached,
          ...item,
          bakedMesh: localSpecimen?.bakedMesh || cached?.bakedMesh,
          specimen: localSpecimen?.relaxation ? localSpecimen : item.specimen,
          serverSynced: true,
        });
      }
      items.value = [...merged.values()].sort((a, b) => Number(b.updatedAt) - Number(a.updatedAt));
      spotCount.value = Math.max(spotCount.value, Number(result?.spotCount) || 1);
      spotPrice.value = Math.max(1, Number(result?.spotPrice) || 100);
      persistLocalState();
      for (const item of items.value) if (!item.bakedMesh && item.specimen?.biology) void relaxServerItem(item).catch(() => {});
      return items.value;
    } catch (cause) {
      if (localStateHydrated) {
        error.value = '';
        return items.value;
      }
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
    let serverItem = items.value.find((candidate) => candidate.nodeId === item.nodeId);
    if (slotIndex !== null && !serverItem?.serverSynced) {
      const node = lineageStore.nodes[item.nodeId];
      if (!node) throw new Error('Retained lineage flower is unavailable.');
      await lineageStore.attachStoredSpecimen(node);
      const specimen = node.specimen || node.flower?.previewSpecimenSnapshot;
      if (!specimen?.bakedMesh) throw new Error('Grown flower snapshot is unavailable.');
      await lineageStore.ensurePersisted(node.id);
      const { bakedMesh, ...durableSpecimen } = specimen;
      const saved = await mainStore.lineageAction('saveGarden', {
        nodeId: node.id,
        specimen: toServerSpecimenRecord(durableSpecimen),
        age: specimen.biology?.age || 0,
        cellCount: specimen.biology?.cells?.length || bakedMesh.vertexCount,
      });
      serverItem = {
        ...saved.item,
        bakedMesh,
        specimen,
        preview: saved.item.preview || node.preview || null,
        thumbnailUrl: saved.item.thumbnailUrl || node.thumbnailUrl || null,
        serverSynced: true,
      };
      cacheMesh(serverItem, { node, contextSource: node.contextSource || [] });
      items.value = [serverItem, ...items.value.filter((candidate) => candidate.nodeId !== serverItem.nodeId && candidate.nodeId !== serverItem.primaryParentNodeId)];
    }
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
    await lineageStore.ensurePersisted(node.id);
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
      preview: node.preview || existing?.preview || null,
      thumbnailUrl: node.thumbnailUrl || existing?.thumbnailUrl || null,
      slotIndex: existing?.slotIndex ?? null,
      createdAt: existing?.createdAt || Date.now(),
      updatedAt: Date.now(),
      syncState: 'pending',
      serverSynced: false,
    };
    cacheMesh(optimistic, { node, contextSource: node.contextSource || [] });
    items.value = [optimistic, ...items.value.filter((candidate) => candidate.nodeId !== optimistic.nodeId && candidate.nodeId !== optimistic.primaryParentNodeId)];
    persistLocalState();
    try {
      const result = await mainStore.lineageAction('saveGarden', {
        nodeId: node.id,
        specimen: toServerSpecimenRecord(durableSpecimen),
        age: optimistic.age,
        cellCount: optimistic.cellCount,
      });
      const syncedItem = {
        ...result.item,
        bakedMesh,
        specimen,
        preview: result.item.preview || optimistic.preview,
        thumbnailUrl: result.item.thumbnailUrl || optimistic.thumbnailUrl,
        serverSynced: true,
      };
      items.value = [syncedItem, ...items.value.filter((candidate) => candidate.nodeId !== syncedItem.nodeId)];
      persistLocalState();
      return syncedItem;
    } catch (error) {
      items.value = items.value.map((candidate) => candidate.nodeId === optimistic.nodeId ? { ...candidate, syncState: 'error' } : candidate);
      persistLocalState();
      throw error;
    }
  };

  const setStatus = async (item, status) => {
    const result = await mainStore.lineageAction('setGardenStatus', { nodeId: item.nodeId, status });
    let updated = result.item;
    items.value = items.value.map((candidate) => {
      if (candidate.nodeId !== item.nodeId) return candidate;
      updated = { ...candidate, ...result.item, bakedMesh: candidate.bakedMesh, specimen: candidate.specimen, serverSynced: true };
      return updated;
    });
    persistLocalState();
    return updated;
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
        if (existing.specimen.relaxation && existing.specimen.bakedMesh) void lineageStore.persistSpecimen(existing.id, existing.specimen).catch(() => {});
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
    if (item.specimen?.relaxation && item.bakedMesh) await lineageStore.persistSpecimen(node.id, flower.previewSpecimenSnapshot);
    else await lineageStore.attachStoredSpecimen(node);
    return node;
  };

  return { items, inventory, loading, error, spotCount, spotPrice, load, buySpot, place, bakeSelected, setStatus, remove, openInLab };
});
