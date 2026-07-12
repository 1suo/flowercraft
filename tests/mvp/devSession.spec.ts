import { describe, expect, it } from 'vitest';
import { createDevelopmentSession } from '../../src/store/devSession';

describe('development Telegram session fallback', () => {
  const memoryStorage = () => {
    const values = new Map<string, string>();
    return {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    };
  };

  it('provides a usable premium garden without Telegram launch data', () => {
    const session = createDevelopmentSession(1_000);
    expect(session.snapshot.premium.active).toBe(true);
    expect(session.snapshot.growth.remaining).toBe(20_000);
    expect(session.snapshot.seeds.remaining).toBe(100);
  });

  it('persists local lineage context inheritance', () => {
    const session = createDevelopmentSession(1_000);
    const { contextId } = session.lineageAction('saveContext', { source: [{ atom: 'H' }] });
    const root = session.lineageAction('saveNode', { genotypeHex: 'aa', parentNodeIds: [], contextOverrideId: contextId });
    const child = session.lineageAction('saveNode', { genotypeHex: 'bb', parentNodeIds: [root.node.id], primaryParentNodeId: root.node.id });
    expect(child.node.effectiveContextId).toBe(contextId);
    expect(child.node.generation).toBe(1);
    expect(session.lineageAction('listUserLineages').nodes.map((node) => node.id)).toEqual([root.node.id, child.node.id]);
  });

  it('relinks a genotype context without creating a generation', () => {
    const session = createDevelopmentSession(1_000);
    const first = session.lineageAction('saveContext', { source: [{ atom: 'H' }] });
    const second = session.lineageAction('saveContext', { source: [{ atom: 'O' }] });
    const root = session.lineageAction('saveNode', { genotypeHex: 'aa', parentNodeIds: [], contextOverrideId: first.contextId });
    const child = session.lineageAction('saveNode', { genotypeHex: 'bb', parentNodeIds: [root.node.id], primaryParentNodeId: root.node.id });
    const result = session.lineageAction('setContext', { nodeId: root.node.id, contextId: second.contextId });
    expect(result.nodes).toHaveLength(2);
    expect(session.lineageAction('loadNode', { nodeId: child.node.id }).node.effectiveContextId).toBe(second.contextId);
    expect(session.lineageAction('loadNode', { nodeId: child.node.id }).node.generation).toBe(1);
  });

  it('restores management of a retained unminted Lab flower', () => {
    const session = createDevelopmentSession(1_000);
    const { contextId } = session.lineageAction('saveContext', { source: [{ atom: 'H' }] });
    const root = session.lineageAction('saveNode', {
      nodeId: 'retained-root',
      genotypeHex: 'aa',
      parentNodeIds: [],
      contextOverrideId: contextId,
      ownershipKey: 'a'.repeat(64),
    });
    const claimed = session.lineageAction('claimLocalNode', {
      nodeId: root.node.id,
      genotypeHex: 'aa',
      ownershipKey: 'a'.repeat(64),
    });
    expect(claimed.node.ownerUserId).toBe(session.snapshot.id);
    expect(claimed.node.canManage).toBe(true);
  });

  it('accounts for local growth reservations', () => {
    const session = createDevelopmentSession(1_000);
    const reservation = session.gameAction('reserveGrowth', { requestedCells: 30 });
    session.gameAction('commitGrowth', { reservationId: reservation.reservationId, actualCells: 12 });
    expect(session.snapshot.growth.used).toBe(12);
    expect(session.snapshot.growth.reserved).toBe(0);
    expect(session.snapshot.growth.remaining).toBe(19_988);
  });

  it('keeps only lineage tips active in the development garden', () => {
    const session = createDevelopmentSession(1_000);
    const { contextId } = session.lineageAction('saveContext', { source: [{ atom: 'H' }] });
    const root = session.lineageAction('saveNode', { nodeId: 'root', genotypeHex: 'aa', parentNodeIds: [], contextOverrideId: contextId });
    const child = session.lineageAction('saveNode', { nodeId: 'child', genotypeHex: 'bb', parentNodeIds: [root.node.id], primaryParentNodeId: root.node.id });
    session.lineageAction('saveGarden', { nodeId: root.node.id, specimen: { version: 1, biology: { age: 4, graph: { edges: [[0, 1, 2]] } } }, age: 4 });
    session.lineageAction('setGardenSlot', { nodeId: root.node.id, slotIndex: 0 });
    const specimen = { version: 1, biology: { age: 8, graph: { edges: [[0, 1, 2]] } } };
    session.lineageAction('saveGarden', { nodeId: child.node.id, specimen, age: 8 });
    expect(session.lineageAction('listGarden').items.map((item) => item.nodeId)).toEqual(['child']);
    expect(session.lineageAction('listGarden').items[0].slotIndex).toBe(0);
    expect(session.lineageAction('listGarden').items[0].specimen).toEqual(specimen);
    expect(session.lineageAction('listGarden').items[0]).not.toHaveProperty('bakedMesh');
    session.lineageAction('deleteGarden', { nodeId: child.node.id });
    expect(session.lineageAction('listGarden').items.map((item) => item.nodeId)).toEqual(['root']);
    expect(session.lineageAction('listGarden').items[0].slotIndex).toBe(0);
  });

  it('buys Garden spots and places stored flowers independently', () => {
    const session = createDevelopmentSession(1_000);
    const { contextId } = session.lineageAction('saveContext', { source: [{ atom: 'H' }] });
    const root = session.lineageAction('saveNode', { nodeId: 'root', genotypeHex: 'aa', parentNodeIds: [], contextOverrideId: contextId });
    session.lineageAction('saveGarden', { nodeId: root.node.id, specimen: { version: 1, biology: { age: 4, graph: { edges: [[0, 1, 2]] } } }, age: 4 });
    expect(session.lineageAction('listGarden').spotCount).toBe(1);
    expect(session.lineageAction('buyGardenSpot').spotCount).toBe(2);
    expect(session.snapshot.coins).toBe(2_400);
    session.lineageAction('setGardenSlot', { nodeId: root.node.id, slotIndex: 1 });
    expect(session.lineageAction('listGarden').items[0].slotIndex).toBe(1);
  });

  it('restores development Garden state after a page reload', () => {
    const storage = memoryStorage();
    const first = createDevelopmentSession(1_000, { storage });
    const { contextId } = first.lineageAction('saveContext', { source: [{ atom: 'H' }] });
    const root = first.lineageAction('saveNode', { nodeId: 'persisted-root', genotypeHex: 'aa', parentNodeIds: [], contextOverrideId: contextId });
    first.lineageAction('saveGarden', {
      nodeId: root.node.id,
      specimen: { version: 1, biology: { age: 4, graph: { edges: [[0, 1, 2]] } } },
      age: 4,
    });
    first.lineageAction('buyGardenSpot');
    first.lineageAction('setGardenSlot', { nodeId: root.node.id, slotIndex: 1 });

    const reloaded = createDevelopmentSession(2_000, { storage });
    const garden = reloaded.lineageAction('listGarden');
    expect(garden.spotCount).toBe(2);
    expect(garden.items).toMatchObject([{ nodeId: root.node.id, slotIndex: 1 }]);
    expect(garden.items[0].specimen).toBeUndefined();
    expect(reloaded.snapshot.coins).toBe(2_400);
    expect(reloaded.lineageAction('listUserLineages').nodes.map((node) => node.id)).toContain(root.node.id);
  });
});
