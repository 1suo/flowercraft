import { describe, expect, it } from 'vitest';
import { ACTION_STATUS, actionState, projectAccountActions, projectGardenActions, projectLabActions, projectMarketActions } from '../../src/contracts/actionState.js';
import { acceptsGardenListing, reconcileGardenItems } from '../../src/contracts/gardenState.js';
import { LINEAGE_KIND, gardenProtectionFor, lineageMintRecorderId, lineageNodeForUser, lineageOwnership } from '../../src/contracts/lineage.js';
import { acceptUserSnapshot, isCompleteUserSnapshot, sameUserSnapshotContent, userSnapshotParts } from '../../src/contracts/userState.js';
import { canonicalTonAddress, sameTonAddress, tonMessageAddress } from '../../src/contracts/tonAddress.js';
import { projectTaskState } from '../../src/contracts/progression.js';
import { Hypergraph } from '../../src/flower/hypergraph.js';
import { Address } from '@ton/core';

const snapshot = (overrides = {}) => ({
  id: '7', name: 'Gardener', username: null, photoUrl: null, stateRevision: 4,
  license: { active: false, source: null, grantedAt: null }, coins: 80, pollen: 0,
  growth: { limit: 2_000, used: 0, reserved: 0, remaining: 2_000, resetsAt: 1, refillCost: 0 },
  seeds: { limit: 10, used: 0, remaining: 10, resetsAt: 1 },
  dailyBonus: { claimable: true, coins: 25 },
  referral: { code: 'CODE', count: 0, qualifiedCount: 0, licenseTarget: 5, referredBy: null, vip: false },
  acceptedGenerations: 0, mintedLineages: 0, walletAddress: null, unreadNotifications: 0,
  league: { id: 'sprout', name: 'Sprout', min: 0, max: 499 },
  task: { complete: true, index: 4, current: null, upcoming: [] },
  ...overrides,
});

