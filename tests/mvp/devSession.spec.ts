import { describe, expect, it } from 'vitest';
import { createDevelopmentSession } from '../../src/store/devSession';
import { isCompleteUserSnapshot, userSnapshotParts } from '../../src/contracts/userState.js';
import { MINTED_FLOWER_PREVIEW_BUCKET, flowerPreviewStoragePath } from '../../src/contracts/preview.js';
import { rawCidV1FromSha256Hex } from '../../src/contracts/ipfs.js';

describe('development Telegram session fallback', () => {
  const publishPreview = (session: any, nodeId: string, contextId: string, digit = '1') => {
    const contentHash = digit.repeat(64);
    return session.lineageAction('savePreview', {
      nodeId,
      contextId,
      preview: {
        contextId,
        contentHash,
        visibility: 'public',
        bucket: MINTED_FLOWER_PREVIEW_BUCKET,
        storagePath: flowerPreviewStoragePath(contentHash),
      },
    });
  };

  const memoryStorage = () => {
    const values = new Map<string, string>();
    return {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    };
  };

  it('provides a usable licensed garden without Telegram launch data', () => {
    const session = createDevelopmentSession(1_000);
    expect(isCompleteUserSnapshot(session.snapshot)).toBe(true);
    expect(session.snapshot).not.toHaveProperty('acquiredNodeIds');
    expect(session.snapshot.referral).not.toHaveProperty('link');
    expect(userSnapshotParts(session.userSnapshot()).metadata).toEqual({ acquiredNodeIds: [], referralLink: null });
    expect(session.snapshot.license.active).toBe(true);
    expect(session.snapshot.growth.remaining).toBe(20_000);
    expect(session.snapshot.seeds.remaining).toBe(100);
  });

  it('rejects a malformed persisted user snapshot as one unit', () => {
    const storage = memoryStorage();
    storage.setItem('broken', JSON.stringify({
      version: 1,
      snapshot: { coins: -1, growth: { remaining: 999 } },
    }));
    const session = createDevelopmentSession(1_000, { storage, storageKey: 'broken' });
    expect(isCompleteUserSnapshot(session.snapshot)).toBe(true);
    expect(session.snapshot.coins).toBe(2_500);
    expect(session.snapshot.growth.remaining).toBe(20_000);
  });

  it('persists local lineage context inheritance', () => {
    const session = createDevelopmentSession(1_000);
    const { contextId } = session.lineageAction('saveContext', { source: [{ atom: 'H' }] });
    const root = session.lineageAction('saveNode', { genotypeHex: 'aa', parentNodeIds: [], selectedContextId: contextId, contextLinkKind: 'explicit' });
    const child = session.lineageAction('saveNode', {
      genotypeHex: 'bb',
      parentNodeIds: [root.node.id],
      primaryParentNodeId: root.node.id,
      selectedContextId: contextId,
      contextLinkKind: 'inherited',
    });
    expect(child.node.effectiveContextId).toBe(contextId);
    expect(child.node.generation).toBe(1);
    expect(session.lineageAction('listUserLineages').nodes.map((node) => node.id)).toEqual([root.node.id, child.node.id]);
  });

  it('commits a mutation child and seed spend as one idempotent action', () => {
    const storage = memoryStorage();
    const session = createDevelopmentSession(1_000, { storage });
    const { contextId } = session.lineageAction('saveContext', { source: [{ atom: 'H' }] });
    const root = session.lineageAction('saveNode', {
      nodeId: 'atomic-root',
      genotypeHex: 'aa',
      parentNodeIds: [],
      selectedContextId: contextId,
      contextLinkKind: 'explicit',
    });
    const payload = {
      requestId: 'atomic-request',
      batchId: 'batch-1',
      candidateId: 'candidate-1',
      nodeId: 'atomic-child',
      parentNodeId: root.node.id,
      genotypeHex: 'bb',
      selectedContextId: contextId,
    };
    const seedsBefore = session.snapshot.seeds.remaining;
    const committed = session.lineageAction('commitMutationCandidate', payload);

    expect(committed.node).toMatchObject({
      id: 'atomic-child',
      primaryParentNodeId: root.node.id,
      effectiveContextId: contextId,
      generation: 1,
    });
    expect(session.snapshot.seeds.remaining).toBe(seedsBefore - 1);
    expect(session.snapshot.acceptedGenerations).toBe(1);
    expect(session.lineageAction('commitMutationCandidate', payload)).toEqual(committed);
    expect(session.snapshot.seeds.remaining).toBe(seedsBefore - 1);
    expect(session.lineageAction('listUserLineages').nodes.filter((node) => node.id === 'atomic-child')).toHaveLength(1);
    expect(() => session.lineageAction('commitMutationCandidate', {
      ...payload,
      candidateId: 'candidate-2',
    })).toThrow('another candidate');

    const reloaded = createDevelopmentSession(2_000, { storage });
    expect(reloaded.lineageAction('commitMutationCandidate', payload)).toEqual(committed);
    expect(reloaded.snapshot.seeds.remaining).toBe(seedsBefore - 1);
  });

  it('relinks a genotype context without creating a generation', () => {
    const session = createDevelopmentSession(1_000);
    const first = session.lineageAction('saveContext', { source: [{ atom: 'H' }] });
    const second = session.lineageAction('saveContext', { source: [{ atom: 'O' }] });
    const explicit = session.lineageAction('saveContext', { source: [{ atom: 'N' }] });
    const root = session.lineageAction('saveNode', { genotypeHex: 'aa', parentNodeIds: [], selectedContextId: first.contextId, contextLinkKind: 'explicit' });
    const child = session.lineageAction('saveNode', { genotypeHex: 'bb', parentNodeIds: [root.node.id], primaryParentNodeId: root.node.id, selectedContextId: first.contextId, contextLinkKind: 'inherited' });
    const overridden = session.lineageAction('saveNode', { genotypeHex: 'cc', parentNodeIds: [root.node.id], primaryParentNodeId: root.node.id, selectedContextId: explicit.contextId, contextLinkKind: 'explicit' });
    const result = session.lineageAction('setContext', { nodeId: root.node.id, contextId: second.contextId });
    expect(result.nodes).toHaveLength(2);
    expect(session.lineageAction('loadNode', { nodeId: child.node.id }).node.effectiveContextId).toBe(second.contextId);
    expect(session.lineageAction('loadNode', { nodeId: child.node.id }).node.generation).toBe(1);
    expect(session.lineageAction('loadNode', { nodeId: overridden.node.id }).node).toMatchObject({ contextOverrideId: explicit.contextId, effectiveContextId: explicit.contextId });
  });

  it('does not orphan an inherited child when removing an explicit context link', () => {
    const session = createDevelopmentSession(1_000);
    const inherited = session.lineageAction('saveContext', { source: [{ atom: 'H' }] });
    const attached = session.lineageAction('saveContext', { source: [{ atom: 'O' }] });
    const root = session.lineageAction('saveNode', { genotypeHex: 'aa', parentNodeIds: [], selectedContextId: inherited.contextId, contextLinkKind: 'explicit' });
    const child = session.lineageAction('saveNode', { genotypeHex: 'bb', parentNodeIds: [root.node.id], primaryParentNodeId: root.node.id, selectedContextId: attached.contextId, contextLinkKind: 'explicit' });
    const grandchild = session.lineageAction('saveNode', { genotypeHex: 'cc', parentNodeIds: [child.node.id], primaryParentNodeId: child.node.id, selectedContextId: attached.contextId, contextLinkKind: 'inherited' });

    expect(() => session.lineageAction('clearContext', { nodeId: child.node.id })).toThrow('still inherits');
    session.lineageAction('setContext', { nodeId: grandchild.node.id, contextId: attached.contextId });
    const result = session.lineageAction('clearContext', { nodeId: child.node.id });

    expect(result.nodes).toHaveLength(1);
    expect(session.lineageAction('loadNode', { nodeId: child.node.id }).node).toMatchObject({ contextOverrideId: null, effectiveContextId: inherited.contextId });
    expect(session.lineageAction('loadNode', { nodeId: grandchild.node.id }).node).toMatchObject({ contextOverrideId: attached.contextId, effectiveContextId: attached.contextId });
  });

  it('records ownership explicitly when a genotype is first retained', () => {
    const session = createDevelopmentSession(1_000);
    const { contextId } = session.lineageAction('saveContext', { source: [{ atom: 'H' }] });
    const root = session.lineageAction('saveNode', {
      nodeId: 'retained-root',
      genotypeHex: 'aa',
      parentNodeIds: [],
      selectedContextId: contextId,
      contextLinkKind: 'explicit',
    });
    expect(root.node.lineageObject).toMatchObject({ ownerUserId: session.snapshot.id, origin: 'local-original' });
    expect(root.node.contextObject).toMatchObject({ ownerUserId: session.snapshot.id, origin: 'local-original' });
    expect(root.node.canManage).toBe(true);
    expect(() => session.lineageAction('claimLocalNode', { nodeId: root.node.id })).toThrow('unavailable');
  });

  it('accounts for local growth reservations', () => {
    const session = createDevelopmentSession(1_000);
    const reservation = session.gameAction('reserveGrowth', { requestedCells: 30 });
    session.gameAction('commitGrowth', { reservationId: reservation.reservationId, actualCells: 12 });
    expect(session.snapshot.growth.used).toBe(12);
    expect(session.snapshot.growth.reserved).toBe(0);
    expect(session.snapshot.growth.remaining).toBe(19_988);
    expect(session.snapshot.growth.refillCost).toBe(1);
  });

  it('settles an orphaned growth reservation while refilling', () => {
    const session = createDevelopmentSession(1_000);
    session.gameAction('reserveGrowth', { requestedCells: 30 });

    const result = session.gameAction('refillGrowth');

    expect(result).toEqual({ cost: 2, recoveredReservedCells: 30 });
    expect(session.snapshot.coins).toBe(2_498);
    expect(session.snapshot.growth).toMatchObject({ used: 0, reserved: 0, remaining: 20_000, refillCost: 0 });
  });

  it('keeps an orphaned growth reservation when refill coins are insufficient', () => {
    const session = createDevelopmentSession(1_000);
    session.snapshot.coins = 1;
    session.gameAction('reserveGrowth', { requestedCells: 30 });

    expect(() => session.gameAction('refillGrowth')).toThrow('Refilling requires 2 coins.');
    expect(session.snapshot.growth).toMatchObject({ used: 0, reserved: 30, remaining: 19_970 });
  });

  it('keeps only lineage tips active in the development garden', () => {
    const session = createDevelopmentSession(1_000);
    const { contextId } = session.lineageAction('saveContext', { source: [{ atom: 'H' }] });
    const root = session.lineageAction('saveNode', { nodeId: 'root', genotypeHex: 'aa', parentNodeIds: [], selectedContextId: contextId, contextLinkKind: 'explicit' });
    const child = session.lineageAction('saveNode', { nodeId: 'child', genotypeHex: 'bb', parentNodeIds: [root.node.id], primaryParentNodeId: root.node.id, selectedContextId: contextId, contextLinkKind: 'inherited' });
    session.lineageAction('saveGarden', { nodeId: root.node.id, specimen: { version: 1, biology: { age: 4, graph: { edges: [[0, 1, 2]] } } }, age: 4 });
    session.lineageAction('setGardenSlot', { nodeId: root.node.id, contextId, slotIndex: 0 });
    const specimen = { version: 1, biology: { age: 8, graph: { edges: [[0, 1, 2]] } } };
    const savedChild = session.lineageAction('saveGarden', { nodeId: child.node.id, specimen, age: 8 });
    expect(savedChild.placementRevision).toBe(2);
    expect(session.lineageAction('listGarden').items.map((item) => item.nodeId)).toEqual(['child']);
    expect(session.lineageAction('listGarden').items[0].slotIndex).toBe(0);
    expect(session.lineageAction('listGarden').items[0].targetSpecimen).toEqual(specimen);
    expect(session.lineageAction('listGarden').items[0]).not.toHaveProperty('bakedMesh');
    const deletedChild = session.lineageAction('deleteGarden', { nodeId: child.node.id, contextId });
    expect(deletedChild.placementRevision).toBe(3);
    expect(session.lineageAction('listGarden').items).toEqual([]);
    expect(session.lineageAction('loadNode', { nodeId: child.node.id }).node.canPlace).toBe(true);
  });

  it('buys Garden spots and places stored flowers independently', () => {
    const session = createDevelopmentSession(1_000);
    const { contextId } = session.lineageAction('saveContext', { source: [{ atom: 'H' }] });
    const root = session.lineageAction('saveNode', { nodeId: 'root', genotypeHex: 'aa', parentNodeIds: [], selectedContextId: contextId, contextLinkKind: 'explicit' });
    session.lineageAction('saveGarden', { nodeId: root.node.id, specimen: { version: 1, biology: { age: 4, graph: { edges: [[0, 1, 2]] } } }, age: 4 });
    expect(session.lineageAction('listGarden').spotCount).toBe(1);
    expect(session.lineageAction('buyGardenSpot').spotCount).toBe(2);
    expect(session.snapshot.coins).toBe(2_400);
    const placed = session.lineageAction('setGardenSlot', { nodeId: root.node.id, contextId, slotIndex: 1 });
    expect(placed.placementRevision).toBe(1);
    expect(session.lineageAction('listGarden')).toMatchObject({ placementRevision: 1, items: [{ slotIndex: 1 }] });
  });

  it('resets Garden growth when removing a placed flower', () => {
    const session = createDevelopmentSession(1_000);
    const { contextId } = session.lineageAction('saveContext', { source: [{ atom: 'H' }] });
    const root = session.lineageAction('saveNode', { nodeId: 'reset-root', genotypeHex: 'aa', parentNodeIds: [], selectedContextId: contextId, contextLinkKind: 'explicit' });
    const saved = session.lineageAction('saveGarden', { nodeId: root.node.id, specimen: { version: 1, biology: { age: 4, cells: [{}], graph: { edges: [] } } }, age: 4 });
    session.lineageAction('setGardenSlot', { nodeId: root.node.id, contextId, slotIndex: 0 });
    const reset = session.lineageAction('resetGardenPlacement', { nodeId: root.node.id, contextId, revision: saved.item.growthRevision, specimen: { version: 1, biology: { age: 0, cells: [{}], graph: { edges: [] } } } });
    expect(reset.item).toMatchObject({ slotIndex: null, gardenAge: 0, pendingPollen: 0, pendingSeeds: 0, lastGrowthAt: null });
    expect(reset.placementRevision).toBe(2);
  });

  it('restores development Garden state after a page reload', () => {
    const storage = memoryStorage();
    const first = createDevelopmentSession(1_000, { storage });
    const { contextId } = first.lineageAction('saveContext', { source: [{ atom: 'H' }] });
    const root = first.lineageAction('saveNode', { nodeId: 'persisted-root', genotypeHex: 'aa', parentNodeIds: [], selectedContextId: contextId, contextLinkKind: 'explicit' });
    first.lineageAction('saveGarden', {
      nodeId: root.node.id,
      specimen: { version: 1, biology: { age: 4, graph: { edges: [[0, 1, 2]] } } },
      age: 4,
    });
    first.lineageAction('buyGardenSpot');
    first.lineageAction('setGardenSlot', { nodeId: root.node.id, contextId, slotIndex: 1 });

    const reloaded = createDevelopmentSession(2_000, { storage });
    const garden = reloaded.lineageAction('listGarden');
    expect(garden.spotCount).toBe(2);
    expect(garden.placementRevision).toBe(1);
    expect(garden.items).toMatchObject([{ nodeId: root.node.id, slotIndex: 1 }]);
    expect(garden.items[0].specimen).toBeUndefined();
    expect(reloaded.snapshot.coins).toBe(2_400);
    expect(reloaded.lineageAction('listUserLineages').nodes.map((node) => node.id)).toContain(root.node.id);
  });

  it('rolls persisted development resources at shared time boundaries', () => {
    const storage = memoryStorage();
    const start = Date.UTC(2026, 0, 1, 1);
    const first = createDevelopmentSession(start, { storage });
    first.gameAction('claimDaily');
    first.gameAction('acceptMutation');
    const reservation = first.gameAction('reserveGrowth', { requestedCells: 20 });
    first.gameAction('commitGrowth', { reservationId: reservation.reservationId, actualCells: 20 });

    const sameDay = createDevelopmentSession(start + 1_000, { storage });
    expect(sameDay.snapshot.dailyBonus.claimable).toBe(false);
    expect(sameDay.snapshot.seeds.used).toBe(1);
    expect(sameDay.snapshot.growth.used).toBe(20);

    const nextDay = createDevelopmentSession(start + 24 * 60 * 60 * 1_000, { storage });
    expect(nextDay.snapshot.dailyBonus.claimable).toBe(true);
    expect(nextDay.snapshot.seeds).toMatchObject({ used: 0, remaining: 100 });
    expect(nextDay.snapshot.growth).toMatchObject({ used: 0, reserved: 0, remaining: 20_000, refillCost: 0 });
  });

  it('replays persisted development game events without applying rewards twice', () => {
    const storage = memoryStorage();
    const first = createDevelopmentSession(1_000, { storage });
    const mutation = first.gameAction('acceptMutation', {}, 'mutation-request');
    expect(first.gameAction('acceptMutation', {}, 'mutation-request')).toEqual(mutation);
    expect(first.snapshot.seeds.used).toBe(1);
    const { contextId } = first.lineageAction('saveContext', { source: [{ atom: 'H' }] });
    const root = first.lineageAction('saveNode', { nodeId: 'minted-node', genotypeHex: 'aa', parentNodeIds: [], selectedContextId: contextId, contextLinkKind: 'explicit' });
    publishPreview(first, root.node.id, contextId);
    first.lineageAction('attachTon', { nodeId: root.node.id, tonDnaId: 9, walletAddress: `0:${'1'.repeat(64)}` });
    const mintPayload = { nodeId: root.node.id, contextId, tonDnaId: 9 };
    expect(first.gameAction('recordMint', mintPayload)).toEqual({ mintedLineages: 1 });
    expect(first.gameAction('recordMint', mintPayload)).toEqual({ mintedLineages: 1 });

    const reloaded = createDevelopmentSession(2_000, { storage });
    expect(reloaded.gameAction('acceptMutation', {}, 'mutation-request')).toEqual(mutation);
    expect(reloaded.snapshot.seeds.used).toBe(1);
    expect(reloaded.snapshot.mintedLineages).toBe(1);
  });

  it('checkpoints passive Garden growth and harvests pollen plus seed credits', () => {
    const session = createDevelopmentSession(1_000);
    const { contextId } = session.lineageAction('saveContext', { source: [{ atom: 'H' }] });
    const root = session.lineageAction('saveNode', { nodeId: 'growing-root', genotypeHex: 'aa', parentNodeIds: [], selectedContextId: contextId, contextLinkKind: 'explicit' });
    publishPreview(session, root.node.id, contextId);
    session.lineageAction('attachTon', { nodeId: root.node.id, tonDnaId: 42, walletAddress: 'dev-wallet' });
    const saved = session.lineageAction('saveGarden', { nodeId: root.node.id, specimen: { version: 1, biology: { age: 4, cells: [{}], graph: { edges: [] }, nextParticleId: 0, nextSeedId: 0 } }, age: 4 });
    session.lineageAction('setGardenSlot', { nodeId: root.node.id, contextId, slotIndex: 0 });
    const initialized = session.lineageAction('initializeGardenGrowth', { nodeId: root.node.id, contextId, revision: saved.item.growthRevision, specimen: { version: 1, biology: { age: 0, cells: [{}], graph: { edges: [] }, nextParticleId: 0, nextSeedId: 0 } } });
    const grown = session.lineageAction('checkpointGardenGrowth', {
      nodeId: root.node.id,
      contextId,
      revision: initialized.item.growthRevision,
      steps: 1,
      pollen: 3,
      seeds: 2,
      specimen: { version: 1, biology: { age: 1, cells: [{}, {}], graph: { edges: [] }, particles: [{}], seeds: [{}], nextParticleId: 3, nextSeedId: 2 } },
    });
    expect(grown.item).toMatchObject({ gardenAge: 1, targetAge: 4, pendingPollen: 3, pendingSeeds: 2 });

    session.gameAction('acceptMutation');
    const harvest = session.gameAction('collectGarden', { nodeId: root.node.id, contextId });
    expect(harvest).toEqual({ nodeId: root.node.id, pollen: 3, seeds: 1, pendingSeeds: 1 });
    expect(session.snapshot.pollen).toBe(253);
    expect(session.snapshot.seeds.used).toBe(0);
    expect(session.lineageAction('listGarden').items[0].gardenSpecimen.biology).toMatchObject({ particles: [], seeds: [] });
  });

  it('discards pre-mint pollen while preserving seed yield', () => {
    const session = createDevelopmentSession(1_000);
    const { contextId } = session.lineageAction('saveContext', { source: [{ atom: 'H' }] });
    const root = session.lineageAction('saveNode', { nodeId: 'local-growing-root', genotypeHex: 'aa', parentNodeIds: [], selectedContextId: contextId, contextLinkKind: 'explicit' });
    const saved = session.lineageAction('saveGarden', { nodeId: root.node.id, specimen: { version: 1, biology: { age: 2, cells: [{}], graph: { edges: [] }, nextParticleId: 0, nextSeedId: 0 } }, age: 2 });
    session.lineageAction('setGardenSlot', { nodeId: root.node.id, contextId, slotIndex: 0 });
    const initialized = session.lineageAction('initializeGardenGrowth', { nodeId: root.node.id, contextId, revision: saved.item.growthRevision, specimen: { version: 1, biology: { age: 0, cells: [{}], graph: { edges: [] }, nextParticleId: 0, nextSeedId: 0 } } });
    const grown = session.lineageAction('checkpointGardenGrowth', {
      nodeId: root.node.id,
      contextId,
      revision: initialized.item.growthRevision,
      steps: 1,
      pollen: 2,
      seeds: 1,
      specimen: { version: 1, biology: { age: 1, cells: [{}], graph: { edges: [] }, nextParticleId: 2, nextSeedId: 1 } },
    });

    expect(grown.item).toMatchObject({ pendingPollen: 0, pendingSeeds: 1 });
    expect(session.snapshot.pollen).toBe(250);
  });

  it('previews and deletes a complete unprotected local subtree', () => {
    const session = createDevelopmentSession(1_000);
    const { contextId } = session.lineageAction('saveContext', { source: [{ atom: 'H' }] });
    const root = session.lineageAction('saveNode', { nodeId: 'tree-root', genotypeHex: 'aa', parentNodeIds: [], selectedContextId: contextId, contextLinkKind: 'explicit' });
    const child = session.lineageAction('saveNode', { nodeId: 'tree-child', genotypeHex: 'bb', parentNodeIds: [root.node.id], primaryParentNodeId: root.node.id, selectedContextId: contextId, contextLinkKind: 'inherited' });
    session.lineageAction('saveNode', { nodeId: 'tree-tip', genotypeHex: 'cc', parentNodeIds: [child.node.id], primaryParentNodeId: child.node.id, selectedContextId: contextId, contextLinkKind: 'inherited' });

    const preview = session.lineageAction('previewDeleteSubtree', { nodeId: child.node.id });
    expect(preview.blockers).toEqual([]);
    expect(preview.nodes.map((node) => node.id)).toEqual(['tree-child', 'tree-tip']);
    const deleted = session.lineageAction('deleteLocalSubtree', { nodeId: child.node.id, token: preview.token });
    expect(deleted.placementRevision).toBe(1);

    expect(session.lineageAction('listUserLineages').nodes.map((node) => node.id)).toEqual(['tree-root']);
    expect(session.lineageAction('loadNode', { nodeId: root.node.id }).node.childCount).toBe(0);
  });

  it('preserves app ownership after linking a composition to TON', () => {
    const session = createDevelopmentSession(1_000);
    const first = session.lineageAction('saveContext', { source: [{ atom: 'H' }] });
    const second = session.lineageAction('saveContext', { source: [{ atom: 'O' }] });
    const root = session.lineageAction('saveNode', {
      nodeId: 'permission-root',
      genotypeHex: 'aa',
      parentNodeIds: [],
      selectedContextId: first.contextId,
      contextLinkKind: 'explicit',
    });

    publishPreview(session, root.node.id, first.contextId);
    session.lineageAction('attachTon', { nodeId: root.node.id, tonDnaId: 7, walletAddress: '0:dev' });

    const minted = session.lineageAction('loadNode', { nodeId: root.node.id }).node;
    expect(minted).toMatchObject({ canManage: true, canDelete: true, canMint: false, canPlace: true });
    expect(minted.ownership).toMatchObject({ owned: true, minted: true, permissions: { extend: true, changeContext: true, delete: true } });
    session.lineageAction('setContext', { nodeId: root.node.id, contextId: second.contextId });
    publishPreview(session, root.node.id, second.contextId, '2');
    const recomposed = session.lineageAction('loadNode', { nodeId: root.node.id }).node;
    expect(recomposed).toMatchObject({ selectedContextId: second.contextId, canManage: true, canMint: true, tonDnaId: null });
    expect(() => session.lineageAction('saveNode', {
      nodeId: root.node.id,
      genotypeHex: 'bb',
      parentNodeIds: [],
      selectedContextId: second.contextId,
      contextLinkKind: 'explicit',
    })).toThrow('different bytes or ancestry');
    expect(session.lineageAction('previewDeleteSubtree', { nodeId: root.node.id }).blockers).toEqual([]);
    expect(session.lineageAction('prepareMint', { nodeId: root.node.id }).nodes[0]).toMatchObject({ canManage: true, canMint: true });
  });

  it('accepts a retained legacy IPFS preview without requiring it for new previews', () => {
    const session = createDevelopmentSession(1_000);
    const contentHash = 'a'.repeat(64);
    const ipfsCid = rawCidV1FromSha256Hex(contentHash);
    const { contextId } = session.lineageAction('saveContext', { source: [{ atom: 'H' }] });
    const root = session.lineageAction('saveNode', {
      nodeId: 'legacy-preview-root',
      genotypeHex: 'aa',
      parentNodeIds: [],
      selectedContextId: contextId,
      contextLinkKind: 'explicit',
    });
    expect(() => session.lineageAction('savePreview', {
      nodeId: root.node.id,
      contextId,
      preview: { contextId, contentHash, visibility: 'ipfs', ipfsCid: 'bafk-invalid' },
    })).toThrow('preview is invalid');
    session.lineageAction('savePreview', {
      nodeId: root.node.id,
      contextId,
      preview: {
        contextId,
        contentHash,
        visibility: 'ipfs',
        ipfsCid,
      },
    });
    expect(session.lineageAction('prepareMint', { nodeId: root.node.id }).nodes[0].preview)
      .toMatchObject({ visibility: 'ipfs', ipfsCid });
  });

  it('rejects attempts to replay an immutable genotype with different bytes', () => {
    const session = createDevelopmentSession(1_000);
    const { contextId } = session.lineageAction('saveContext', { source: [{ atom: 'H' }] });
    const root = session.lineageAction('saveNode', { nodeId: 'replay-root', genotypeHex: 'aa', parentNodeIds: [], selectedContextId: contextId, contextLinkKind: 'explicit' });
    const childPayload = { nodeId: 'replay-child', genotypeHex: 'bb', parentNodeIds: [root.node.id], primaryParentNodeId: root.node.id, selectedContextId: contextId, contextLinkKind: 'inherited' };
    session.lineageAction('saveNode', childPayload);

    expect(() => session.lineageAction('saveNode', { ...childPayload, genotypeHex: 'cc' })).toThrow('different bytes or ancestry');
    expect(session.lineageAction('loadNode', { nodeId: root.node.id }).node.childCount).toBe(1);
  });

  it('uses the complete shared sequential task progression', () => {
    const storage = memoryStorage();
    const session = createDevelopmentSession(1_000, { storage });
    expect(session.snapshot.task).toMatchObject({ index: 0, current: { id: 'age-10' } });
    expect(session.snapshot.task.upcoming.map((task) => task.id)).toEqual([
      'accept-1',
      'accept-3',
      'place-garden',
      'cells-100',
      'mint-lineage',
    ]);
    const reservation = session.gameAction('reserveGrowth', { requestedCells: 100 });
    session.gameAction('commitGrowth', { reservationId: reservation.reservationId, actualCells: 100, age: 10, cellCount: 100 });
    session.gameAction('claimTask', { taskId: 'age-10' });
    expect(session.snapshot.task).toMatchObject({ index: 1, current: { id: 'accept-1', progress: 0, claimable: false } });
    session.gameAction('acceptMutation');
    session.gameAction('claimTask', { taskId: 'accept-1' });
    expect(session.snapshot.task).toMatchObject({ index: 2, current: { id: 'accept-3', progress: 1, claimable: false } });
    session.gameAction('acceptMutation');
    session.gameAction('acceptMutation');
    session.gameAction('claimTask', { taskId: 'accept-3' });
    expect(session.snapshot.task).toMatchObject({ index: 3, current: { id: 'place-garden' } });
    const reloaded = createDevelopmentSession(2_000, { storage });
    expect(reloaded.snapshot.task).toMatchObject({ index: 3, current: { id: 'place-garden' } });
  });
});
