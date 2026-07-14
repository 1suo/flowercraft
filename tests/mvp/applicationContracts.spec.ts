import { describe, expect, it } from 'vitest';
import { ACTION_STATUS, actionState, projectGardenActions, projectLabActions, projectMarketActions } from '../../src/contracts/actionState.js';
import { reconcileGardenItems } from '../../src/contracts/gardenState.js';
import { LINEAGE_KIND, gardenProtectionFor, lineageNodeForUser, lineageOwnership } from '../../src/contracts/lineage.js';
import { acceptUserSnapshot } from '../../src/contracts/userState.js';

describe('application data contracts', () => {
  it('makes an owned unminted node mutable, mintable, placeable, and deletable', () => {
    const node = lineageNodeForUser({ id: 'n1', creatorId: 7, ownerUserId: '7', tonDnaId: null }, '7');
    const retained = lineageOwnership({ id: 'n2', creatorId: '8', ownerUserId: '8', tonDnaId: null }, '7', { localGarden: true });
    expect(node.ownership.kind).toBe(LINEAGE_KIND.LOCAL);
    expect(node.ownership.permissions).toMatchObject({ view: true, extend: true, place: true, mint: true, changeContext: true, updatePreview: true, sellAccess: true, delete: true });
    expect(node).toMatchObject({ canManage: true, canDelete: true, canMint: true, canPlace: true });
    expect(retained.permissions).toMatchObject({ updatePreview: true, sellAccess: true });
    expect(gardenProtectionFor(node, '7')).toBe('local');
  });

  it('keeps canonical minted DNA immutable while creator and entitlement copies remain usable', () => {
    const created = lineageNodeForUser({ id: 'n1', creatorId: '7', ownerUserId: '7', tonDnaId: 3 }, 7);
    const acquired = lineageOwnership({ id: 'n2', creatorId: '8', ownerUserId: null, tonDnaId: 4 }, '7', { entitlement: true });
    expect(created.ownerUserId).toBeNull();
    expect(created.ownership.kind).toBe(LINEAGE_KIND.MINTED);
    expect(created.ownership.permissions).toMatchObject({ place: true, extend: true, mint: false, changeContext: false, updatePreview: true, sellAccess: true, delete: false });
    expect(acquired.kind).toBe(LINEAGE_KIND.ACQUIRED);
    expect(acquired.permissions).toMatchObject({ place: true, extend: true, updatePreview: false, sellAccess: false, delete: false });
  });

  it('rejects a late stale economy snapshot as one indivisible state', () => {
    const current = { id: '7', stateRevision: 4, coins: 80, growth: { remaining: 10 }, task: { current: null } };
    const stale = { id: '7', stateRevision: 3, coins: 100, growth: { remaining: 20 }, task: { current: { id: 'old' } } };
    expect(acceptUserSnapshot(current, stale)).toBe(current);
    expect(acceptUserSnapshot(current, { ...current, stateRevision: 5, coins: 90 }).coins).toBe(90);
  });

  it('projects connection, availability, and resource failures into finite action states', () => {
    expect(actionState({ connected: false, requiresConnection: true }).status).toBe(ACTION_STATUS.DISCONNECTED);
    expect(actionState({ remaining: 0, required: 1 }).status).toBe(ACTION_STATUS.INSUFFICIENT);
    const lab = projectLabActions({ connected: true, hasFlower: true, growthRemaining: 0, coins: 2, refillCost: 5 });
    expect(lab.grow.status).toBe(ACTION_STATUS.INSUFFICIENT);
    expect(lab.refill.status).toBe(ACTION_STATUS.INSUFFICIENT);
    const garden = projectGardenActions({ connected: true, hasFlower: true, canMint: true, walletConnected: false });
    expect(garden.mint.status).toBe(ACTION_STATUS.DISCONNECTED);
    const market = projectMarketActions({ connected: true, walletConnected: true, auctionActive: true, listed: true, lineageAvailable: true, coins: 50, bidAmount: 40, minimumBid: 60 });
    expect(market.bid.status).toBe(ACTION_STATUS.UNAVAILABLE);
    expect(projectMarketActions({ connected: true, walletConnected: true, walletOwnsDna: true, lineageAvailable: true, listPriceTon: 0.1 }).list.status).toBe(ACTION_STATUS.READY);
    expect(projectMarketActions({ connected: true, walletConnected: true, walletOwnsDna: true, lineageAvailable: true, listPriceTon: 0 }).list.reason).toContain('greater than zero');
    expect(projectMarketActions({ connected: true, appAccessSeller: true, lineageAvailable: true, openingBid: 0 }).auction.status).toBe(ACTION_STATUS.UNAVAILABLE);
    const raisedBid = projectMarketActions({ connected: true, auctionActive: true, coins: 15, bidAmount: 120, minimumBid: 110, currentBidEscrow: 100 });
    expect(raisedBid.bid.status).toBe(ACTION_STATUS.INSUFFICIENT);
    expect(projectMarketActions({ connected: true, auctionActive: true, coins: 20, bidAmount: 120, minimumBid: 110, currentBidEscrow: 100 }).bid.status).toBe(ACTION_STATUS.READY);
    expect(projectMarketActions({ connected: true, auctionActive: true, auctionEnded: true, bidAmount: 120, minimumBid: 110 }).bid.reason).toBe('This auction has ended.');
  });

  it('keeps local retry records but lets a successful server list own persisted placement', () => {
    const local = [
      { nodeId: 'stale', slotIndex: 0, serverSynced: true },
      { nodeId: 'pending', slotIndex: 1, serverSynced: false, syncState: 'pending' },
      { nodeId: 'kept', slotIndex: null, serverSynced: true },
    ];
    const result = reconcileGardenItems(local, [{ nodeId: 'kept', slotIndex: 2, placementRevision: 9 }]);
    expect(result).toEqual(expect.arrayContaining([
      expect.objectContaining({ nodeId: 'pending', slotIndex: 1 }),
      expect.objectContaining({ nodeId: 'kept', slotIndex: 2, placementRevision: 9 }),
    ]));
    expect(result.some((item) => item.nodeId === 'stale')).toBe(false);
  });
});
