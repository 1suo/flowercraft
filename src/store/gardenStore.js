import { computed, ref } from 'vue';
import { defineStore } from 'pinia';
import { useStore } from './index.js';
import { useFlowerStore } from './flowerStore.js';
import { useLineageStore } from './lineageStore.js';
import { toServerSpecimenRecord } from '../flower/specimenSnapshot.js';
import { loadGardenSpecimen, saveGardenSpecimen } from './specimenRepository.js';
import {
  acceptsGardenListing,
  GARDEN_GEOMETRY_CACHE_VERSION,
  gardenGeometryCacheIdentity,
  gardenGeometryCacheKey,
  newestGardenTarget,
  placementRevision as normalizePlacementRevision,
  reconcileGardenItems,
} from '../contracts/gardenState.js';
import { ECONOMY } from '../contracts/economy.js';
import { readMigratedStorage, removeMigratedStorage, writeMigratedStorage } from './storageMigration.js';

const GARDEN_STEP_MS = 60_000;
const CHECKPOINT_STEPS = 10;
const toPlainJson = (value) => value == null ? value : JSON.parse(JSON.stringify(value));

export const useGardenStore = defineStore('garden', () => {
  const items = ref([]);
  const loading = ref(false);
  const error = ref('');
  const spotCount = ref(1);
  const spotPrice = ref(ECONOMY.gardenSpotCoins);
  const placementRevision = ref(0);
  const mainStore = useStore();
  const flowerStore = useFlowerStore();
  const lineageStore = useLineageStore();
  let relaxationWorker = null;
  let growthWorker = null;
  const pendingRelaxations = new Map();
  const pendingGrowth = new Map();
  let localStateHydrated = false;
  const pollenActive = (item) => item?.tonDnaId != null;
  const inventory = computed(() => {
    const merged = new Map(items.value.map((item) => [item.nodeId, item]));
    for (const node of Object.values(lineageStore.nodes)) {
      const specimen = node.specimen || node.flower?.previewSpecimenSnapshot;
      if (!specimen?.bakedMesh || merged.has(node.id)) continue;
      merged.set(node.id, {
        nodeId: node.id,
        rootNodeId: node.rootNodeId || node.id,
        primaryParentNodeId: node.primaryParentNodeId || null,
        generation: Number(node.generation) || 0,
        tonDnaId: node.tonDnaId ?? null,
        contextId: node.selectedContextId,
        compositionId: node.selectedContextId ? `${node.id}~${node.selectedContextId}` : null,
        origin: node.lineageObject?.origin || null,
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

  const stateCacheKey = () => `edenica:garden-state:${mainStore.profile?.id || 'local'}`;
  const geometryInput = (item, specimen) => ({
    userId: String(mainStore.profile?.id || 'local'),
    nodeId: item.nodeId,
    contextId: item.contextId,
    age: specimen?.biology?.age,
    biology: specimen?.biology,
  });
  const exactComposition = (item) => {
    const nodeId = String(item?.nodeId || '');
    const contextId = String(item?.contextId || '');
    if (!nodeId || !contextId) throw new Error('Garden composition identity is unavailable.');
    return { nodeId, contextId };
  };
  const growthBiology = (item, initialize) => initialize
    ? item.targetSpecimen?.biology
    : item.gardenLocalSpecimen?.biology || item.gardenSpecimen?.biology || item.specimen?.biology;
  const hasPendingGrowth = (item) => {
    const { nodeId, contextId } = exactComposition(item);
    return [...pendingGrowth.values()].some((pending) => pending.nodeId === nodeId && pending.contextId === contextId);
  };
  const writeGeometryCache = (item, specimen, bakedMesh, lineage = null) => {
    if (!specimen?.biology || !bakedMesh) return null;
    const input = geometryInput(item, specimen);
    const identity = gardenGeometryCacheIdentity(input);
    const key = gardenGeometryCacheKey(input);
    const previous = JSON.parse(readMigratedStorage(localStorage, key) || 'null');
    writeMigratedStorage(localStorage, key, JSON.stringify({
      ...previous,
      identity,
      bakedMesh,
      updatedAt: item.updatedAt || Date.now(),
      ...(lineage ? { genotypeHex: lineage.node.genotypeHex, contextSource: lineage.contextSource } : {}),
    }));
    return key;
  };
  const readGeometryCache = (item, specimen, storedKey) => {
    try {
      const expectedKey = specimen?.biology ? gardenGeometryCacheKey(geometryInput(item, specimen)) : storedKey;
      if (!expectedKey) return null;
      const cached = JSON.parse(readMigratedStorage(localStorage, expectedKey) || 'null');
      if (!cached?.identity || !cached?.bakedMesh) return null;
      if (Number(cached.identity.cacheVersion) !== GARDEN_GEOMETRY_CACHE_VERSION) return null;
      if (specimen?.biology) {
        const expectedIdentity = gardenGeometryCacheIdentity(geometryInput(item, specimen));
        if (JSON.stringify(cached.identity) !== JSON.stringify(expectedIdentity)) return null;
      }
      return cached;
    } catch {
      return null;
    }
  };
  const cacheMesh = (item, lineage = null, retainedTargetMesh = undefined) => {
    try {
      const currentSpecimen = item.gardenLocalSpecimen || item.gardenSpecimen || item.specimen;
      const currentKey = writeGeometryCache(item, currentSpecimen, item.bakedMesh, lineage);
      if (currentKey) item.geometryCacheKey = currentKey;
      const targetSpecimen = item.targetSpecimen;
      const targetMesh = retainedTargetMesh || targetSpecimen?.bakedMesh;
      const targetKey = writeGeometryCache(item, targetSpecimen, targetMesh, lineage);
      if (targetKey) item.targetGeometryCacheKey = targetKey;
    } catch {
      // Database storage remains authoritative when browser quota is unavailable.
    }
  };
  const cachedMesh = (item) => {
    const specimen = item.gardenLocalSpecimen || item.gardenSpecimen || item.specimen;
    const cached = readGeometryCache(item, specimen, item.geometryCacheKey)?.bakedMesh;
    if (cached) return cached;
    if (specimen?.bakedMesh) return specimen.bakedMesh;
    return specimen?.biology ? null : item.bakedMesh;
  };
  const cachedTargetMesh = (item) => {
    const targetSpecimen = item.targetSpecimen;
    const target = targetSpecimen?.bakedMesh
      || readGeometryCache(item, targetSpecimen, item.targetGeometryCacheKey)?.bakedMesh;
    return target || null;
  };
  const cachedLineage = (item) => {
    const targetSpecimen = item.targetSpecimen || item.specimen;
    return readGeometryCache(item, targetSpecimen, item.targetGeometryCacheKey)
      || readGeometryCache(item, item.gardenLocalSpecimen || item.gardenSpecimen || item.specimen, item.geometryCacheKey);
  };
  const persistLocalState = () => {
    try {
      const metadata = items.value.map(({ bakedMesh, specimen, targetSpecimen, gardenSpecimen, gardenLocalSpecimen, ...item }) => item);
      writeMigratedStorage(localStorage, stateCacheKey(), JSON.stringify({ items: metadata, spotCount: spotCount.value, spotPrice: spotPrice.value, placementRevision: placementRevision.value }));
    } catch {
      // Server state remains authoritative when browser storage is unavailable.
    }
  };
  const hydrateLocalState = () => {
    localStateHydrated = false;
    try {
      const cached = JSON.parse(readMigratedStorage(localStorage, stateCacheKey()) || 'null');
      if (!cached || !Array.isArray(cached.items)) return [];
      localStateHydrated = true;
      spotCount.value = Math.max(spotCount.value, Number(cached.spotCount) || 1);
      spotPrice.value = Math.max(1, Number(cached.spotPrice) || ECONOMY.gardenSpotCoins);
      placementRevision.value = Math.max(placementRevision.value, normalizePlacementRevision(cached.placementRevision));
      return cached.items
        .filter((item) => item?.nodeId && /^[0-9a-f]{64}$/i.test(String(item.contextId || '')))
        .map((item) => ({ ...item, bakedMesh: cachedMesh(item) }));
    } catch {
      return [];
    }
  };

  const ensureRelaxationWorker = () => {
    if (relaxationWorker) return relaxationWorker;
    relaxationWorker = new Worker(new URL('../flower/specimenRelaxationWorker.js', import.meta.url), { type: 'module' });
    relaxationWorker.onmessage = async (event) => {
      const { requestId, nodeId, contextId, specimen, error: workerError } = event.data || {};
      const pending = pendingRelaxations.get(requestId);
      pendingRelaxations.delete(requestId);
      if (!pending) return;
      if (pending.nodeId !== nodeId || pending.contextId !== contextId) {
        pending.reject(new Error('Garden relaxation response did not match its composition.'));
        return;
      }
      if (workerError || !specimen?.bakedMesh) {
        pending.reject(new Error(workerError || 'Specimen relaxation failed.'));
        return;
      }
      const current = items.value.find((item) => item.nodeId === nodeId && item.contextId === contextId);
      const currentSpecimen = current?.gardenLocalSpecimen || current?.gardenSpecimen || current?.specimen;
      let currentKey = null;
      try { if (currentSpecimen?.biology) currentKey = gardenGeometryCacheKey(geometryInput(current, currentSpecimen)); } catch {}
      if (!current || currentKey !== pending.geometryKey) {
        pending.reject(new Error('Garden composition changed during relaxation.'));
        return;
      }
      const localItem = { ...current, bakedMesh: specimen.bakedMesh, specimen };
      cacheMesh(localItem);
      items.value = items.value.map((item) => item.nodeId === nodeId && item.contextId === contextId ? localItem : item);
      persistLocalState();
      await saveGardenSpecimen(String(mainStore.profile?.id || 'local'), nodeId, contextId, specimen).catch(() => {});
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
    const { nodeId, contextId } = exactComposition(item);
    const geometryKey = gardenGeometryCacheKey(geometryInput(item, item.specimen));
    const requestId = `relax:${geometryKey}`;
    if (pendingRelaxations.has(requestId)) return pendingRelaxations.get(requestId).promise;
    let resolve;
    let reject;
    const promise = new Promise((onResolve, onReject) => { resolve = onResolve; reject = onReject; });
    pendingRelaxations.set(requestId, { promise, resolve, reject, nodeId, contextId, geometryKey });
    try {
      ensureRelaxationWorker().postMessage({ requestId, nodeId, contextId, biology: toPlainJson(item.specimen.biology) });
    } catch (error) {
      pendingRelaxations.delete(requestId);
      reject(error);
    }
    return promise;
  };

  const ensureGrowthWorker = () => {
    if (growthWorker) return growthWorker;
    growthWorker = new Worker(new URL('../flower/gardenGrowthWorker.js', import.meta.url), { type: 'module' });
    growthWorker.onmessage = (event) => {
      const pending = pendingGrowth.get(event.data?.requestId);
      if (!pending) return;
      pendingGrowth.delete(event.data.requestId);
      if (pending.nodeId !== event.data?.nodeId || pending.contextId !== event.data?.contextId) {
        pending.reject(new Error('Garden growth response did not match its composition.'));
        return;
      }
      const current = items.value.find((item) => item.nodeId === pending.nodeId && item.contextId === pending.contextId);
      let currentSourceKey = null;
      try {
        const biology = current ? growthBiology(current, pending.initialize) : null;
        if (biology) currentSourceKey = gardenGeometryCacheKey(geometryInput(current, { biology }));
      } catch {}
      if (!current || currentSourceKey !== pending.sourceKey || Number(current.growthRevision) !== pending.growthRevision) {
        pending.reject(new Error('Garden composition changed during growth.'));
        return;
      }
      if (event.data.error) pending.reject(new Error(event.data.error));
      else pending.resolve(event.data);
    };
    growthWorker.onerror = (event) => {
      const failure = new Error(event.message || 'Garden growth worker failed.');
      for (const pending of pendingGrowth.values()) pending.reject(failure);
      pendingGrowth.clear();
      growthWorker?.terminate();
      growthWorker = null;
    };
    return growthWorker;
  };

  const runGrowth = (item, steps, initialize = false) => {
    const { nodeId, contextId } = exactComposition(item);
    const biology = growthBiology(item, initialize);
    if (!biology) return Promise.reject(new Error('Garden biological snapshot is unavailable.'));
    const sourceKey = gardenGeometryCacheKey(geometryInput(item, { biology }));
    const growthRevision = Math.max(0, Number(item.growthRevision) || 0);
    const requestId = `growth:${sourceKey}:${growthRevision}:${Math.max(0, Number(steps) || 0)}:${initialize ? 1 : 0}`;
    if (pendingGrowth.has(requestId)) return pendingGrowth.get(requestId).promise;
    let resolve;
    let reject;
    const promise = new Promise((onResolve, onReject) => { resolve = onResolve; reject = onReject; });
    pendingGrowth.set(requestId, {
      promise, resolve, reject, nodeId, contextId, sourceKey, growthRevision, initialize,
    });
    try {
      ensureGrowthWorker().postMessage({ requestId, nodeId, contextId, biology: toPlainJson(biology), steps, initialize });
    } catch (error) {
      pendingGrowth.delete(requestId);
      reject(error);
    }
    return promise;
  };

  const initializeGrowth = async (item) => {
    if (item.growthInitialized) return item;
    const targetSpecimen = item.targetSpecimen || item.specimen;
    if (!targetSpecimen?.biology) throw new Error('Garden target specimen is unavailable.');
    const targetBakedMesh = targetSpecimen?.bakedMesh || cachedTargetMesh(item) || null;
    const initialized = await runGrowth(item, 0, true);
    const saved = await mainStore.lineageAction('initializeGardenGrowth', {
      nodeId: item.nodeId,
      contextId: item.contextId,
      revision: item.growthRevision,
      specimen: toServerSpecimenRecord(initialized.specimen),
    });
    const updated = {
      ...item,
      ...saved.item,
      specimen: initialized.specimen,
      targetSpecimen,
      gardenSpecimen: initialized.specimen,
      gardenLocalSpecimen: initialized.specimen,
      bakedMesh: initialized.specimen.bakedMesh || null,
      uncheckpointedSteps: 0,
      uncheckpointedPollen: 0,
      uncheckpointedSeeds: 0,
      growthError: '',
    };
    items.value = items.value.map((candidate) => candidate.nodeId === updated.nodeId ? updated : candidate);
    await saveGardenSpecimen(String(mainStore.profile?.id || 'local'), updated.nodeId, updated.contextId, initialized.specimen).catch(() => {});
    cacheMesh(updated, null, targetBakedMesh);
    persistLocalState();
    return updated;
  };

  const checkpoint = async (item) => {
    const steps = Math.max(0, Number(item.uncheckpointedSteps) || 0);
    if (!steps || !item.gardenLocalSpecimen) return item;
    let result;
    try {
      result = await mainStore.lineageAction('checkpointGardenGrowth', {
        nodeId: item.nodeId,
        contextId: item.contextId,
        revision: item.growthRevision,
        steps,
        pollen: item.uncheckpointedPollen || 0,
        seeds: item.uncheckpointedSeeds || 0,
        specimen: toServerSpecimenRecord(item.gardenLocalSpecimen),
      });
    } catch (cause) {
      await load().catch(() => {});
      throw cause;
    }
    const updated = {
      ...item,
      ...result.item,
      bakedMesh: item.gardenLocalSpecimen.bakedMesh,
      gardenLocalSpecimen: item.gardenLocalSpecimen,
      uncheckpointedSteps: 0,
      uncheckpointedPollen: 0,
      uncheckpointedSeeds: 0,
      serverSynced: true,
    };
    items.value = items.value.map((candidate) => candidate.nodeId === item.nodeId ? updated : candidate);
    persistLocalState();
    return updated;
  };

  const advanceDue = async () => {
    for (const original of items.value) {
      let item = items.value.find((candidate) => candidate.nodeId === original.nodeId);
      if (!item || item.status !== 'active' || item.slotIndex == null || hasPendingGrowth(item)) continue;
      if (!item.growthInitialized) {
        try {
          item = await initializeGrowth(item);
        } catch (cause) {
          const message = cause instanceof Error ? cause.message : 'Garden growth could not be initialized.';
          items.value = items.value.map((candidate) => candidate.nodeId === item.nodeId ? { ...candidate, growthError: message } : candidate);
          persistLocalState();
          continue;
        }
      }
      const localSteps = Math.max(0, Number(item.uncheckpointedSteps) || 0);
      const due = Math.floor((Date.now() - Number(item.lastGrowthAt || Date.now())) / GARDEN_STEP_MS) - localSteps;
      if (due <= 0 || Number(item.gardenAge) >= Number(item.targetAge)) continue;
      const stepCount = Math.min(10_000, due, Math.max(0, Number(item.targetAge) - Number(item.gardenAge)));
      try {
        const result = await runGrowth(item, stepCount);
        const specimen = result.specimen;
        item = {
          ...item,
          gardenAge: specimen.biology.age,
          age: specimen.biology.age,
          cellCount: specimen.biology.cells.length,
          gardenLocalSpecimen: specimen,
          bakedMesh: specimen.bakedMesh || null,
          pendingPollen: pollenActive(item) ? (item.pendingPollen || 0) + result.pollen : 0,
          pendingSeeds: (item.pendingSeeds || 0) + result.seeds,
          uncheckpointedSteps: localSteps + result.steps,
          uncheckpointedPollen: (item.uncheckpointedPollen || 0) + result.pollen,
          uncheckpointedSeeds: (item.uncheckpointedSeeds || 0) + result.seeds,
          growthError: '',
        };
        items.value = items.value.map((candidate) => candidate.nodeId === item.nodeId ? item : candidate);
        await saveGardenSpecimen(String(mainStore.profile?.id || 'local'), item.nodeId, item.contextId, specimen).catch(() => {});
        cacheMesh(item);
        persistLocalState();
        if (item.uncheckpointedSteps >= CHECKPOINT_STEPS || item.gardenAge >= item.targetAge) await checkpoint(item);
      } catch (cause) {
        const message = cause instanceof Error ? cause.message : 'Garden growth failed.';
        items.value = items.value.map((candidate) => candidate.nodeId === item.nodeId ? { ...candidate, growthError: message } : candidate);
        persistLocalState();
      }
    }
  };

  const load = async () => {
    loading.value = true;
    error.value = '';
    const locallyStored = hydrateLocalState();
    if (locallyStored.length) items.value = locallyStored;
    try {
      const result = await mainStore.lineageAction('listGarden');
      placementRevision.value = Math.max(placementRevision.value, normalizePlacementRevision(mainStore.gardenPlacementRevision));
      if (!acceptsGardenListing(placementRevision.value, result?.placementRevision)) {
        persistLocalState();
        return items.value;
      }
      const serverItems = Array.isArray(result?.items) ? result.items : [];
      const merged = new Map(locallyStored.map((item) => [item.nodeId, item]));
      for (const item of serverItems) {
        const cached = items.value.find((candidate) => candidate.nodeId === item.nodeId)
          || merged.get(item.nodeId);
        const localNode = lineageStore.nodes[item.nodeId];
        const localSpecimen = localNode?.selectedContextId === item.contextId ? localNode.specimen : null;
        const savedGardenSpecimen = await loadGardenSpecimen(
          String(mainStore.profile?.id || 'local'),
          item.nodeId,
          item.contextId,
        ).catch(() => null);
        const sameRevision = Number(cached?.growthRevision) === Number(item.growthRevision);
        const localSteps = sameRevision ? Math.max(0, Number(cached?.uncheckpointedSteps) || 0) : 0;
        const expectedLocalAge = Number(item.gardenAge) + localSteps;
        const gardenLocalSpecimen = Number(savedGardenSpecimen?.biology?.age) === expectedLocalAge ? savedGardenSpecimen : null;
        const currentSpecimen = gardenLocalSpecimen || item.gardenSpecimen || item.specimen;
        const sameCachedComposition = cached?.contextId === item.contextId;
        const target = newestGardenTarget(
          sameCachedComposition ? cached : null,
          item,
          localSpecimen ? {
            targetAge: localSpecimen.biology?.age,
            targetSpecimen: localSpecimen,
          } : null,
        );
        const currentAge = gardenLocalSpecimen
          ? Math.max(0, Number(gardenLocalSpecimen.biology?.age) || 0)
          : Math.max(0, Number(item.gardenAge) || 0);
        const candidate = {
          ...cached,
          ...item,
          specimen: currentSpecimen,
          targetAge: target.targetAge,
          targetSpecimen: target.targetSpecimen || item.targetSpecimen || localSpecimen || item.specimen,
          gardenSpecimen: currentSpecimen,
          gardenLocalSpecimen,
          gardenAge: currentAge,
          age: currentAge,
          cellCount: currentSpecimen?.biology?.cells?.length || item.cellCount,
          uncheckpointedSteps: gardenLocalSpecimen ? localSteps : 0,
          uncheckpointedPollen: gardenLocalSpecimen ? Math.max(0, Number(cached?.uncheckpointedPollen) || 0) : 0,
          uncheckpointedSeeds: gardenLocalSpecimen ? Math.max(0, Number(cached?.uncheckpointedSeeds) || 0) : 0,
          pendingPollen: pollenActive(item)
            ? Math.max(0, Number(item.pendingPollen) || 0) + (gardenLocalSpecimen ? Math.max(0, Number(cached?.uncheckpointedPollen) || 0) : 0)
            : 0,
          pendingSeeds: Math.max(0, Number(item.pendingSeeds) || 0) + (gardenLocalSpecimen ? Math.max(0, Number(cached?.uncheckpointedSeeds) || 0) : 0),
          serverSynced: true,
        };
        candidate.bakedMesh = gardenLocalSpecimen?.bakedMesh || cachedMesh(candidate) || null;
        merged.set(item.nodeId, candidate);
      }
      const reconciledServer = serverItems.map((item) => merged.get(item.nodeId)).filter(Boolean);
      items.value = reconcileGardenItems(locallyStored, reconciledServer).sort((a, b) => Number(b.updatedAt) - Number(a.updatedAt));
      spotCount.value = Math.max(1, Math.floor(Number(result?.spotCount) || 1));
      spotPrice.value = Math.max(1, Number(result?.spotPrice) || ECONOMY.gardenSpotCoins);
      placementRevision.value = Math.max(placementRevision.value, normalizePlacementRevision(result?.placementRevision));
      persistLocalState();
      for (const item of items.value) if (!item.bakedMesh && (item.gardenSpecimen || item.specimen)?.biology) void relaxServerItem({ ...item, specimen: item.gardenSpecimen || item.specimen }).catch(() => {});
      void advanceDue().catch(() => {});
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
    persistLocalState();
    return result;
  };

  const place = async (item, slotIndex, contextId = null) => {
    let serverItem = items.value.find((candidate) => candidate.nodeId === item.nodeId);
    let placementNodeId = item.nodeId;
    const selectedContextId = String(contextId || lineageStore.nodes[item.nodeId]?.selectedContextId || '');
    if (slotIndex !== null && (!serverItem?.serverSynced || serverItem.contextId !== selectedContextId)) {
      const node = lineageStore.nodes[item.nodeId];
      if (!node) throw new Error('Retained lineage flower is unavailable.');
      await lineageStore.attachStoredSpecimen(node);
      const specimen = node.specimen || node.flower?.previewSpecimenSnapshot;
      if (!specimen?.bakedMesh) throw new Error('Grown flower snapshot is unavailable.');
      const persistedNode = await lineageStore.ensurePersisted(node.id);
      placementNodeId = persistedNode.id;
      const { bakedMesh, ...durableSpecimen } = specimen;
      const saved = await mainStore.lineageAction('saveGarden', {
        nodeId: placementNodeId,
        contextId: selectedContextId,
        specimen: toServerSpecimenRecord(durableSpecimen),
        age: specimen.biology?.age || 0,
        cellCount: specimen.biology?.cells?.length || bakedMesh.vertexCount,
      });
      serverItem = {
        ...saved.item,
        bakedMesh: null,
        specimen: saved.item.gardenSpecimen || null,
        targetSpecimen: specimen,
        gardenSpecimen: saved.item.gardenSpecimen || null,
        gardenLocalSpecimen: null,
        preview: saved.item.preview || persistedNode.preview || node.preview || null,
        thumbnailUrl: saved.item.thumbnailUrl || persistedNode.thumbnailUrl || node.thumbnailUrl || null,
        serverSynced: true,
      };
      cacheMesh(serverItem, { node: persistedNode, contextSource: persistedNode.contextSource || node.contextSource || [] }, bakedMesh);
      items.value = [serverItem, ...items.value.filter((candidate) => candidate.nodeId !== serverItem.nodeId && candidate.nodeId !== serverItem.primaryParentNodeId)];
    }
    if (slotIndex !== null) {
      let placed = items.value.find((candidate) => candidate.nodeId === placementNodeId);
      if (placed && !placed.growthInitialized) await initializeGrowth(placed);
    }
    const result = await mainStore.lineageAction('setGardenSlot', {
      nodeId: placementNodeId,
      contextId: selectedContextId,
      slotIndex,
    });
    if (!acceptsGardenListing(placementRevision.value, result.placementRevision)) return result;
    placementRevision.value = normalizePlacementRevision(result.placementRevision);
    items.value = items.value.map((candidate) => ({
      ...candidate,
      slotIndex: candidate.nodeId === placementNodeId ? result.slotIndex : (result.slotIndex !== null && candidate.slotIndex === result.slotIndex ? null : candidate.slotIndex),
      ...(candidate.nodeId === placementNodeId ? { lastGrowthAt: result.lastGrowthAt } : {}),
    }));
    persistLocalState();
    return result;
  };

  const bakeSelected = async (specimen, stats = {}) => {
    const selectedNode = lineageStore.selectedNode;
    if (!selectedNode || !specimen?.bakedMesh) return null;
    const node = await lineageStore.ensurePersisted(selectedNode.id);
    const { bakedMesh, ...durableSpecimen } = specimen;
    const existing = items.value.find((candidate) => candidate.nodeId === node.id);
    const currentSpecimen = existing?.gardenLocalSpecimen || existing?.gardenSpecimen || null;
    const currentMesh = currentSpecimen ? cachedMesh({ ...existing, specimen: currentSpecimen }) : null;
    const target = newestGardenTarget(
      {
        targetAge: Number(stats.age) || durableSpecimen.biology?.age || 0,
        targetSpecimen: specimen,
      },
      existing?.contextId === node.selectedContextId ? existing : null,
    );
    const targetMesh = target.targetSpecimen === specimen
      ? bakedMesh
      : cachedTargetMesh(existing);
    const optimistic = {
      ...existing,
      nodeId: node.id,
      rootNodeId: node.rootNodeId || node.id,
      primaryParentNodeId: node.primaryParentNodeId || null,
      generation: Number(node.generation) || 0,
      tonDnaId: node.tonDnaId ?? null,
      contextId: node.selectedContextId,
      compositionId: node.selectedContextId ? `${node.id}~${node.selectedContextId}` : null,
      origin: node.lineageObject?.origin || null,
      status: 'active',
      age: Math.max(0, Number(existing?.gardenAge ?? existing?.age) || 0),
      gardenAge: Math.max(0, Number(existing?.gardenAge ?? existing?.age) || 0),
      targetAge: target.targetAge,
      cellCount: stats.rootCellCount || stats.cellCount || bakedMesh.vertexCount,
      bakedMesh: currentMesh,
      specimen: currentSpecimen,
      targetSpecimen: target.targetSpecimen || specimen,
      gardenSpecimen: existing?.gardenSpecimen || currentSpecimen,
      gardenLocalSpecimen: existing?.gardenLocalSpecimen || null,
      preview: node.preview || existing?.preview || null,
      thumbnailUrl: node.thumbnailUrl || existing?.thumbnailUrl || null,
      slotIndex: existing?.slotIndex ?? null,
      createdAt: existing?.createdAt || Date.now(),
      updatedAt: Date.now(),
      syncState: 'pending',
      serverSynced: false,
    };
    cacheMesh(optimistic, { node, contextSource: node.contextSource || [] }, targetMesh);
    items.value = [optimistic, ...items.value.filter((candidate) => candidate.nodeId !== optimistic.nodeId && candidate.nodeId !== optimistic.primaryParentNodeId)];
    persistLocalState();
    let syncedItem;
    try {
      const result = await mainStore.lineageAction('saveGarden', {
        nodeId: node.id,
        contextId: node.selectedContextId,
        specimen: toServerSpecimenRecord(durableSpecimen),
        age: optimistic.targetAge,
        cellCount: optimistic.cellCount,
      });
      placementRevision.value = Math.max(placementRevision.value, normalizePlacementRevision(result.placementRevision));
      const preserveLocalGrowth = Boolean(
        existing?.gardenLocalSpecimen?.biology
        && Number(existing.growthRevision) === Number(result.item.growthRevision),
      );
      const syncedCurrentSpecimen = preserveLocalGrowth
        ? existing.gardenLocalSpecimen
        : result.item.gardenSpecimen || null;
      const syncedAge = preserveLocalGrowth
        ? Math.max(0, Number(syncedCurrentSpecimen.biology.age) || 0)
        : Math.max(0, Number(result.item.gardenAge) || 0);
      const syncedTarget = newestGardenTarget(optimistic, result.item);
      syncedItem = {
        ...optimistic,
        ...result.item,
        bakedMesh: preserveLocalGrowth ? currentMesh : null,
        specimen: syncedCurrentSpecimen,
        targetAge: syncedTarget.targetAge,
        targetSpecimen: syncedTarget.targetSpecimen || optimistic.targetSpecimen,
        gardenSpecimen: result.item.gardenSpecimen || null,
        gardenLocalSpecimen: preserveLocalGrowth ? existing.gardenLocalSpecimen : null,
        gardenAge: syncedAge,
        age: syncedAge,
        cellCount: syncedCurrentSpecimen?.biology?.cells?.length || result.item.cellCount,
        pendingPollen: preserveLocalGrowth ? existing.pendingPollen : result.item.pendingPollen,
        pendingSeeds: preserveLocalGrowth ? existing.pendingSeeds : result.item.pendingSeeds,
        preview: result.item.preview || optimistic.preview,
        thumbnailUrl: result.item.thumbnailUrl || optimistic.thumbnailUrl,
        serverSynced: true,
      };
      cacheMesh(syncedItem, { node, contextSource: node.contextSource || [] }, targetMesh);
      items.value = [syncedItem, ...items.value.filter((candidate) => candidate.nodeId !== syncedItem.nodeId)];
      persistLocalState();
    } catch (error) {
      items.value = items.value.map((candidate) => candidate.nodeId === optimistic.nodeId ? { ...candidate, syncState: 'error' } : candidate);
      persistLocalState();
      throw error;
    }
    return syncedItem.slotIndex != null && !syncedItem.growthInitialized
      ? await initializeGrowth(syncedItem)
      : syncedItem;
  };

  const resetPlacement = async (item) => {
    const current = items.value.find((candidate) => candidate.nodeId === item.nodeId);
    if (!current) throw new Error('Garden flower is unavailable.');
    const initialized = await runGrowth(current, 0, true).catch(() => null);
    const targetSpecimen = current.targetSpecimen || current.specimen;
    const targetBakedMesh = targetSpecimen?.bakedMesh || cachedTargetMesh(current) || null;
    const result = await mainStore.lineageAction('resetGardenPlacement', {
      nodeId: current.nodeId,
      contextId: current.contextId,
      revision: current.growthRevision,
      ...(initialized?.specimen ? { specimen: toServerSpecimenRecord(initialized.specimen) } : {}),
    });
    const resetSpecimen = initialized?.specimen || result.item?.gardenSpecimen || null;
    placementRevision.value = Math.max(placementRevision.value, normalizePlacementRevision(result.placementRevision));
    const updated = {
      ...current,
      ...result.item,
      slotIndex: null,
      specimen: resetSpecimen,
      targetSpecimen,
      gardenSpecimen: resetSpecimen,
      gardenLocalSpecimen: resetSpecimen,
      bakedMesh: resetSpecimen?.bakedMesh || null,
      uncheckpointedSteps: 0,
      uncheckpointedPollen: 0,
      uncheckpointedSeeds: 0,
    };
    items.value = items.value.map((candidate) => candidate.nodeId === current.nodeId ? updated : candidate);
    if (resetSpecimen) await saveGardenSpecimen(String(mainStore.profile?.id || 'local'), current.nodeId, current.contextId, resetSpecimen).catch(() => {});
    cacheMesh(updated, null, targetBakedMesh);
    persistLocalState();
    return updated;
  };

  const pausePlacement = async (item) => {
    let current = items.value.find((candidate) => candidate.nodeId === item?.nodeId);
    if (!current) throw new Error('Garden flower is unavailable.');
    if (current.uncheckpointedSteps) current = await checkpoint(current);
    const result = await mainStore.lineageAction('setGardenSlot', {
      nodeId: current.nodeId,
      contextId: current.contextId,
      slotIndex: null,
    });
    if (acceptsGardenListing(placementRevision.value, result.placementRevision)) {
      placementRevision.value = normalizePlacementRevision(result.placementRevision);
    }
    const updated = {
      ...current,
      slotIndex: null,
      lastGrowthAt: null,
      updatedAt: result.updatedAt || Date.now(),
    };
    items.value = items.value.map((candidate) => candidate.nodeId === current.nodeId ? updated : candidate);
    persistLocalState();
    return updated;
  };

  const forgetNodes = (nodeIds) => {
    const removed = new Set(nodeIds || []);
    if (!removed.size) return;
    for (const item of items.value) {
      if (!removed.has(item.nodeId)) continue;
      try {
        if (item.geometryCacheKey) removeMigratedStorage(localStorage, item.geometryCacheKey);
        if (item.targetGeometryCacheKey) removeMigratedStorage(localStorage, item.targetGeometryCacheKey);
      } catch {}
    }
    items.value = items.value.filter((item) => !removed.has(item.nodeId));
    persistLocalState();
  };

  const openInLab = async (item) => {
    const savedAge = Math.max(0, Number(item.targetAge ?? item.age) || flowerStore.mutationAutoGrowAge);
    let existing = lineageStore.nodes[item.nodeId];
    if (existing?.flower) {
      if (item.contextId && existing.selectedContextId !== item.contextId) {
        const context = (existing.contextLibrary || []).find((candidate) => candidate.id === item.contextId);
        if (!context?.source?.length) throw new Error('The Garden placement context is unavailable in this workspace.');
        await lineageStore.relinkContext(existing, context.source, { contextId: item.contextId, name: context.name });
        existing = lineageStore.nodes[item.nodeId];
      }
      const targetSpecimen = item.targetSpecimen || existing.specimen;
      const retainedMeshMatchesTarget = Number(existing.specimen?.biology?.age) === Number(targetSpecimen?.biology?.age);
      const targetMesh = (retainedMeshMatchesTarget ? existing.specimen?.bakedMesh : null) || cachedTargetMesh(item);
      existing.flower.previewBakedMesh = targetMesh || null;
      if (targetSpecimen?.biology) {
        existing.specimen = { ...targetSpecimen, ...(targetMesh ? { bakedMesh: targetMesh } : {}) };
        existing.flower.previewSpecimenSnapshot = existing.specimen;
        existing.flower.previewAutoGrowAge = targetSpecimen.biology.age;
        if (existing.specimen.relaxation && existing.specimen.bakedMesh) void lineageStore.persistSpecimen(existing.id, existing.specimen).catch(() => {});
      }
      lineageStore.select(existing.id);
      return existing;
    }
    const cached = cachedLineage(item);
    let loaded;
    try {
      if (item.contextId) await mainStore.lineageAction('setContext', { nodeId: item.nodeId, contextId: item.contextId });
      loaded = await mainStore.lineageAction('loadNode', { nodeId: item.nodeId });
    } catch (error) {
      if (!cached?.genotypeHex || !Array.isArray(cached.contextSource) || !cached.contextSource.length) throw error;
      loaded = { node: { ...(lineageStore.nodes[item.nodeId] || {}), id: item.nodeId, genotypeHex: cached.genotypeHex, generation: item.generation }, context: { source: cached.contextSource } };
    }
    flowerStore.setEnvironmentContextSource(loaded.context.source, 'garden');
    const genotype = flowerStore.genotypeFromHexString(loaded.node.genotypeHex);
    const flower = flowerStore.createFlower(genotype);
    flower.previewAutoGrowAge = savedAge;
    flower.previewBakedMesh = cachedTargetMesh(item);
    const targetSpecimen = item.targetSpecimen || item.specimen;
    if (targetSpecimen?.biology) {
      flower.previewSpecimenSnapshot = { ...targetSpecimen, ...(flower.previewBakedMesh ? { bakedMesh: flower.previewBakedMesh } : {}) };
      flower.previewAutoGrowAge = targetSpecimen.biology.age;
    }
    cacheMesh(item, { node: loaded.node, contextSource: loaded.context.source }, cachedTargetMesh(item) || undefined);
    const node = lineageStore.addAcquiredNode(loaded.node, flower, loaded.context.source);
    if (flower.previewSpecimenSnapshot?.relaxation && flower.previewBakedMesh) await lineageStore.persistSpecimen(node.id, flower.previewSpecimenSnapshot);
    else await lineageStore.attachStoredSpecimen(node);
    return node;
  };

  const collect = async (item) => {
    let current = items.value.find((candidate) => candidate.nodeId === item.nodeId) || item;
    current = await checkpoint(current);
    const result = await mainStore.gameAction('collectGarden', { nodeId: current.nodeId, contextId: current.contextId });
    if (current.gardenLocalSpecimen?.biology) {
      current.gardenLocalSpecimen.biology.particles = [];
      current.gardenLocalSpecimen.biology.seeds = [];
      await saveGardenSpecimen(String(mainStore.profile?.id || 'local'), current.nodeId, current.contextId, current.gardenLocalSpecimen).catch(() => {});
    }
    items.value = items.value.map((candidate) => candidate.nodeId === current.nodeId ? {
      ...candidate,
      gardenLocalSpecimen: current.gardenLocalSpecimen,
      pendingPollen: 0,
      pendingSeeds: result.pendingSeeds,
    } : candidate);
    persistLocalState();
    return result;
  };

  const flushGrowth = async () => {
    for (const item of [...items.value]) if (item.uncheckpointedSteps) await checkpoint(item).catch(() => {});
  };

  const reset = () => {
    const failure = new Error('Garden account changed before local processing completed.');
    for (const pending of pendingRelaxations.values()) pending.reject(failure);
    for (const pending of pendingGrowth.values()) pending.reject(failure);
    pendingRelaxations.clear();
    pendingGrowth.clear();
    relaxationWorker?.terminate();
    growthWorker?.terminate();
    relaxationWorker = null;
    growthWorker = null;
    items.value = [];
    loading.value = false;
    error.value = '';
    spotCount.value = 1;
    spotPrice.value = ECONOMY.gardenSpotCoins;
    placementRevision.value = 0;
    localStateHydrated = false;
  };

  return { items, inventory, loading, error, spotCount, spotPrice, placementRevision, pollenActive, load, buySpot, place, bakeSelected, pausePlacement, resetPlacement, forgetNodes, openInLab, advanceDue, flushGrowth, collect, reset };
});
