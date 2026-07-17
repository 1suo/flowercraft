import { computed, ref } from 'vue';
import { defineStore } from 'pinia';
import { useStore } from './index.js';
import { useFlowerStore } from './flowerStore.js';
import { deleteGardenSpecimen, deleteSpecimen, listSpecimens, loadGardenSpecimen, loadSpecimen, saveGardenSpecimen, saveSpecimen } from './specimenRepository.js';
import { lineageNodeForUser } from '../contracts/lineage.js';
import { readMigratedStorage, removeMigratedStorage, writeMigratedStorage } from './storageMigration.js';

const clone = (value) => JSON.parse(JSON.stringify(value));
const ownershipKey = () => Array.from(globalThis.crypto.getRandomValues(new Uint8Array(32)), (byte) => byte.toString(16).padStart(2, '0')).join('');

export const useLineageStore = defineStore('lineage', () => {
  const nodes = ref(/** @type {Record<string, any>} */ ({}));
  const selectedNodeId = ref(/** @type {string|null} */ (null));
  const branchTipNodeId = ref(/** @type {string|null} */ (null));
  const mintingProgress = ref(/** @type {any} */ (null));
  const persistenceError = ref('');
  const mainStore = useStore();
  const flowerStore = useFlowerStore();
  let rootCreation = null;
  let persistenceQueue = Promise.resolve();
  let storeEpoch = 0;
  const userId = () => String(mainStore.profile?.id || 'local');
  const selectionKey = () => `edenica:lineage-selection:${userId()}`;
  const branchTipKey = () => `edenica:lineage-tip:${userId()}`;
  const normalizeNode = (node) => lineageNodeForUser(node, userId(), {
    ownershipKey: Boolean(node?.ownershipKey),
    gardenCopy: Boolean(node?.ownership?.hasCopy || node?.canPlace),
  });

  const queuePersistence = (nodeId, task) => {
    const operationEpoch = storeEpoch;
    nodes.value[nodeId] = { ...nodes.value[nodeId], syncState: 'pending' };
    persistenceQueue = persistenceQueue
      .catch(() => {})
      .then(task)
      .then(async (serverNode) => {
        if (operationEpoch !== storeEpoch) return serverNode;
        const resolvedId = serverNode?.id && serverNode.id !== nodeId
          ? await rekeyLocalNode(nodeId, serverNode.id)
          : nodeId;
        const local = nodes.value[resolvedId];
        if (local) nodes.value[resolvedId] = { ...local, ...normalizeNode({ ...local, ...serverNode }), syncState: 'synced' };
        persistenceError.value = '';
        return serverNode;
      })
      .catch((error) => {
        if (operationEpoch !== storeEpoch) throw error;
        const local = nodes.value[nodeId];
        if (local) nodes.value[nodeId] = { ...local, syncState: 'error' };
        persistenceError.value = error instanceof Error ? error.message : 'Lineage persistence failed.';
        throw error;
      });
  };

  const selectedNode = computed(() => selectedNodeId.value ? nodes.value[selectedNodeId.value] || null : null);
  const pathTo = (startNode) => {
    const path = [];
    let node = startNode;
    const visited = new Set();
    while (node && !visited.has(node.id)) {
      visited.add(node.id);
      path.unshift(node);
      node = node.primaryParentNodeId ? nodes.value[node.primaryParentNodeId] : null;
    }
    return path;
  };
  const selectedPath = computed(() => pathTo(selectedNode.value));
  const displayPath = computed(() => pathTo(branchTipNodeId.value ? nodes.value[branchTipNodeId.value] : selectedNode.value));
  const childrenByParent = computed(() => Object.values(nodes.value).reduce((result, node) => {
    for (const parentId of node.parentNodeIds || []) {
      (result[parentId] ||= []).push(node);
    }
    return result;
  }, {}));

  const localInheritedDescendantIds = (nodeId) => {
    const affected = [];
    const frontier = [nodeId];
    while (frontier.length) {
      const parentId = frontier.shift();
      for (const child of Object.values(nodes.value)) {
        if (child.primaryParentNodeId !== parentId) continue;
        if (child.contextOverrideId) continue;
        if (child.tonDnaId !== null && child.tonDnaId !== undefined) continue;
        affected.push(child.id);
        frontier.push(child.id);
      }
    }
    return affected;
  };

  const persistContext = async (source, name) => {
    const normalized = clone(source || []);
    if (!normalized.length) throw new Error('A lineage requires a non-empty chemical context.');
    return mainStore.lineageAction('saveContext', { source: normalized, name });
  };

  const sameContextSource = (left, right) => {
    try { return JSON.stringify(left || []) === JSON.stringify(right || []); }
    catch { return false; }
  };

  const contextLibraryEntry = (node, contextSource, patch = {}) => ({
    id: patch.id || node?.contextOverrideId || node?.effectiveContextId || `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    name: patch.name || `G${Number(node?.generation) || 0} context`,
    source: clone(contextSource || []),
    createdAt: patch.createdAt || Date.now(),
    isDefault: Boolean(patch.isDefault),
  });

  const attachContextLibraryEntry = (node, contextSource, patch = {}) => {
    const source = clone(contextSource || []);
    if (!source.length) return clone(node?.contextLibrary || []);
    const library = clone(node?.contextLibrary || []);
    const entry = contextLibraryEntry(node, source, patch);
    if (patch.replaceId) {
      const replaceIndex = library.findIndex((candidate) => candidate.id === patch.replaceId);
      if (replaceIndex >= 0) library.splice(replaceIndex, 1);
    }
    const index = library.findIndex((candidate) => (
      (entry.id && candidate.id === entry.id) || sameContextSource(candidate.source, source)
    ));
    if (index >= 0) library[index] = { ...library[index], ...entry, source };
    else library.push({ ...entry, isDefault: library.length === 0 });
    return library;
  };

  const storeNode = (serverNode, flower, contextSource) => {
    const normalized = normalizeNode(serverNode);
    const source = clone(contextSource || []);
    nodes.value[normalized.id] = {
      ...normalized,
      flower,
      contextSource: source,
      contextLibrary: attachContextLibraryEntry(normalized, source),
    };
    selectedNodeId.value = serverNode.id;
    branchTipNodeId.value = serverNode.id;
    try { writeMigratedStorage(localStorage, selectionKey(), serverNode.id); } catch {}
    try { writeMigratedStorage(localStorage, branchTipKey(), serverNode.id); } catch {}
    flowerStore.setActiveGenotype(flower.genotype);
    if (contextSource?.length) flowerStore.setEnvironmentContextSource(contextSource, serverNode.contextOverrideId ? 'lineage-override' : 'lineage-inherited');
    return nodes.value[serverNode.id];
  };

  const persistSpecimen = async (nodeId, specimen) => {
    if (!nodeId || !specimen) return false;
    const node = nodes.value[nodeId];
    const lineage = node ? {
      id: node.id,
      genotypeHex: node.genotypeHex || node.flower?.genotype?.toHexString?.(),
      parentNodeIds: node.parentNodeIds || [],
      primaryParentNodeId: node.primaryParentNodeId || null,
      rootNodeId: node.rootNodeId || node.id,
      generation: Number(node.generation) || 0,
      contextOverrideId: node.contextOverrideId || null,
      effectiveContextId: node.effectiveContextId || null,
      creatorId: node.creatorId,
      ownerUserId: node.ownerUserId,
      ownershipKey: node.ownershipKey,
      canManage: node.canManage,
      source: node.source,
      tonDnaId: node.tonDnaId ?? null,
      createdAt: node.createdAt,
      updatedAt: Date.now(),
      contextSource: clone(node.contextSource || []),
      contextLibrary: clone(node.contextLibrary || []),
    } : null;
    await saveSpecimen(userId(), nodeId, specimen, lineage);
    if (node) {
      node.specimen = specimen;
      node.flower.previewSpecimenSnapshot = specimen;
      node.flower.previewBakedMesh = specimen.bakedMesh || node.flower.previewBakedMesh;
      node.flower.previewAutoGrowAge = specimen.biology?.age ?? node.flower.previewAutoGrowAge;
    }
    return true;
  };

  const rekeyLocalNode = async (oldId, newId) => {
    if (!oldId || !newId || oldId === newId) return newId || oldId;
    const node = nodes.value[oldId];
    if (!node) return newId;
    node.id = newId;
    nodes.value[newId] = node;
    delete nodes.value[oldId];
    const affected = [node];
    for (const candidate of Object.values(nodes.value)) {
      let changed = false;
      if (Array.isArray(candidate.parentNodeIds) && candidate.parentNodeIds.includes(oldId)) {
        candidate.parentNodeIds = candidate.parentNodeIds.map((id) => id === oldId ? newId : id);
        changed = true;
      }
      if (candidate.primaryParentNodeId === oldId) { candidate.primaryParentNodeId = newId; changed = true; }
      if (candidate.rootNodeId === oldId) { candidate.rootNodeId = newId; changed = true; }
      if (changed && candidate !== node) affected.push(candidate);
    }
    if (selectedNodeId.value === oldId) selectedNodeId.value = newId;
    if (branchTipNodeId.value === oldId) branchTipNodeId.value = newId;
    try {
      if (readMigratedStorage(localStorage, selectionKey()) === oldId) writeMigratedStorage(localStorage, selectionKey(), newId);
      if (readMigratedStorage(localStorage, branchTipKey()) === oldId) writeMigratedStorage(localStorage, branchTipKey(), newId);
      const oldMeshKey = `edenica:garden-mesh:${userId()}:${oldId}`;
      const newMeshKey = `edenica:garden-mesh:${userId()}:${newId}`;
      const mesh = readMigratedStorage(localStorage, oldMeshKey);
      if (mesh) writeMigratedStorage(localStorage, newMeshKey, mesh);
      removeMigratedStorage(localStorage, oldMeshKey);
      const stateKey = `edenica:garden-state:${userId()}`;
      const state = JSON.parse(readMigratedStorage(localStorage, stateKey) || 'null');
      if (Array.isArray(state?.items)) {
        state.items = state.items.map((item) => item.nodeId === oldId ? { ...item, nodeId: newId } : item);
        writeMigratedStorage(localStorage, stateKey, JSON.stringify(state));
      }
    } catch {}
    const storedSpecimen = node.specimen || await loadSpecimen(userId(), oldId).catch(() => null);
    if (storedSpecimen) await persistSpecimen(newId, storedSpecimen);
    await deleteSpecimen(userId(), oldId).catch(() => {});
    const gardenSpecimen = await loadGardenSpecimen(userId(), oldId).catch(() => null);
    if (gardenSpecimen) await saveGardenSpecimen(userId(), newId, gardenSpecimen).catch(() => {});
    await deleteGardenSpecimen(userId(), oldId).catch(() => {});
    await Promise.all(affected.filter((candidate) => candidate !== node && candidate.specimen)
      .map((candidate) => persistSpecimen(candidate.id, candidate.specimen).catch(() => false)));
    return newId;
  };

  const attachStoredSpecimen = async (node) => {
    const specimen = node.specimen || await loadSpecimen(userId(), node.id).catch(() => null);
    if (!specimen) return node;
    node.specimen = specimen;
    node.flower.previewSpecimenSnapshot = specimen;
    node.flower.previewBakedMesh = specimen.bakedMesh || null;
    node.flower.previewAutoGrowAge = specimen.biology?.age ?? 0;
    return node;
  };

  const discardSpecimen = async (nodeId) => {
    const node = nodes.value[nodeId];
    if (node) {
      delete node.specimen;
      delete node.flower?.previewSpecimenSnapshot;
    }
    await deleteSpecimen(userId(), nodeId).catch(() => {});
  };

  const bootstrap = async () => {
    const bootstrapEpoch = storeEpoch;
    const bootstrapUserId = userId();
    const assertCurrentBootstrap = () => {
      if (bootstrapEpoch !== storeEpoch || bootstrapUserId !== userId()) {
        throw new Error('The authenticated account changed while restoring Lab data.');
      }
    };
    const localRecords = await listSpecimens(bootstrapUserId).catch(() => []);
    assertCurrentBootstrap();
    for (const record of localRecords) {
      const lineage = record.lineage;
      if (!lineage?.id || !lineage.genotypeHex) continue;
      lineage.ownershipKey ||= ownershipKey();
      const flower = flowerStore.createFlower(flowerStore.genotypeFromHexString(lineage.genotypeHex));
      nodes.value[lineage.id] = {
        ...normalizeNode(lineage),
        flower,
        specimen: record.specimen,
        contextSource: clone(lineage.contextSource || []),
        contextLibrary: attachContextLibraryEntry(lineage, lineage.contextSource || []),
        syncState: 'local',
      };
      await attachStoredSpecimen(nodes.value[lineage.id]);
      if (lineage.tonDnaId == null) {
        try {
          const claimed = await mainStore.lineageAction('claimLocalNode', {
            nodeId: lineage.id,
            genotypeHex: lineage.genotypeHex,
            ownershipKey: lineage.ownershipKey,
          });
          assertCurrentBootstrap();
          nodes.value[lineage.id] = normalizeNode({ ...nodes.value[lineage.id], ...claimed.node, ownershipKey: lineage.ownershipKey });
          await persistSpecimen(lineage.id, record.specimen);
        } catch (error) {
          assertCurrentBootstrap();
          nodes.value[lineage.id].claimError = error instanceof Error ? error.message : 'Retained flower ownership could not be restored.';
        }
      }
    }
    let result = null;
    try {
      result = await mainStore.lineageAction('listUserLineages');
      assertCurrentBootstrap();
    } catch (error) {
      assertCurrentBootstrap();
      if (!Object.keys(nodes.value).length) throw error;
    }
    for (const serverNode of result?.nodes || []) {
      const existing = nodes.value[serverNode.id];
      const contextSource = result.contexts?.[serverNode.effectiveContextId]?.source || existing?.contextSource || [];
      const flower = existing?.flower || flowerStore.createFlower(flowerStore.genotypeFromHexString(serverNode.genotypeHex));
      const normalized = normalizeNode({ ...existing, ...serverNode });
      const node = {
        ...existing,
        ...normalized,
        flower,
        contextSource: clone(contextSource),
        contextLibrary: attachContextLibraryEntry({ ...existing, ...normalized }, contextSource),
        syncState: 'synced',
      };
      nodes.value[node.id] = node;
      await attachStoredSpecimen(node);
    }
    let preferred = null;
    try { preferred = readMigratedStorage(localStorage, selectionKey()); } catch {}
    const selected = (preferred && nodes.value[preferred]) || Object.values(nodes.value).sort((a, b) => Number(b.updatedAt || b.createdAt) - Number(a.updatedAt || a.createdAt))[0];
    if (selected) {
      let preferredTip = null;
      try { preferredTip = readMigratedStorage(localStorage, branchTipKey()); } catch {}
      branchTipNodeId.value = preferredTip && nodes.value[preferredTip] ? preferredTip : selected.id;
      select(selected.id);
    }
    return selected || null;
  };

  const createRoot = async (flower, contextSource, source = 'generated') => {
    if (rootCreation) return rootCreation;
    rootCreation = Promise.resolve().then(() => {
      const nodeId = globalThis.crypto.randomUUID();
      const localNode = {
        id: nodeId,
        genotypeHex: flower.genotype.toHexString(),
        parentNodeIds: [],
        primaryParentNodeId: null,
        rootNodeId: nodeId,
        generation: 0,
        contextOverrideId: null,
        effectiveContextId: null,
        creatorId: String(mainStore.profile?.id || ''),
        ownerUserId: String(mainStore.profile?.id || ''),
        canManage: true,
        ownershipKey: ownershipKey(),
        source,
        tonDnaId: null,
        createdAt: Date.now(),
        syncState: 'pending',
      };
      const local = storeNode(localNode, flower, contextSource);
      queuePersistence(nodeId, async () => {
      const context = await persistContext(contextSource, 'Lineage root context');
      const result = await mainStore.lineageAction('saveNode', {
        nodeId,
        genotypeHex: flower.genotype.toHexString(),
        parentNodeIds: [],
        primaryParentNodeId: null,
        contextOverrideId: context.contextId,
        ownershipKey: localNode.ownershipKey,
        reconcileLocal: true,
        source,
      });
        return result.node;
      });
      return local;
    });
    try {
      return await rootCreation;
    } finally {
      rootCreation = null;
    }
  };

  const createChild = async (parent, flower, contextOverrideSource = /** @type {any} */ (null), source = 'mutation') => {
    if (!parent) throw new Error('Select a parent generation first.');
    const nodeId = globalThis.crypto.randomUUID();
    const contextSource = contextOverrideSource?.length ? contextOverrideSource : parent.contextSource;
    const local = storeNode({
      id: nodeId,
      genotypeHex: flower.genotype.toHexString(),
      parentNodeIds: [parent.id],
      primaryParentNodeId: parent.id,
      rootNodeId: parent.rootNodeId || parent.id,
      generation: Number(parent.generation || 0) + 1,
      contextOverrideId: null,
      effectiveContextId: parent.effectiveContextId || null,
      creatorId: String(mainStore.profile?.id || ''),
      ownerUserId: String(mainStore.profile?.id || ''),
      canManage: true,
      ownershipKey: ownershipKey(),
      source,
      tonDnaId: null,
      createdAt: Date.now(),
      syncState: 'pending',
    }, flower, contextSource);
    queuePersistence(nodeId, async () => {
      const context = contextOverrideSource?.length
        ? await persistContext(contextOverrideSource, `Generation ${Number(parent.generation || 0) + 1} context`)
        : null;
      const result = await mainStore.lineageAction('saveNode', {
        nodeId,
      genotypeHex: flower.genotype.toHexString(),
      parentNodeIds: [parent.id],
      primaryParentNodeId: parent.id,
      contextOverrideId: context?.contextId || null,
      ownershipKey: local.ownershipKey,
      reconcileLocal: true,
      source,
      });
      return result.node;
    });
    return local;
  };

  const relinkContext = async (node, contextSource, options = {}) => {
    if (!node) throw new Error('Select a genotype before changing its context.');
    if (node.tonDnaId != null) {
      throw new Error('Minted lineage chemistry is immutable. Create a child before changing its context.');
    }
    if (node.ownershipKey || !node.canManage) {
      const restored = await ensurePersisted(node.id).catch((error) => {
        if (!node.canManage) throw error;
        return node;
      });
      node = nodes.value[restored.id] || restored;
    }
    if (!node.canManage) {
      throw new Error('This Lab copy is not marked as owned. Reopen it from Garden to refresh ownership.');
    }
    const reusableContextId = typeof options.contextId === 'string' && !/^(draft|local)-/.test(options.contextId)
      ? options.contextId
      : null;
    const draftContextId = `draft-${globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`}`;
    const optimisticContextId = reusableContextId || draftContextId;
    const localInheritedIds = localInheritedDescendantIds(node.id);
    nodes.value[node.id] = {
      ...node,
      contextSource: clone(contextSource),
      contextLibrary: attachContextLibraryEntry(node, contextSource, { id: optimisticContextId }),
      syncState: 'pending',
    };
    for (const descendantId of localInheritedIds) {
      const descendant = nodes.value[descendantId];
      if (!descendant) continue;
      nodes.value[descendantId] = {
        ...descendant,
        contextSource: clone(contextSource),
        contextLibrary: attachContextLibraryEntry(descendant, contextSource, { id: optimisticContextId }),
      };
    }
    flowerStore.setEnvironmentContextSource(contextSource, 'lineage-override');
    let affectedIds = [node.id, ...localInheritedIds];
    queuePersistence(node.id, async () => {
      const context = reusableContextId
        ? { contextId: reusableContextId }
        : await persistContext(contextSource, options.name || `Generation ${node.generation} context`);
      const result = await mainStore.lineageAction('setContext', { nodeId: node.id, contextId: context.contextId, ownershipKey: node.ownershipKey });
      affectedIds = [...new Set([...(result.nodes || []).map((updated) => updated.id), ...localInheritedIds])];
      for (const updated of result.nodes || []) {
        const local = nodes.value[updated.id];
        if (local) {
          const normalized = normalizeNode({ ...local, ...updated });
          nodes.value[updated.id] = {
            ...local,
            ...normalized,
            contextSource: clone(contextSource),
            contextLibrary: attachContextLibraryEntry({ ...local, ...normalized }, contextSource, {
              id: updated.contextOverrideId || updated.effectiveContextId,
              replaceId: !reusableContextId && updated.id === node.id ? draftContextId : null,
            }),
          };
        }
        await discardSpecimen(updated.id);
      }
      for (const descendantId of localInheritedIds) {
        if ((result.nodes || []).some((updated) => updated.id === descendantId)) continue;
        const local = nodes.value[descendantId];
        if (!local) continue;
        nodes.value[descendantId] = {
          ...local,
          effectiveContextId: context.contextId,
          contextSource: clone(contextSource),
          contextLibrary: attachContextLibraryEntry(local, contextSource, {
            id: context.contextId,
            replaceId: reusableContextId ? null : draftContextId,
          }),
        };
        await discardSpecimen(descendantId);
      }
      return result.nodes?.find((updated) => updated.id === node.id) || nodes.value[node.id];
    });
    await persistenceQueue;
    return { node: nodes.value[node.id], affectedIds };
  };

  const clearContext = async (node) => {
    if (!node?.contextOverrideId || !node.primaryParentNodeId) throw new Error('This genotype does not have a removable context override.');
    if (node.tonDnaId != null) throw new Error('Minted lineage chemistry is immutable.');
    const parent = nodes.value[node.primaryParentNodeId];
    if (!parent?.contextSource?.length) throw new Error('The inherited parent context is unavailable.');
    const detachedSource = clone(node.contextSource || []);
    const inheritedSource = clone(parent.contextSource);
    const result = await mainStore.lineageAction('clearContext', { nodeId: node.id, ownershipKey: node.ownershipKey });
    for (const updated of result.nodes || []) {
      const local = nodes.value[updated.id];
      if (!local) continue;
      const contextSource = updated.effectiveContextId === node.contextOverrideId ? detachedSource : inheritedSource;
      nodes.value[updated.id] = { ...local, ...normalizeNode({ ...local, ...updated }), contextSource };
      await discardSpecimen(updated.id);
    }
    flowerStore.setEnvironmentContextSource(inheritedSource, 'lineage-inherited');
    return nodes.value[node.id];
  };

  const removeContextVariant = (nodeId, contextId) => {
    const node = nodes.value[nodeId];
    if (!node?.contextLibrary?.length || !contextId) return;
    const activeId = node.contextOverrideId || node.effectiveContextId;
    if (contextId === activeId) return;
    nodes.value[nodeId] = {
      ...node,
      contextLibrary: node.contextLibrary.filter((context) => context.id !== contextId),
    };
  };

  const select = (nodeId) => {
    const node = nodes.value[nodeId];
    if (!node) return null;
    if (!displayPath.value.some((candidate) => candidate.id === nodeId)) {
      branchTipNodeId.value = nodeId;
      try { writeMigratedStorage(localStorage, branchTipKey(), nodeId); } catch {}
    }
    selectedNodeId.value = nodeId;
    flowerStore.setActiveGenotype(node.flower.genotype);
    flowerStore.setEnvironmentContextSource(node.contextSource, node.contextOverrideId ? 'lineage-override' : 'lineage-inherited');
    try { writeMigratedStorage(localStorage, selectionKey(), nodeId); } catch {}
    return node;
  };

  const addAcquiredNode = (serverNode, flower, contextSource) => storeNode(serverNode, flower, contextSource);

  const flushPersistence = () => persistenceQueue;

  const ensurePersisted = async (nodeId, visiting = new Set()) => {
    const node = nodes.value[nodeId];
    if (!node) throw new Error('Retained lineage node is unavailable.');
    await persistenceQueue.catch(() => {});
    const currentUserId = userId();
    const needsOwnershipRepair = node.tonDnaId == null && node.ownershipKey && String(node.ownerUserId || '') !== currentUserId;
    if (node.syncState === 'synced' && String(node.creatorId) !== currentUserId && !needsOwnershipRepair) return node;
    if (visiting.has(nodeId)) throw new Error('Retained lineage contains a parent cycle.');
    visiting.add(nodeId);
    if (node.primaryParentNodeId) await ensurePersisted(node.primaryParentNodeId, visiting);

    if (node.tonDnaId == null && node.ownershipKey) {
      try {
        const claimed = await mainStore.lineageAction('claimLocalNode', {
          nodeId: node.id,
          genotypeHex: node.genotypeHex || node.flower?.genotype?.toHexString?.(),
          ownershipKey: node.ownershipKey,
        });
        nodes.value[nodeId] = { ...normalizeNode({ ...node, ...claimed.node, ownershipKey: node.ownershipKey }), syncState: 'synced' };
        visiting.delete(nodeId);
        await persistSpecimen(nodeId, node.specimen || node.flower?.previewSpecimenSnapshot);
        return nodes.value[nodeId];
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error || '');
        if (!/not persisted|not found|genotype does not match|genotype_mismatch/i.test(message)) throw error;
      }
    }

    let contextOverrideId = node.contextOverrideId || null;
    if (!node.primaryParentNodeId || contextOverrideId) {
      const context = await persistContext(node.contextSource, `Generation ${Number(node.generation) || 0} restored context`);
      contextOverrideId = context.contextId;
    }
    const result = await mainStore.lineageAction('saveNode', {
      nodeId: node.id,
      genotypeHex: node.genotypeHex || node.flower?.genotype?.toHexString?.(),
      parentNodeIds: node.parentNodeIds || (node.primaryParentNodeId ? [node.primaryParentNodeId] : []),
      primaryParentNodeId: node.primaryParentNodeId || null,
      contextOverrideId,
      ownershipKey: node.ownershipKey,
      reconcileLocal: true,
      source: node.source || (node.primaryParentNodeId ? 'mutation' : 'generated'),
    });
    const resolvedId = result.node.id !== nodeId ? await rekeyLocalNode(nodeId, result.node.id) : nodeId;
    nodes.value[resolvedId] = { ...normalizeNode({ ...nodes.value[resolvedId], ...result.node, contextOverrideId }), syncState: 'synced' };
    visiting.delete(nodeId);
    return nodes.value[resolvedId];
  };

  const removeLocalNode = (nodeId) => {
    if (!nodes.value[nodeId]) return;
    delete nodes.value[nodeId];
    if (selectedNodeId.value === nodeId) selectedNodeId.value = null;
    void deleteSpecimen(userId(), nodeId).catch(() => {});
  };

  const localSubtreeNodes = (nodeId) => Object.values(nodes.value)
    .filter((candidate) => {
      let cursor = candidate;
      const visited = new Set();
      while (cursor && !visited.has(cursor.id)) {
        if (cursor.id === nodeId) return true;
        visited.add(cursor.id);
        cursor = cursor.primaryParentNodeId ? nodes.value[cursor.primaryParentNodeId] : null;
      }
      return false;
    })
    .sort((a, b) => Number(a.generation) - Number(b.generation));

  const previewDeleteSubtree = async (nodeId) => {
    await persistenceQueue.catch(() => {});
    const descendants = localSubtreeNodes(nodeId);
    const contextlessLocalOnly = descendants.length > 0 && descendants.every((candidate) => (
      candidate.syncState === 'error'
      && !candidate.effectiveContextId
      && candidate.tonDnaId == null
    ));
    if (contextlessLocalOnly) {
      return {
        nodeId,
        parentNodeId: descendants.find((candidate) => candidate.id === nodeId)?.primaryParentNodeId || null,
        nodes: descendants.map((candidate) => ({ id: candidate.id, generation: Number(candidate.generation) || 0, tonDnaId: null })),
        blockers: descendants.filter((candidate) => !candidate.canDelete).map((candidate) => ({ id: candidate.id, generation: Number(candidate.generation) || 0 })),
        token: `local:${descendants.map((candidate) => candidate.id).sort().join(':')}`,
        localOnly: true,
      };
    }
    const unminted = descendants.filter((candidate) => candidate.tonDnaId == null);
    for (const candidate of unminted) await ensurePersisted(candidate.id);
    return mainStore.lineageAction('previewDeleteSubtree', { nodeId });
  };

  const deleteLocalSubtree = async (preview) => {
    let result;
    if (preview.localOnly) {
      const current = localSubtreeNodes(preview.nodeId);
      const previewIds = [...(preview.nodes || [])].map((node) => node.id).sort();
      const currentIds = current.map((node) => node.id).sort();
      if (!previewIds.length || JSON.stringify(previewIds) !== JSON.stringify(currentIds)) throw new Error('The lineage changed; review deletion again.');
      if (current.some((node) => !node.canDelete || node.tonDnaId != null)) throw new Error('The subtree contains protected DNA.');
      result = { nodes: preview.nodes, parentNodeId: preview.parentNodeId || null, localOnly: true };
    } else {
      result = await mainStore.lineageAction('deleteLocalSubtree', { nodeId: preview.nodeId, token: preview.token });
    }
    const ids = new Set((result.nodes || []).map((node) => node.id));
    for (const nodeId of ids) {
      delete nodes.value[nodeId];
      await Promise.all([
        deleteSpecimen(userId(), nodeId).catch(() => {}),
        deleteGardenSpecimen(userId(), nodeId).catch(() => {}),
      ]);
      try { removeMigratedStorage(localStorage, `edenica:garden-mesh:${userId()}:${nodeId}`); } catch {}
    }
    const fallback = result.parentNodeId && nodes.value[result.parentNodeId]
      ? result.parentNodeId
      : Object.keys(nodes.value).sort((a, b) => Number(nodes.value[b].updatedAt || 0) - Number(nodes.value[a].updatedAt || 0))[0] || null;
    if (fallback) select(fallback);
    else {
      selectedNodeId.value = null;
      branchTipNodeId.value = null;
    }
    return result;
  };

  const mintSelected = async (tonConnectUI) => {
    try {
    const connection = flowerStore.tonConnectionState(tonConnectUI?.account);
    if (!connection.ready || typeof tonConnectUI?.sendTransaction !== 'function') {
      throw new Error(connection.reason || 'Connect a TON wallet before minting.');
    }
    const walletAddress = String(tonConnectUI.account.address);
      await persistenceQueue;
    if (!selectedNodeId.value) throw new Error('No lineage path is selected.');
    const localPath = selectedPath.value;
    for (let pathIndex = 0; pathIndex < localPath.length; pathIndex += 1) {
      const node = localPath[pathIndex];
      if (node.tonDnaId !== null && node.tonDnaId !== undefined) continue;
      node.ownershipKey ||= ownershipKey();
      const missingLocalParent = pathIndex === 0 && node.primaryParentNodeId && !nodes.value[node.primaryParentNodeId];
      const parentNodeIds = missingLocalParent ? [] : (node.parentNodeIds || []);
      const primaryParentNodeId = missingLocalParent ? null : (node.primaryParentNodeId || null);
      let contextOverrideId = node.contextOverrideId || null;
      const inheritedContextMissing = primaryParentNodeId && !nodes.value[primaryParentNodeId]?.effectiveContextId;
      if (!contextOverrideId && (!primaryParentNodeId || inheritedContextMissing)) {
        const context = await persistContext(node.contextSource, `Generation ${node.generation || 0} context`);
        contextOverrideId = context.contextId;
      }
      const saved = await mainStore.lineageAction('saveNode', {
        nodeId: node.id,
        genotypeHex: node.genotypeHex || node.flower?.genotype?.toHexString?.(),
        parentNodeIds,
        primaryParentNodeId,
        contextOverrideId,
        ownershipKey: node.ownershipKey,
        reconcileLocal: true,
        source: node.source || 'mutation',
      });
      const resolvedId = saved.node.id !== node.id ? await rekeyLocalNode(node.id, saved.node.id) : node.id;
      nodes.value[resolvedId] = { ...normalizeNode({ ...nodes.value[resolvedId], ...saved.node, ownershipKey: node.ownershipKey }), syncState: 'synced' };
      localPath[pathIndex] = nodes.value[resolvedId];
    }
    const ownershipKeys = Object.fromEntries(localPath
      .filter((node) => (node.tonDnaId === null || node.tonDnaId === undefined) && /^[0-9a-f]{64}$/i.test(node.ownershipKey || ''))
      .map((node) => [node.id, node.ownershipKey]));
    const prepared = await mainStore.lineageAction('prepareMint', {
      nodeId: selectedNodeId.value,
      walletAddress,
      ownershipKeys,
    });
    for (const serverNode of prepared.nodes || []) {
      const existing = nodes.value[serverNode.id];
      const contextSource = prepared.contexts?.[serverNode.effectiveContextId]?.source || existing?.contextSource || [];
      let flower = existing?.flower;
      if (!flower) {
        flowerStore.setEnvironmentContextSource(contextSource, serverNode.contextOverrideId ? 'lineage-override' : 'lineage-inherited');
        flower = flowerStore.createFlower(flowerStore.genotypeFromHexString(serverNode.genotypeHex));
      }
      nodes.value[serverNode.id] = { ...normalizeNode({ ...existing, ...serverNode }), flower, contextSource: clone(contextSource), syncState: 'synced' };
    }
    const selected = nodes.value[selectedNodeId.value];
    if (selected?.contextSource?.length) {
      flowerStore.setEnvironmentContextSource(selected.contextSource, selected.contextOverrideId ? 'lineage-override' : 'lineage-inherited');
    }
    const path = selectedPath.value;
    if (!path.length) throw new Error('No lineage path is selected.');
    const unminted = path.filter((node) => node.tonDnaId === null || node.tonDnaId === undefined);
    for (let index = 0; index < unminted.length; index += 1) {
      let node = nodes.value[unminted[index].id] || unminted[index];
      const primaryParent = node.primaryParentNodeId ? nodes.value[node.primaryParentNodeId] : null;
      if (primaryParent && (primaryParent.tonDnaId === null || primaryParent.tonDnaId === undefined)) {
        throw new Error('Parent DNA must be confirmed before its child can be minted.');
      }
      mintingProgress.value = { current: index + 1, total: unminted.length, generation: node.generation };
      let recovered = await mainStore.lineageAction('recoverTon', { nodeId: node.id, walletAddress });
      if (recovered.tonDnaId === null || recovered.tonDnaId === undefined) {
        try {
          const entry = await flowerStore.deployDna(tonConnectUI, {
            genotype: node.flower.genotype,
            parentDnaIds: primaryParent ? [primaryParent.tonDnaId] : [],
            primaryParentDnaId: primaryParent?.tonDnaId ?? null,
            contextOverrideHash: node.contextOverrideId,
            effectiveContextHash: node.effectiveContextId,
            onPrepared: ({ startDnaId }) => mainStore.lineageAction('markMintPending', { nodeId: node.id, walletAddress, startDnaId }),
            onCancelled: () => mainStore.lineageAction('clearMintPending', { nodeId: node.id, walletAddress }),
          });
          await mainStore.lineageAction('attachTon', {
            nodeId: node.id,
            tonDnaId: Number(entry.id),
            walletAddress,
          });
          recovered = { tonDnaId: Number(entry.id) };
        } catch (error) {
          node = nodes.value[node.id] || node;
          recovered = await mainStore.lineageAction('recoverTon', { nodeId: node.id, walletAddress }).catch(() => ({ tonDnaId: null }));
          if (recovered.tonDnaId === null || recovered.tonDnaId === undefined) throw error;
        }
      }
      nodes.value[node.id] = { ...node, tonDnaId: Number(recovered.tonDnaId), tonOwnerAddress: walletAddress };
      await mainStore.gameAction('recordMint', { nodeId: node.id }, `mint-${node.id}`);
    }
    persistenceError.value = '';
    return selectedNode.value;
    } finally {
      mintingProgress.value = null;
    }
  };

  const reset = () => {
    storeEpoch += 1;
    nodes.value = {};
    selectedNodeId.value = null;
    branchTipNodeId.value = null;
    mintingProgress.value = null;
    persistenceError.value = '';
    rootCreation = null;
    persistenceQueue = Promise.resolve();
  };

  return {
    nodes,
    selectedNodeId,
    selectedNode,
    selectedPath,
    displayPath,
    childrenByParent,
    mintingProgress,
    persistenceError,
    createRoot,
    createChild,
    relinkContext,
    clearContext,
    removeContextVariant,
    addAcquiredNode,
    flushPersistence,
    ensurePersisted,
    removeLocalNode,
    previewDeleteSubtree,
    deleteLocalSubtree,
    select,
    mintSelected,
    reset,
    bootstrap,
    persistSpecimen,
    attachStoredSpecimen,
    discardSpecimen,
  };
});