describe('application data contracts', () => {
  it('emits wallet message destinations in TEP-2 user-friendly form', () => {
    const raw = `0:${'1'.repeat(64)}`;
    const mainnet = tonMessageAddress(raw);
    const testnet = tonMessageAddress(raw, true);
    expect(mainnet).not.toContain(':');
    expect(testnet).not.toContain(':');
    expect(Address.parse(mainnet).toRawString()).toBe(raw);
    expect(Address.parse(testnet).toRawString()).toBe(raw);
    expect(mainnet).not.toBe(testnet);
    expect(tonMessageAddress('invalid')).toBe('');
  });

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
    const mintedByOwner = lineageOwnership({ id: 'n3', creatorId: '8', mintedByUserId: '7', ownerUserId: null, tonDnaId: 5 }, '7');
    const acquired = lineageOwnership({ id: 'n2', creatorId: '8', ownerUserId: null, tonDnaId: 4 }, '7', { entitlement: true });
    expect(created.ownerUserId).toBeNull();
    expect(created.ownership.kind).toBe(LINEAGE_KIND.MINTED);
    expect(created.ownership.permissions).toMatchObject({ place: true, extend: true, mint: false, changeContext: false, updatePreview: true, sellAccess: true, delete: false });
    expect(mintedByOwner.permissions).toMatchObject({ place: true, extend: true, updatePreview: true, sellAccess: true, delete: false });
    expect(acquired.kind).toBe(LINEAGE_KIND.ACQUIRED);
    expect(acquired.permissions).toMatchObject({ place: true, extend: true, updatePreview: false, sellAccess: false, delete: false });
    expect(lineageMintRecorderId({ creatorId: 'creator', mintedByUserId: 'owner' })).toBe('owner');
    expect(lineageMintRecorderId({ creatorId: 'legacy-creator' })).toBe('legacy-creator');
  });

  it('rejects a late stale economy snapshot as one indivisible state', () => {
    const current = snapshot();
    const stale = snapshot({ stateRevision: 3, coins: 100 });
    expect(acceptUserSnapshot(current, stale)).toBe(current);
    expect(acceptUserSnapshot(current, snapshot({ stateRevision: 5, coins: 90 })).coins).toBe(90);
    expect(acceptUserSnapshot(current, snapshot({ stateRevision: 4, coins: 90 }))).toBe(current);
    expect(acceptUserSnapshot(current, snapshot())).not.toBe(current);
    expect(sameUserSnapshotContent(current, snapshot())).toBe(true);
    expect(sameUserSnapshotContent(current, { coins: current.coins, ...current })).toBe(true);
    expect(isCompleteUserSnapshot(current)).toBe(true);
    expect(acceptUserSnapshot(current, { id: '7', stateRevision: 6, coins: 0 })).toBe(current);
    expect(isCompleteUserSnapshot(snapshot({ growth: { ...current.growth, remaining: 1_999 } }))).toBe(false);
    expect(isCompleteUserSnapshot(snapshot({ growth: { ...current.growth, limit: 3_000, remaining: 3_000 } }))).toBe(false);
    expect(isCompleteUserSnapshot(snapshot({ growth: { ...current.growth, used: 20, remaining: 1_980, refillCost: 0 } }))).toBe(false);
    expect(isCompleteUserSnapshot(snapshot({ seeds: { ...current.seeds, limit: 20, remaining: 20 } }))).toBe(false);
    expect(isCompleteUserSnapshot(snapshot({ task: { complete: false, index: 0, current: { id: 'broken' }, upcoming: [] } }))).toBe(false);
    const activeTask = projectTaskState(0, { maxAge: 10 });
    expect(isCompleteUserSnapshot(snapshot({ task: activeTask }))).toBe(true);
    expect(isCompleteUserSnapshot(snapshot({ task: { ...activeTask, current: { ...activeTask.current, rewardCoins: 999 } } }))).toBe(false);
    expect(isCompleteUserSnapshot(snapshot({ task: { ...activeTask, current: { ...activeTask.current, claimable: false } } }))).toBe(false);
    expect(isCompleteUserSnapshot(snapshot({ league: { id: 'eden', name: 'Eden', min: 10_000, max: Number.MAX_SAFE_INTEGER } }))).toBe(false);
    expect(isCompleteUserSnapshot(snapshot({ walletAddress: 42 }))).toBe(false);
    expect(isCompleteUserSnapshot(snapshot({ dailyBonus: { claimable: true, coins: 99 } }))).toBe(false);
    expect(isCompleteUserSnapshot(snapshot({ referral: { ...current.referral, licenseTarget: 9 } }))).toBe(false);
    expect(isCompleteUserSnapshot(snapshot({ referral: { ...current.referral, count: 0, qualifiedCount: 1 } }))).toBe(false);
    expect(isCompleteUserSnapshot(snapshot({ points: 0 }))).toBe(false);
    expect(isCompleteUserSnapshot(snapshot({ license: { ...current.license, premium: false } }))).toBe(false);
    expect(isCompleteUserSnapshot(snapshot({ referral: { ...current.referral, code: '' } }))).toBe(false);
    expect(isCompleteUserSnapshot(snapshot({ walletAddress: Address.parse(`0:${'0'.repeat(64)}`).toString() }))).toBe(false);
    expect(isCompleteUserSnapshot(snapshot({ walletAddress: `0:${'0'.repeat(64)}` }))).toBe(true);
    const parts = userSnapshotParts(snapshot({ acquiredNodeIds: ['n1', 'n1'], referral: { ...current.referral, link: 'https://t.me/example' } }));
    expect(parts.user).not.toHaveProperty('acquiredNodeIds');
    expect(parts.user.referral).not.toHaveProperty('link');
    expect(parts.metadata).toEqual({ acquiredNodeIds: ['n1'], referralLink: 'https://t.me/example' });
    expect(isCompleteUserSnapshot(parts.user)).toBe(true);
  });

  it('projects connection, availability, and resource failures into finite action states', () => {
    expect(actionState({ connected: false, requiresConnection: true }).status).toBe(ACTION_STATUS.DISCONNECTED);
    expect(actionState({ remaining: 0, required: 1 }).status).toBe(ACTION_STATUS.INSUFFICIENT);
    expect(actionState({ remaining: Number.NaN, required: 1 }).status).toBe(ACTION_STATUS.INSUFFICIENT);
    expect(actionState({ remaining: 10, required: -1 }).status).toBe(ACTION_STATUS.INSUFFICIENT);
    expect(actionState({ remaining: Number.POSITIVE_INFINITY, required: 0 }).status).toBe(ACTION_STATUS.READY);
    const lab = projectLabActions({ connected: true, hasFlower: true, growthRemaining: 0, coins: 2, refillCost: 5 });
    expect(lab.grow.status).toBe(ACTION_STATUS.INSUFFICIENT);
    expect(lab.refill.status).toBe(ACTION_STATUS.INSUFFICIENT);
    const manageableLab = projectLabActions({ connected: true, hasFlower: true, canManage: true, canDelete: true, canMint: true, walletConnected: true, walletReady: true });
    expect(manageableLab.newContext.status).toBe(ACTION_STATUS.READY);
    expect(manageableLab.deleteSubtree.status).toBe(ACTION_STATUS.READY);
    expect(manageableLab.mint.status).toBe(ACTION_STATUS.READY);
    expect(projectLabActions({ connected: false, hasFlower: true, canDelete: true, deleteRequiresConnection: false }).deleteSubtree.status).toBe(ACTION_STATUS.READY);
    expect(projectLabActions({ connected: true, hasFlower: true, canMint: true, walletConnected: true, walletReady: false, walletReason: 'Wrong TON network.' }).mint).toMatchObject({ status: ACTION_STATUS.UNAVAILABLE, reason: 'Wrong TON network.' });
    expect(projectLabActions({ connected: true, hasFlower: true, hasDraft: true, canManage: true }).newContext.reason).toContain('Finish');
    const garden = projectGardenActions({ connected: true, hasFlower: true, canMint: true, walletConnected: false });
    expect(garden.mint.status).toBe(ACTION_STATUS.DISCONNECTED);
    expect(projectGardenActions({ connected: true, hasFlower: true, canMint: true, walletConnected: true, walletReady: false, walletReason: 'Wrong TON network.' }).mint).toMatchObject({ status: ACTION_STATUS.UNAVAILABLE, reason: 'Wrong TON network.' });
    expect(projectGardenActions({ connected: true, hasFlower: true, canMint: false, walletConnected: true, walletReady: true }).mint.reason).toContain('manageable local DNA');
    const market = projectMarketActions({ connected: true, walletConnected: true, auctionActive: true, listed: true, lineageAvailable: true, coins: 50, bidAmount: 40, minimumBid: 60 });
    expect(market.bid.status).toBe(ACTION_STATUS.UNAVAILABLE);
    expect(projectMarketActions({ connected: true, walletConnected: true, walletOwnsDna: true, lineageAvailable: true, listPriceTon: 0.1 }).list.status).toBe(ACTION_STATUS.READY);
    expect(projectMarketActions({ connected: true, walletConnected: true, walletOwnsDna: true, lineageAvailable: true, listPriceTon: 0 }).list.reason).toContain('greater than zero');
    expect(projectMarketActions({ connected: true, walletConnected: true, walletReady: false, walletReason: 'Wrong TON network.', walletOwnsDna: true, lineageAvailable: true, listPriceTon: 1 }).list).toMatchObject({ status: ACTION_STATUS.UNAVAILABLE, reason: 'Wrong TON network.' });
    expect(projectMarketActions({ connected: true, appAccessSeller: true, lineageAvailable: true, openingBid: 0 }).auction.status).toBe(ACTION_STATUS.UNAVAILABLE);
    const raisedBid = projectMarketActions({ connected: true, auctionActive: true, coins: 15, bidAmount: 120, minimumBid: 110, currentBidEscrow: 100 });
    expect(raisedBid.bid.status).toBe(ACTION_STATUS.INSUFFICIENT);
    expect(projectMarketActions({ connected: true, auctionActive: true, coins: 20, bidAmount: 120, minimumBid: 110, currentBidEscrow: 100 }).bid.status).toBe(ACTION_STATUS.READY);
    expect(projectMarketActions({ connected: true, auctionActive: true, auctionEnded: true, bidAmount: 120, minimumBid: 110 }).bid.reason).toBe('This auction has ended.');
    const account = projectAccountActions({ connected: true, dailyClaimable: true, taskAvailable: true, taskClaimable: false, unreadCount: 2, paymentsAvailable: false, referralLinkAvailable: true, sharingAvailable: false, leaderboardPage: 2, leaderboardHasMore: true });
    expect(account.claimDaily.status).toBe(ACTION_STATUS.READY);
    expect(account.claimTask.status).toBe(ACTION_STATUS.UNAVAILABLE);
    expect(account.markNotifications.status).toBe(ACTION_STATUS.READY);
    expect(account.previousLeaderboard.status).toBe(ACTION_STATUS.READY);
    expect(account.nextLeaderboard.status).toBe(ACTION_STATUS.READY);
    expect(projectAccountActions({ connected: false }).loadLeaderboard.status).toBe(ACTION_STATUS.DISCONNECTED);
    expect(account.buyCoins.reason).toContain('invoices');
    expect(account.shareReferral.reason).toContain('sharing');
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

  it('accepts only garden listings at least as new as the current placement state', () => {
    expect(acceptsGardenListing(9, 8)).toBe(false);
    expect(acceptsGardenListing(9, 9)).toBe(true);
    expect(acceptsGardenListing(9, 10)).toBe(true);
    expect(reconcileGardenItems([{ nodeId: 'kept', serverSynced: true }], [{ slotIndex: 1 }])).toEqual([]);
  });

  it('treats raw and friendly TON addresses as one wallet identity', () => {
    const raw = `0:${'0'.repeat(64)}`;
    const friendly = Address.parse(raw).toString();
    expect(canonicalTonAddress(friendly)).toBe(raw);
    expect(sameTonAddress(raw, friendly)).toBe(true);
    expect(sameTonAddress(raw, 'invalid')).toBe(false);
  });

  it('reports topology rewrites blocked by remaining growth capacity', () => {
    const graph = new Hypergraph();
    graph.MAX_VERTICES = 1;
    expect(graph.seedClosedSurface(0)).toEqual({ added: [], removed: [] });
    expect(graph.capacityBlockedRequired).toBe(3);
  });
});
