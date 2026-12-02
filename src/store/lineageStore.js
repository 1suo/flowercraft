import { computed, ref } from 'vue';
import { defineStore } from 'pinia';
import { useStore } from './index.js';
import { useFlowerStore } from './flowerStore.js';
import { deleteGardenSpecimen, deleteSpecimen, listSpecimens, loadSpecimen, saveSpecimen } from './specimenRepository.js';
import {
  CONTEXT_LINK_KIND,
  CONTEXT_OBJECT_ORIGIN,
  LINEAGE_OBJECT_ORIGIN,
  createContextObject,
  createLineageDraft,
  createLineageObject,
  lineageNodeForUser,
} from '../contracts/lineage.js';
import { flowerPreviewStoragePath, MINTED_FLOWER_PREVIEW_BUCKET } from '../contracts/preview.js';
import { rawCidV1FromSha256Hex } from '../contracts/ipfs.js';
import { readMigratedStorage, writeMigratedStorage } from './storageMigration.js';

const clone = (value) => JSON.parse(JSON.stringify(value));
const draftContextId = () => `draft-context-${globalThis.crypto.randomUUID()}`;
const validMintPreview = (preview) => {
  const contentHash = String(preview?.contentHash || '').toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(contentHash)) return false;
  if (preview?.visibility === 'public') {
    return preview.bucket === MINTED_FLOWER_PREVIEW_BUCKET
      && preview.storagePath === flowerPreviewStoragePath(contentHash);
  }
  return preview?.visibility === 'ipfs'
    && preview.ipfsCid === rawCidV1FromSha256Hex(contentHash);
};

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
  const normalizeNode = (node) => lineageNodeForUser(
    node,
    userId(),
    node?.lineageObject || null,
    node?.contextObject || null,
  );

  const queuePersistence = (nodeId, task) => {
    const operationEpoch = storeEpoch;
    nodes.value[nodeId] = { ...nodes.value[nodeId], syncState: 'pending' };
    persistenceQueue = persistenceQueue
      .catch(() => {})
      .then(task)
      .then(async (serverNode) => {
        if (operationEpoch !== storeEpoch) return serverNode;
        if (serverNode?.id && serverNode.id !== nodeId) {
          throw new Error('The server changed an immutable genotype identity.');
        }
        const local = nodes.value[nodeId];
        if (local) nodes.value[nodeId] = { ...local, ...normalizeNode({ ...local, ...serverNode }), syncState: 'synced' };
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
    const previous = nodes.value[serverNode.id];
    const normalized = normalizeNode({
      ...serverNode,
      contextLibrary: previous?.contextLibrary || serverNode.contextLibrary,
    });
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
      selectedContextId: node.selectedContextId || null,
      lineageObject: clone(node.lineageObject),
      contextObject: clone(node.contextObject),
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

  const isCurrentSpecimenVersion = (specimen) => Number(specimen?.biology?.morphogenesisVersion) >= 2;

  const clearStaleNodeSpecimen = (node) => {
    if (!node) return;
    delete node.specimen;
    if (node.flower) {
      delete node.flower.previewSpecimenSnapshot;
      delete node.flower.previewBakedMesh;
      delete node.flower.previewAutoGrowAge;
    }
  };

  const attachStoredSpecimen = async (node) => {
    const specimen = node.specimen || await loadSpecimen(userId(), node.id).catch(() => null);
    if (!specimen || !isCurrentSpecimenVersion(specimen)) {
      clearStaleNodeSpecimen(node);
      return node;
    }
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
      if (!lineage?.id || !lineage.genotypeHex || !lineage.lineageObject || !lineage.contextObject) continue;
      const normalizedLineage = normalizeNode(lineage);
      if (!normalizedLineage.ownership.owned) continue;
      const flower = flowerStore.createFlower(flowerStore.genotypeFromHexString(lineage.genotypeHex));
      const validSpecimen = isCurrentSpecimenVersion(record.specimen) ? record.specimen : null;
      nodes.value[lineage.id] = {
        ...normalizedLineage,
        flower,
        ...(validSpecimen ? { specimen: validSpecimen } : {}),
        contextSource: clone(lineage.contextSource || []),
        contextLibrary: attachContextLibraryEntry(lineage, lineage.contextSource || []),
        syncState: 'local',
      };
      await attachStoredSpecimen(nodes.value[lineage.id]);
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
      let contextLibrary = clone(existing?.contextLibrary || []);
      for (const link of normalized.contextLinks || []) {
        const context = result.contexts?.[link.contextId];
        if (!context?.source?.length) continue;
        contextLibrary = attachContextLibraryEntry(
          { ...existing, ...normalized, contextLibrary },
          context.source,
          { id: link.contextId, name: context.name, createdAt: context.createdAt },
        );
      }
      const node = {
        ...existing,
        ...normalized,
        flower,
        contextSource: clone(contextSource),
        contextLibrary,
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

  const beginRootDraft = (flower, contextSource, source = 'generated') => {
    const now = Date.now();
    const nodeId = globalThis.crypto.randomUUID();
    const contextId = draftContextId();
    const draft = createLineageDraft({
      draftId: globalThis.crypto.randomUUID(),
      nodeId,
      ownerUserId: userId(),
      genotypeHex: flower.genotype.toHexString(),
      selectedContextId: contextId,
      contextLinks: [{ contextId, kind: CONTEXT_LINK_KIND.EXPLICIT, linkedAt: now }],
      createdAt: now,
    });
    const contextObject = createContextObject({
      contextId,
      ownerUserId: userId(),
      origin: CONTEXT_OBJECT_ORIGIN.LOCAL_ORIGINAL,
      createdAt: now,
      updatedAt: now,
    });
    const node = normalizeNode({
      id: nodeId,
      genotypeHex: flower.genotype.toHexString(),
      parentNodeIds: [],
      primaryParentNodeId: null,
      rootNodeId: nodeId,
      generation: 0,
      source,
      createdAt: now,
      lineageObject: draft.lineageObject,
      contextObject,
    });
    return {
      ...node,
      draftId: draft.draftId,
      isDraft: true,
      flower,
      contextSource: clone(contextSource || []),
      contextLibrary: attachContextLibraryEntry(node, contextSource || [], { id: contextId, isDefault: true }),
      syncState: 'draft',
    };
  };

  const replaceRootDraftGenotype = (draftNode, flower) => {
    if (!draftNode?.isDraft) throw new Error('New-lineage draft is unavailable.');
    const replacement = beginRootDraft(flower, draftNode.contextSource, draftNode.source || 'generated');
    const selectedContextId = draftNode.selectedContextId;
    const lineageObject = createLineageObject({
      ...replacement.lineageObject,
      selectedContextId,
      contextLinks: clone(draftNode.contextLinks),
      createdAt: draftNode.lineageObject.createdAt,
      updatedAt: Date.now(),
    });
    return normalizeNode({
      ...replacement,
      draftId: draftNode.draftId,
      lineageObject,
      contextObject: clone(draftNode.contextObject),
      contextLibrary: clone(draftNode.contextLibrary),
    });
  };

  const selectDraftContext = (draftNode, context) => {
    if (!draftNode?.isDraft || !context?.id || !context?.source?.length) throw new Error('Draft context is unavailable.');
    const now = Date.now();
    const contextId = String(context.id);
    const lineageObject = createLineageObject({
      ...draftNode.lineageObject,
      selectedContextId: contextId,
      contextLinks: [
        ...(draftNode.contextLinks || []),
        { contextId, kind: CONTEXT_LINK_KIND.EXPLICIT, parentNodeId: null, linkedAt: now },
      ],
      updatedAt: now,
    });
    const contextObject = createContextObject({
      contextId,
      ownerUserId: userId(),
      origin: context.origin === CONTEXT_OBJECT_ORIGIN.ACQUIRED_COPY
        ? CONTEXT_OBJECT_ORIGIN.ACQUIRED_COPY
        : CONTEXT_OBJECT_ORIGIN.LOCAL_ORIGINAL,
      createdAt: context.createdAt || now,
      updatedAt: now,
    });
    return {
      ...normalizeNode({ ...draftNode, lineageObject, contextObject }),
      isDraft: true,
      contextSource: clone(context.source),
      contextLibrary: attachContextLibraryEntry(draftNode, context.source, context),
    };
  };

  const replaceDraftContextSource = (draftNode, contextSource, name = 'Draft context') => {
    if (!draftNode?.isDraft) throw new Error('New-lineage draft is unavailable.');
    const contextId = draftContextId();
    return selectDraftContext(draftNode, { id: contextId, name, source: contextSource, createdAt: Date.now() });
  };

  const commitRootDraft = async (draftNode, flower, contextSource = draftNode?.contextSource, source = draftNode?.source || 'generated') => {
    if (!draftNode?.isDraft || !flower) throw new Error('New-lineage draft is unavailable.');
    const selectedLibraryContext = (draftNode.contextLibrary || []).find((context) => context.id === draftNode.selectedContextId);
    const context = await persistContext(contextSource, selectedLibraryContext?.name || 'Lineage root context');
    const result = await mainStore.lineageAction('saveNode', {
      nodeId: draftNode.id,
      genotypeHex: flower.genotype.toHexString(),
      parentNodeIds: [],
      primaryParentNodeId: null,
      selectedContextId: context.contextId,
      contextLinkKind: CONTEXT_LINK_KIND.EXPLICIT,
      source,
    });
    return storeNode(result.node, flower, contextSource);
  };

  const createRoot = async (flower, contextSource, source = 'generated') => {
    if (rootCreation) return rootCreation;
    rootCreation = Promise.resolve().then(async () => commitRootDraft(beginRootDraft(flower, contextSource, source), flower, contextSource, source));
    try {
      return await rootCreation;
    } finally {
      rootCreation = null;
    }
  };

  const createChild = async (parent, flower, contextOverrideSource = /** @type {any} */ (null), source = 'mutation') => {
    if (!parent) throw new Error('Select a parent generation first.');
    const nodeId = globalThis.crypto.randomUUID();
    const explicit = Boolean(contextOverrideSource?.length);
    const selectedContextId = explicit ? draftContextId() : String(parent.selectedContextId || parent.effectiveContextId || '');
    if (!selectedContextId) throw new Error('The parent selected context is unavailable.');
    const contextSource = explicit ? contextOverrideSource : parent.contextSource;
    const now = Date.now();
    const lineageObject = createLineageObject({
      nodeId,
      ownerUserId: userId(),
      origin: LINEAGE_OBJECT_ORIGIN.LOCAL_ORIGINAL,
      selectedContextId,
      contextLinks: [{
        contextId: selectedContextId,
        kind: explicit ? CONTEXT_LINK_KIND.EXPLICIT : CONTEXT_LINK_KIND.INHERITED,
        parentNodeId: explicit ? null : parent.id,
        linkedAt: now,
      }],
      createdAt: now,
      updatedAt: now,
    });
    const contextObject = explicit
      ? createContextObject({ contextId: selectedContextId, ownerUserId: userId(), createdAt: now, updatedAt: now })
      : clone(parent.contextObject);
    const local = storeNode({
      id: nodeId,
      genotypeHex: flower.genotype.toHexString(),
      parentNodeIds: [parent.id],
      primaryParentNodeId: parent.id,
      rootNodeId: parent.rootNodeId || parent.id,
      generation: Number(parent.generation || 0) + 1,
      source,
      createdAt: now,
      lineageObject,
      contextObject,
      syncState: 'pending',
    }, flower, contextSource);
    queuePersistence(nodeId, async () => {
      const context = explicit
        ? await persistContext(contextOverrideSource, `Generation ${Number(parent.generation || 0) + 1} context`)
        : { contextId: selectedContextId };
      const result = await mainStore.lineageAction('saveNode', {
        nodeId,
        genotypeHex: flower.genotype.toHexString(),
        parentNodeIds: [parent.id],
        primaryParentNodeId: parent.id,
        selectedContextId: context.contextId,
        contextLinkKind: explicit ? CONTEXT_LINK_KIND.EXPLICIT : CONTEXT_LINK_KIND.INHERITED,
        source,
      });
      return result.node;
    });
    return local;
  };

  const commitMutationCandidate = async ({
    parent,
    flower,
    contextOverrideSource = null,
    secondaryParentNodeId = null,
    requestId,
    batchId,
    candidateId,
    nodeId,
  }) => {
    if (!parent?.id || !flower?.genotype) throw new Error('The mutation candidate is unavailable.');
    const selectedContextId = String(parent.selectedContextId || parent.effectiveContextId || '');
    if (!selectedContextId && !contextOverrideSource?.length) {
      throw new Error('The parent selected context is unavailable.');
    }
    const partnerId = secondaryParentNodeId && String(secondaryParentNodeId) !== String(parent.id)
      ? String(secondaryParentNodeId)
      : null;
    const result = await mainStore.lineageAction('commitMutationCandidate', {
      requestId,
      batchId,
      candidateId,
      nodeId,
      parentNodeId: parent.id,
      ...(partnerId ? { secondaryParentNodeId: partnerId } : {}),
      genotypeHex: flower.genotype.toHexString(),
      selectedContextId,
      contextSource: contextOverrideSource?.length ? clone(contextOverrideSource) : null,
    });
    const contextSource = contextOverrideSource?.length ? contextOverrideSource : parent.contextSource;
    return storeNode(result.node, flower, contextSource);
  };

  const relinkContext = async (node, contextSource, options = {}) => {
    if (!node) throw new Error('Select a genotype before changing its context.');
    node = await ensurePersisted(node.id);
    if (!node.canManage) throw new Error('This genotype is outside the authenticated workspace.');
    const context = await persistContext(contextSource, options.name || `Generation ${node.generation} context`);
    const result = await mainStore.lineageAction('setContext', { nodeId: node.id, contextId: context.contextId });
    const affectedIds = [];
    for (const updated of result.nodes || []) {
      const local = nodes.value[updated.id];
      if (!local) continue;
      affectedIds.push(updated.id);
      const normalized = normalizeNode({ ...local, ...updated });
      nodes.value[updated.id] = {
        ...local,
        ...normalized,
        contextSource: clone(contextSource),
        contextLibrary: attachContextLibraryEntry({ ...local, ...normalized }, contextSource, {
          id: context.contextId,
          name: options.name,
        }),
        preview: null,
        thumbnailUrl: null,
        syncState: 'synced',
      };
      await discardSpecimen(updated.id);
    }
    flowerStore.setEnvironmentContextSource(contextSource, 'lineage-explicit');
    return { node: nodes.value[node.id], affectedIds };
  };

  const clearContext = async (node) => {
    if (!node?.contextOverrideId || !node.primaryParentNodeId) throw new Error('This genotype does not have a removable explicit context link.');
    const parent = nodes.value[node.primaryParentNodeId];
    if (!parent?.contextSource?.length) throw new Error('The inherited parent context is unavailable.');
    const result = await mainStore.lineageAction('clearContext', { nodeId: node.id });
    const updated = result.nodes?.[0];
    if (!updated) throw new Error('The context relation was not updated.');
    const inheritedSource = clone(parent.contextSource);
    nodes.value[node.id] = {
      ...nodes.value[node.id],
      ...normalizeNode({ ...nodes.value[node.id], ...updated }),
      contextSource: inheritedSource,
      preview: null,
      thumbnailUrl: null,
      syncState: 'synced',
    };
    await discardSpecimen(node.id);
    flowerStore.setEnvironmentContextSource(inheritedSource, 'lineage-inherited');
    return nodes.value[node.id];
  };

  const removeContextVariant = async (nodeId, contextId) => {
    const node = nodes.value[nodeId];
    if (!node?.contextLibrary?.length || !contextId || contextId === node.selectedContextId) return false;
    await mainStore.lineageAction('removeContextLink', { nodeId, contextId });
    nodes.value[nodeId] = {
      ...node,
      contextLinks: (node.contextLinks || []).filter((link) => link.contextId !== contextId),
      lineageObject: {
        ...node.lineageObject,
        contextLinks: (node.lineageObject?.contextLinks || []).filter((link) => link.contextId !== contextId),
      },
      contextLibrary: node.contextLibrary.filter((context) => context.id !== contextId),
    };
    return true;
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

  const addAcquiredContext = (nodeId, contextId, contextSource) => {
    const node = nodes.value[nodeId];
    const source = clone(contextSource || []);
    if (!node || !contextId || !source.length) return null;
    node.contextLibrary = attachContextLibraryEntry(node, source, {
      id: String(contextId),
      name: `Chain context ${String(contextId).slice(0, 8)}`,
    });
    return node;
  };

  const flushPersistence = () => persistenceQueue;

  const ensurePersisted = async (nodeId, visiting = new Set()) => {
    let node = nodes.value[nodeId];
    if (!node) throw new Error('Retained lineage genotype is unavailable.');
    await persistenceQueue.catch(() => {});
    node = nodes.value[nodeId] || node;
    if (node.syncState === 'synced') return node;
    if (!node.ownership?.owned) throw new Error('This genotype is outside the authenticated workspace.');
    if (visiting.has(nodeId)) throw new Error('Retained lineage contains a parent cycle.');
    visiting.add(nodeId);
    for (const parentId of node.parentNodeIds || []) await ensurePersisted(parentId, visiting);
    const selectedLink = (node.contextLinks || []).find((link) => link.contextId === node.selectedContextId);
    if (!selectedLink) throw new Error('The selected chemical context is not linked.');
    const context = await persistContext(node.contextSource, `Generation ${Number(node.generation) || 0} context`);
    const selectedContextId = context.contextId;
    const result = await mainStore.lineageAction('saveNode', {
      nodeId: node.id,
      genotypeHex: node.genotypeHex || node.flower?.genotype?.toHexString?.(),
      parentNodeIds: node.parentNodeIds || (node.primaryParentNodeId ? [node.primaryParentNodeId] : []),
      primaryParentNodeId: node.primaryParentNodeId || null,
      selectedContextId,
      contextLinkKind: selectedLink.kind,
      source: node.source || (node.primaryParentNodeId ? 'mutation' : 'generated'),
    });
    nodes.value[nodeId] = { ...node, ...normalizeNode({ ...node, ...result.node }), syncState: 'synced' };
    visiting.delete(nodeId);
    return nodes.value[nodeId];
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

  const localDeletionToken = (items) => items
    .map((node) => `${node.id}:${node.lineageObject?.updatedAt || node.updatedAt || node.createdAt || 0}`)
    .sort()
    .join('|');

  const localDeletionPreview = (nodeId, descendants) => ({
    nodeId,
    parentNodeId: nodes.value[nodeId]?.primaryParentNodeId || null,
    nodes: descendants.map((node) => ({
      id: node.id,
      generation: Number(node.generation) || 0,
      tonDnaId: node.tonDnaId ?? null,
    })),
    blockers: descendants
      .filter((node) => Boolean(node.lineageObject?.mintPending))
      .map((node) => ({ nodeId: node.id, reason: 'mint-pending' })),
    token: localDeletionToken(descendants),
    localOnly: true,
  });

  const previewDeleteSubtree = async (nodeId) => {
    await persistenceQueue.catch(() => {});
    const descendants = localSubtreeNodes(nodeId);
    const failed = [];
    for (const candidate of descendants) {
      try { await ensurePersisted(candidate.id); }
      catch { failed.push(candidate.id); }
    }
    const refreshed = localSubtreeNodes(nodeId);
    const localPreview = localDeletionPreview(nodeId, refreshed);
    let serverPreview = null;
    try {
      serverPreview = await mainStore.lineageAction('previewDeleteSubtree', { nodeId });
    } catch (error) {
      if (!failed.length && refreshed.every((node) => node.syncState === 'synced')) throw error;
      return localPreview;
    }
    if (!failed.length) return serverPreview;
    const serverIds = new Set((serverPreview.nodes || []).map((node) => node.id));
    const localNodes = localPreview.nodes.filter((node) => !serverIds.has(node.id));
    return {
      ...serverPreview,
      nodes: [...(serverPreview.nodes || []), ...localNodes],
      blockers: [...(serverPreview.blockers || []), ...localPreview.blockers.filter((blocker) => !serverIds.has(blocker.nodeId))],
      serverToken: serverPreview.token,
      token: `${serverPreview.token}|local:${localPreview.token}`,
    };
  };

  const deleteLocalSubtree = async (preview) => {
    const result = preview.localOnly
      ? { ...preview, deleted: true }
      : await mainStore.lineageAction('deleteLocalSubtree', { nodeId: preview.nodeId, token: preview.serverToken || preview.token });
    const ids = new Set([
      ...(preview.nodes || []).map((node) => node.id),
      ...(result.nodes || []).map((node) => node.id),
    ]);
    for (const nodeId of ids) {
      delete nodes.value[nodeId];
      await Promise.all([
        deleteSpecimen(userId(), nodeId).catch(() => {}),
        deleteGardenSpecimen(userId(), nodeId).catch(() => {}),
      ]);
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
      if (mainStore.usingDevelopmentSession) {
        throw new Error('Local development previews are simulated and cannot be committed to TON. Open the staging Telegram app to mint.');
      }
      const connection = flowerStore.tonConnectionState(tonConnectUI?.account);
      if (!connection.ready || typeof tonConnectUI?.sendTransaction !== 'function') {
        throw new Error(connection.reason || 'Connect a TON wallet before minting.');
      }
      await mainStore.requireProvedTonWallet(tonConnectUI.account);
      if (!selectedNodeId.value) throw new Error('No lineage composition is selected.');
      await ensurePersisted(selectedNodeId.value);
      const prepared = await mainStore.lineageAction('prepareMint', { nodeId: selectedNodeId.value });
      for (const serverNode of prepared.nodes || []) {
        const existing = nodes.value[serverNode.id];
        const contextSource = prepared.contexts?.[serverNode.selectedContextId]?.source || existing?.contextSource || [];
        let flower = existing?.flower;
        if (!flower) {
          flowerStore.setEnvironmentContextSource(contextSource, serverNode.contextOverrideId ? 'lineage-explicit' : 'lineage-inherited');
          flower = flowerStore.createFlower(flowerStore.genotypeFromHexString(serverNode.genotypeHex));
        }
        nodes.value[serverNode.id] = {
          ...existing,
          ...normalizeNode({ ...existing, ...serverNode }),
          preview: serverNode.preview || existing?.preview || null,
          flower,
          contextSource: clone(contextSource),
          contextLibrary: attachContextLibraryEntry({ ...existing, ...serverNode }, contextSource, { id: serverNode.selectedContextId }),
          syncState: 'synced',
        };
      }
      const queue = (prepared.nodes || []).filter((node) => node.tonDnaId === null || node.tonDnaId === undefined);
      for (let index = 0; index < queue.length; index += 1) {
        const provedWalletAddress = await mainStore.requireProvedTonWallet(tonConnectUI.account);
        let node = nodes.value[queue[index].id] || queue[index];
        const parents = (node.parentNodeIds || []).map((parentId) => nodes.value[parentId]).filter(Boolean);
        if (!node.tonNodeRegistered
          && (parents.length !== (node.parentNodeIds || []).length || parents.some((parent) => parent.tonDnaId == null))) {
          throw new Error('Every parent composition must be confirmed before its child can be minted.');
        }
        const primaryParent = node.primaryParentNodeId ? nodes.value[node.primaryParentNodeId] : null;
        mintingProgress.value = { current: index + 1, total: queue.length, generation: node.generation };
        let recovered = await mainStore.lineageAction('recoverTon', { nodeId: node.id });
        if (recovered.tonDnaId === null || recovered.tonDnaId === undefined) {
          try {
            const context = prepared.contexts?.[node.selectedContextId];
            const thumbnailHash = node.preview?.contentHash;
            if (!context?.contextData) throw new Error('The canonical chemical context is unavailable for minting.');
            if (!validMintPreview(node.preview)) {
              throw new Error('The exact flower composition thumbnail was not published before minting.');
            }
            const entry = await flowerStore.deployDna(tonConnectUI, {
              nodeId: node.id,
              genotype: node.flower.genotype,
              parentNodeIds: node.parentNodeIds || [],
              primaryParentNodeId: node.primaryParentNodeId ?? null,
              parentDnaIds: parents.filter((parent) => parent.tonDnaId != null).map((parent) => parent.tonDnaId),
              primaryParentDnaId: primaryParent?.tonDnaId ?? null,
              contextOverrideHash: node.contextOverrideId,
              effectiveContextHash: node.selectedContextId,
              contextData: context.contextData,
              thumbnailHash,
              expectedWalletAddress: provedWalletAddress,
              onPrepared: ({ startDnaId, parentDnaIds, primaryParentDnaId, contextOverrideHash }) => mainStore.lineageAction('markMintPending', {
                nodeId: node.id,
                contextId: node.selectedContextId,
                thumbnailHash,
                startDnaId,
                parentTonDnaIds: parentDnaIds,
                primaryParentTonDnaId: primaryParentDnaId,
                contextOverrideHash,
              }),
              onCancelled: () => mainStore.lineageAction('clearMintPending', { nodeId: node.id }),
            });
            await mainStore.lineageAction('attachTon', {
              nodeId: node.id,
              tonDnaId: Number(entry.id),
            });
            recovered = { tonDnaId: Number(entry.id) };
          } catch (error) {
            recovered = await mainStore.lineageAction('recoverTon', { nodeId: node.id }).catch(() => ({ tonDnaId: null }));
            if (recovered.tonDnaId === null || recovered.tonDnaId === undefined) throw error;
          }
        }
        const loaded = await mainStore.lineageAction('loadNode', { nodeId: node.id });
        const contextSource = loaded.context?.source || node.contextSource || [];
        nodes.value[node.id] = {
          ...node,
          ...normalizeNode({ ...node, ...loaded.node }),
          contextSource: clone(contextSource),
          syncState: 'synced',
        };
        node = nodes.value[node.id];
        await mainStore.gameAction(
          'recordMint',
          { nodeId: node.id, contextId: node.selectedContextId, tonDnaId: Number(recovered.tonDnaId) },
          `mint-${node.id}-${node.selectedContextId}`,
        );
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
    beginRootDraft,
    replaceRootDraftGenotype,
    selectDraftContext,
    replaceDraftContextSource,
    commitRootDraft,
    createRoot,
    createChild,
    commitMutationCandidate,
    relinkContext,
    clearContext,
    removeContextVariant,
    addAcquiredNode,
    addAcquiredContext,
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
