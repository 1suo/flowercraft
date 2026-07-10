import { describe, expect, it } from 'vitest';
import { createDevelopmentSession } from '../../src/store/devSession';

describe('development Telegram session fallback', () => {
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

  it('accounts for local growth reservations', () => {
    const session = createDevelopmentSession(1_000);
    const reservation = session.gameAction('reserveGrowth', { requestedCells: 30 });
    session.gameAction('commitGrowth', { reservationId: reservation.reservationId, actualCells: 12 });
    expect(session.snapshot.growth.used).toBe(12);
    expect(session.snapshot.growth.reserved).toBe(0);
    expect(session.snapshot.growth.remaining).toBe(19_988);
  });
});
