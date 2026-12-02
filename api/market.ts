import crypto from 'node:crypto';
import { VercelRequest, VercelResponse } from '@vercel/node';
import { db } from './_utils/database.js';
import { ECONOMY, auctionMinimumBid } from './_utils/economy.js';
import { ApiError, asInteger, asString, bodyObject, requireTelegramUser, sendError } from './_utils/http.js';
import { bumpUserRevision, hasVisibleUserChange, notificationWrite, rollUserRecord, userSnapshot } from './_utils/users.js';
import { isVerifiedTonCatalogRecord, tonCatalog, tonGraphScope } from './_utils/tonCatalog.js';
import { requireProvedWallet } from './_utils/tonProof.js';
import {
  CHAIN_LINK_SOURCE,
  CONTEXT_LINK_KIND,
  compositionChainLink,
  compositionId,
  createLineageObject,
  lineageOwnership,
  normalizeContextLinks,
  ownsContextObject,
  ownsLineageObject,
} from '../src/contracts/lineage.js';
import { canonicalTonAddress } from '../src/contracts/tonAddress.js';
import {
  acquiredContextObject,
  acquiredLineageObject,
  chainCompositionRef,
  contextLink,
  contextObjectRef,
  lineageObjectRef,
  withChainLink,
} from './_utils/lineageWorkspace.js';

function compareNodeIdentity(left: any, right: any) {
  const leftId = String(left.id ?? left.tonDnaId ?? '');
  const rightId = String(right.id ?? right.tonDnaId ?? '');
  return leftId < rightId ? -1 : leftId > rightId ? 1 : 0;
}

function sortNodes(nodes: any[], sort: string) {
  const copy = [...nodes];
  if (sort === 'popular') return copy.sort((a, b) => (b.purchaseCount + b.accessCount) - (a.purchaseCount + a.accessCount) || compareNodeIdentity(a, b));
  if (sort === 'price-asc') return copy.sort((a, b) => {
    const left = BigInt(a.tonPriceNano);
    const right = BigInt(b.tonPriceNano);
    return left < right ? -1 : left > right ? 1 : compareNodeIdentity(a, b);
  });
  if (sort === 'price-desc') return copy.sort((a, b) => {
    const left = BigInt(a.tonPriceNano);
    const right = BigInt(b.tonPriceNano);
    return left > right ? -1 : left < right ? 1 : compareNodeIdentity(a, b);
  });
  return copy.sort((a, b) => b.createdAt - a.createdAt || compareNodeIdentity(a, b));
}

function canSellTonAccess(
  ownership: ReturnType<typeof lineageOwnership> | null,
  chainLink: any,
  tonItem: { purchaseCount?: any; ownerAddress?: any } | null,
  userWalletAddress: string | null,
) {
  if (!ownership?.permissions.sellAccess) return false;
  if (chainLink?.source === CHAIN_LINK_SOURCE.MINT) {
    const purchaseCount = Math.max(0, Number(tonItem?.purchaseCount) || 0);
    const tonOwner = canonicalTonAddress(tonItem?.ownerAddress);
    if (purchaseCount > 0 && tonOwner && tonOwner !== userWalletAddress) {
      return false;
    }
  }
  return true;
}

function marketNodeForUser(
  node: any,
  userId: string,
  genotype: any,
  lineageObject: any,
  contextObject: any,
  userWalletAddress: string | null = null,
) {
  const contextId = String(node.contextId || node.effectiveContextId || '');
  const linked = compositionChainLink(lineageObject, contextId);
  let exactObject: any = null;
  if (linked?.tonDnaId === Number(node.tonDnaId)
    && normalizeContextLinks(lineageObject?.contextLinks).some((link) => link.contextId === contextId)) {
    try { exactObject = createLineageObject({ ...lineageObject, selectedContextId: contextId }); }
    catch {}
  }
  const ownership = genotype && exactObject
    ? lineageOwnership(genotype, userId, exactObject, contextObject)
    : null;
  const sellAccess = canSellTonAccess(ownership, linked, node, userWalletAddress);
  return { ...node, canSellAccess: Boolean(ownership?.permissions.sellAccess && sellAccess) };
}

async function marketNodesForUser(nodes: any[], userId: string) {
  nodes = nodes.filter(isVerifiedTonCatalogRecord);
  const nodeIds = [...new Set(nodes.map((node) => node.lineageNodeId).filter(Boolean).map(String))];
  const contextIds = [...new Set(nodes.map((node) => node.contextId || node.effectiveContextId).filter(Boolean).map(String))];
  const [userDoc, canonical, lineageObjects, contextObjects] = await Promise.all([
    db.collection('users').doc(userId).get(),
    nodeIds.length ? db.getAll(...nodeIds.map((nodeId) => db.collection('lineageNodes').doc(nodeId))) : [],
    nodeIds.length ? db.getAll(...nodeIds.map((nodeId) => lineageObjectRef(db, userId, nodeId))) : [],
    contextIds.length ? db.getAll(...contextIds.map((contextId) => contextObjectRef(db, userId, contextId))) : [],
  ]);
  const userWalletAddress = canonicalTonAddress(userDoc.data()?.walletAddress) || null;
  const genotypeMap = new Map(canonical.filter((doc) => doc.exists).map((doc) => [doc.id, { id: doc.id, ...doc.data() }]));
  const objectMap = new Map(lineageObjects
    .filter((doc) => doc.exists && ownsLineageObject(doc.data(), userId, doc.id))
    .map((doc) => [doc.id, doc.data()]));
  const contextMap = new Map(contextObjects
    .filter((doc) => doc.exists && ownsContextObject(doc.data(), userId, doc.id))
    .map((doc) => [doc.id, doc.data()]));
  return nodes.map((node) => {
    const nodeId = String(node.lineageNodeId || '');
    const contextId = String(node.contextId || node.effectiveContextId || '');
    return marketNodeForUser(node, userId, genotypeMap.get(nodeId), objectMap.get(nodeId), contextMap.get(contextId), userWalletAddress);
  });
}

async function activeAuctions(compositionIds: unknown[]) {
  const scopedCompositionIds = [...new Set(compositionIds.filter(Boolean).map(String))];
  if (!scopedCompositionIds.length) return new Map();
  const snapshots = await Promise.all(Array.from({ length: Math.ceil(scopedCompositionIds.length / 30) }, (_, index) => (
    db.collection('auctions')
      .where('status', '==', 'active')
      .where('compositionId', 'in', scopedCompositionIds.slice(index * 30, index * 30 + 30))
      .get()
  )));
  return new Map(snapshots.flatMap((snapshot) => snapshot.docs)
    .map((doc) => [doc.data().compositionId, { id: doc.id, ...doc.data() }]));
}

async function settleAuctionById(
  database: typeof db,
  auctionId: string,
  now: number,
  userId = '',
  preloadedAuction: any = null,
) {
  const auctionRef = database.collection('auctions').doc(auctionId);
  let initialAuction = preloadedAuction;
  if (!initialAuction) {
    const initial = await auctionRef.get();
    if (!initial.exists) throw new ApiError(404, 'auction_not_found', 'Auction not found');
    initialAuction = initial.data() || {};
  }
  const winnerRef = initialAuction.highestBidderId
    ? database.collection('users').doc(String(initialAuction.highestBidderId))
    : null;
  const sellerRef = database.collection('users').doc(String(initialAuction.sellerId));
  const nodeId = String(initialAuction.nodeId || '');
  const contextId = String(initialAuction.contextId || '');
  const exactCompositionId = compositionId(nodeId, contextId);
  if (exactCompositionId !== String(initialAuction.compositionId || '')) {
    throw new ApiError(409, 'auction_composition_invalid', 'Auction composition identity is invalid');
  }
  const nodeRef = database.collection('lineageNodes').doc(nodeId);
  const canonicalContextRef = database.collection('chemicalContexts').doc(contextId);
  const compositionRef = database.collection('chainCompositions').doc(exactCompositionId);
  const winnerObjectRef = winnerRef ? lineageObjectRef(database, winnerRef.id, nodeId) : null;
  const winnerContextRef = winnerRef ? contextObjectRef(database, winnerRef.id, contextId) : null;

  return database.runTransaction(async (tx) => {
    const [auctionDoc, sellerDoc, winnerDoc, nodeDoc, contextDoc, compositionDoc, winnerObjectDoc, winnerContextDoc] = await Promise.all([
      tx.get(auctionRef),
      tx.get(sellerRef),
      winnerRef ? tx.get(winnerRef) : Promise.resolve(null),
      tx.get(nodeRef),
      tx.get(canonicalContextRef),
      tx.get(compositionRef),
      winnerObjectRef ? tx.get(winnerObjectRef) : Promise.resolve(null),
      winnerContextRef ? tx.get(winnerContextRef) : Promise.resolve(null),
    ]);
    const auction: any = auctionDoc.data() || {};
    if (auction.status === 'settled') {
      const caller = userId === sellerRef.id
        ? sellerDoc
        : userId === winnerRef?.id
          ? winnerDoc
          : null;
      const callerSource = caller?.data() || null;
      const callerUser = callerSource ? rollUserRecord(callerSource, now) : null;
      if (callerUser && hasVisibleUserChange(callerSource, callerUser, now)) {
        bumpUserRevision(callerUser);
        tx.set(caller!.ref, callerUser);
      }
      if (compositionDoc.exists) tx.update(compositionRef, { activeAuctionId: null, updatedAt: now });
      return {
        repeated: true,
        winnerId: auction.highestBidderId,
        user: callerUser ? userSnapshot(callerUser, now) : undefined,
      };
    }
    if (auction.status !== 'active' || Number(auction.endsAt) > now) {
      throw new ApiError(409, 'auction_not_ended', 'Auction has not ended');
    }
    if (!sellerDoc.exists) throw new ApiError(409, 'seller_missing', 'Auction seller is unavailable');
    if (!nodeDoc.exists || !contextDoc.exists || !compositionDoc.exists
      || Number(compositionDoc.data()?.tonDnaId) !== Number(auction.tonDnaId)
      || compositionDoc.data()?.catalogStatus !== 'verified') {
      throw new ApiError(409, 'auction_composition_missing', 'Auction chain composition is unavailable');
    }

    if (!winnerDoc?.exists || !winnerRef || !winnerObjectRef || !winnerContextRef) {
      tx.update(auctionRef, { status: 'settled', settledAt: now, settlement: 'no-bids' });
      tx.update(compositionRef, { activeAuctionId: null, updatedAt: now });
      return { winnerId: null };
    }

    const existingObject: any = winnerObjectDoc?.data() || null;
    const existingContext: any = winnerContextDoc?.data() || null;
    if (winnerObjectDoc?.exists && !ownsLineageObject(existingObject, winnerRef.id, nodeId)) {
      throw new ApiError(409, 'workspace_object_conflict', 'The winner workspace genotype identity is invalid');
    }
    if (winnerContextDoc?.exists && !ownsContextObject(existingContext, winnerRef.id, contextId)) {
      throw new ApiError(409, 'context_object_conflict', 'The winner workspace context identity is invalid');
    }
    let nextObject = winnerObjectDoc?.exists
      ? createLineageObject({
          ...existingObject,
          contextLinks: normalizeContextLinks([
            ...(existingObject.contextLinks || []),
            contextLink(contextId, CONTEXT_LINK_KIND.EXPLICIT, null, now),
          ]),
          updatedAt: now,
        })
      : acquiredLineageObject(nodeId, contextId, winnerRef.id, Number(auction.tonDnaId), now);
    nextObject = createLineageObject({
      ...nextObject,
      previewsByContext: {
        ...(nextObject.previewsByContext || {}),
        ...(compositionDoc.data()?.preview ? { [contextId]: compositionDoc.data()?.preview } : {}),
      },
      updatedAt: now,
    });
    nextObject = withChainLink(nextObject, {
      nodeId,
      contextId,
      tonDnaId: Number(auction.tonDnaId),
      source: CHAIN_LINK_SOURCE.AUCTION_COPY,
      linkedAt: now,
    });

    const highestBid = Math.max(0, Number(auction.highestBid) || 0);
    const fee = Math.floor(highestBid * ECONOMY.auctionFeeBps / 10_000);
    const seller = rollUserRecord(sellerDoc.data() || {}, now);
    const winner = rollUserRecord(winnerDoc.data() || {}, now);
    seller.coins += highestBid - fee;
    seller.unreadNotifications += 1;
    winner.unreadNotifications += 1;
    bumpUserRevision(seller);
    bumpUserRevision(winner);

    tx.set(sellerRef, seller);
    tx.set(winnerRef, winner);
    tx.set(winnerObjectRef, nextObject);
    if (!winnerContextDoc?.exists) tx.create(winnerContextRef, acquiredContextObject(contextId, winnerRef.id, now));
    tx.update(compositionRef, {
      accessCount: Math.max(0, Number(compositionDoc.data()?.accessCount) || 0) + 1,
      activeAuctionId: null,
      updatedAt: now,
    });
    tx.update(auctionRef, {
      status: 'settled',
      settledAt: now,
      protocolFeeCoins: fee,
      sellerProceedsCoins: highestBid - fee,
    });
    notificationWrite(tx, database, sellerRef.id, 'auction-sold-' + auctionId, {
      type: 'auction', title: 'Lineage access sold', message: 'Auction settled for ' + highestBid + ' coins.'
    }, now);
    notificationWrite(tx, database, winnerRef.id, 'auction-won-' + auctionId, {
      type: 'auction', title: 'Auction won', message: 'A genotype and context app copy is now available in the Lab.'
    }, now);
    return {
      winnerId: winnerRef.id,
      highestBid,
      fee,
      acquiredNodeId: userId === winnerRef.id ? nodeId : undefined,
      user: userId === sellerRef.id ? userSnapshot(seller, now) : userId === winnerRef.id ? userSnapshot(winner, now) : undefined,
    };
  });
}

async function settleExpiredAuctions(database: typeof db, now: number, limit = 4) {
  const expired = await database.collection('auctions')
    .where('status', '==', 'active')
    .where('endsAt', '<=', now)
    .orderBy('endsAt', 'asc')
    .limit(limit)
    .get();
  for (const doc of expired.docs) {
    try {
      await settleAuctionById(database, doc.id, now, '', doc.data());
    } catch (error) {
      console.error('Opportunistic auction settlement failed', doc.id, error);
    }
  }
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    const telegram = requireTelegramUser(req);
    const userId = String(telegram.id);
    const now = Date.now();

    if (req.method === 'GET') {
      await settleExpiredAuctions(db, now, 4);
      const graphValue = Array.isArray(req.query.graph) ? req.query.graph[0] : req.query.graph;
      if (graphValue !== undefined) {
        const tonDnaId = asInteger(graphValue, 0, Number.MAX_SAFE_INTEGER);
        const graph = await tonGraphScope(tonDnaId);
        const projectedNodes = await marketNodesForUser(graph.nodes, userId);
        const auctions = await activeAuctions(projectedNodes.map((node: any) => node.compositionId));
        return res.status(200).json({
          ...graph,
          nodes: projectedNodes.map((node: any) => ({
            ...node,
            auction: node.compositionId ? auctions.get(node.compositionId) || null : null,
          })),
        });
      }
      const sort = String(Array.isArray(req.query.sort) ? req.query.sort[0] : req.query.sort || 'latest');
      const filter = String(Array.isArray(req.query.filter) ? req.query.filter[0] : req.query.filter || 'all');
      const mineValue = req.query.mine === undefined
        ? ''
        : String(Array.isArray(req.query.mine) ? req.query.mine[0] : req.query.mine);
      if (mineValue && mineValue !== '1') throw new ApiError(400, 'invalid_mine_filter', 'mine must be 1 when provided');
      const ownerAddress = mineValue === '1'
        ? (await requireProvedWallet(req, userId)).walletAddress
        : '';
      const page = asInteger(Array.isArray(req.query.page) ? req.query.page[0] : req.query.page, 1, 1000, 1);
      const pageSize = 20;
      const catalog = await tonCatalog();
      let candidates = catalog.records.filter(isVerifiedTonCatalogRecord);
      if (filter === 'auction') {
        const activeSnap = await db.collection('auctions').where('status', '==', 'active').limit(500).get();
        const activeCompositionIds = new Set(
          activeSnap.docs
            .filter((doc) => Number(doc.data()?.endsAt) > now)
            .map((doc) => String(doc.data()?.compositionId || ''))
            .filter(Boolean),
        );
        candidates = candidates.filter((node) => node.compositionId && activeCompositionIds.has(String(node.compositionId)));
      }
      if (filter === 'sale') candidates = candidates.filter((node) => node.isForSale);
      if (ownerAddress) candidates = candidates.filter((node) => canonicalTonAddress(node.ownerAddress) === ownerAddress);
      candidates = sortNodes(candidates, sort);
      const start = (page - 1) * pageSize;
      const pageSlice = candidates.slice(start, start + pageSize);
      const projectedNodes = await marketNodesForUser(pageSlice, userId);
      const auctions = await activeAuctions(projectedNodes.map((node: any) => node.compositionId));
      const items = projectedNodes.map((node) => ({
        ...node,
        auction: node.compositionId ? auctions.get(node.compositionId) || null : null,
      }));
      return res.status(200).json({
        items,
        page,
        pageSize,
        hasMore: start + pageSize < candidates.length,
        catalogProgress: catalog.progress,
      });
    }
    if (req.method !== 'POST') throw new ApiError(405, 'method_not_allowed', 'Method not allowed');

    await settleExpiredAuctions(db, now, 4);
    const body = bodyObject(req);
    const action = asString(body.action, 'action', 32);
    const payload = body.payload && typeof body.payload === 'object' ? body.payload : {};

    if (action === 'createAuction') {
      const nodeId = asString(payload.nodeId, 'node_id', 80);
      const contextId = asString(payload.contextId, 'context_id', 80);
      const tonDnaId = asInteger(payload.tonDnaId, 0, Number.MAX_SAFE_INTEGER);
      const exactCompositionId = compositionId(nodeId, contextId);
      const openingBid = asInteger(payload.openingBid, 1, 10_000_000);
      const catalogComposition = await chainCompositionRef(db, nodeId, contextId).get();
      if (!catalogComposition.exists || catalogComposition.data()?.catalogStatus !== 'verified') {
        throw new ApiError(404, 'composition_not_found', 'The exact chain composition was not found');
      }
      const existing = await db.collection('auctions')
        .where('compositionId', '==', exactCompositionId)
        .where('status', '==', 'active')
        .limit(1)
        .get();
      if (!existing.empty) {
        const active: any = existing.docs[0].data() || {};
        if (String(active.sellerId) === userId && Number(active.openingBid) === openingBid) {
          return res.status(200).json({ auctionId: existing.docs[0].id, endsAt: Number(active.endsAt), repeated: true });
        }
        throw new ApiError(409, 'auction_exists', 'An active auction already exists for this composition');
      }
      const auctionId = crypto.randomUUID();
      const auctionRef = db.collection('auctions').doc(auctionId);
      const nodeRef = db.collection('lineageNodes').doc(nodeId);
      const objectRef = lineageObjectRef(db, userId, nodeId);
      const ownedContextRef = contextObjectRef(db, userId, contextId);
      const compositionRef = chainCompositionRef(db, nodeId, contextId);
      const created = await db.runTransaction(async (tx) => {
        const [userDoc, node, objectDoc, contextDoc, compositionDoc] = await Promise.all([
          tx.get(db.collection('users').doc(userId)),
          tx.get(nodeRef),
          tx.get(objectRef),
          tx.get(ownedContextRef),
          tx.get(compositionRef),
        ]);
        if (!node.exists || !compositionDoc.exists || Number(compositionDoc.data()?.tonDnaId) !== tonDnaId
          || compositionDoc.data()?.catalogStatus !== 'verified') {
          throw new ApiError(404, 'composition_not_found', 'The exact chain composition was not found');
        }
        const lineageObject: any = objectDoc.data() || {};
        const contextObject = contextDoc.data() || null;
        if (!objectDoc.exists || !ownsLineageObject(lineageObject, userId, nodeId)
          || !contextDoc.exists || !ownsContextObject(contextObject, userId, contextId)) {
          throw new ApiError(403, 'workspace_object_required', 'This composition is outside the authenticated workspace');
        }
        const activeAuctionId = compositionDoc.data()?.activeAuctionId
          ? String(compositionDoc.data()?.activeAuctionId)
          : '';
        if (activeAuctionId) {
          const activeAuction = await tx.get(db.collection('auctions').doc(activeAuctionId));
          const active: any = activeAuction.data() || {};
          if (activeAuction.exists && active.status === 'active') {
            if (String(active.sellerId) === userId && Number(active.openingBid) === openingBid) {
              return { auctionId: activeAuction.id, endsAt: Number(active.endsAt), repeated: true };
            }
            throw new ApiError(409, 'auction_exists', 'An active auction already exists for this composition');
          }
        }
        let exactObject: any;
        try { exactObject = createLineageObject({ ...lineageObject, selectedContextId: contextId }); }
        catch { throw new ApiError(409, 'context_link_required', 'The auction context is not linked to this workspace genotype'); }
        const chainLink = compositionChainLink(exactObject, contextId);
        const ownership = lineageOwnership({ id: node.id, ...node.data() }, userId, exactObject, contextObject);
        const userWalletAddress = canonicalTonAddress(userDoc.data()?.walletAddress) || null;
        if (!ownership.permissions.sellAccess || chainLink?.tonDnaId !== tonDnaId
          || !canSellTonAccess(ownership, chainLink, compositionDoc.data(), userWalletAddress)) {
          throw new ApiError(403, 'auction_seller_required', 'The exact chain composition is not owned in this workspace');
        }
        tx.create(auctionRef, {
          id: auctionId,
          compositionId: exactCompositionId,
          nodeId,
          contextId,
          tonDnaId,
          sellerId: userId,
          openingBid,
          highestBid: 0,
          highestBidderId: null,
          bidCount: 0,
          status: 'active',
          createdAt: now,
          endsAt: now + ECONOMY.auctionDurationMs,
        });
        tx.update(compositionRef, { activeAuctionId: auctionId, updatedAt: now });
        return { auctionId, endsAt: now + ECONOMY.auctionDurationMs, repeated: false };
      });
      return res.status(200).json(created);
    }

    if (action === 'bid') {
      const auctionId = asString(payload.auctionId, 'auction_id', 80);
      const amount = asInteger(payload.amount, 1, 10_000_000);
      const auctionRef = db.collection('auctions').doc(auctionId);
      const bidderRef = db.collection('users').doc(userId);
      const bidResult = await db.runTransaction(async (tx) => {
        const auctionDoc = await tx.get(auctionRef);
        if (!auctionDoc.exists) throw new ApiError(404, 'auction_not_found', 'Auction not found');
        const auction: any = auctionDoc.data() || {};
        const compositionDoc = await tx.get(db.collection('chainCompositions').doc(String(auction.compositionId || '')));
        if (!compositionDoc.exists || compositionDoc.data()?.catalogStatus !== 'verified') {
          throw new ApiError(409, 'auction_composition_unavailable', 'Auction chain composition is unavailable');
        }
        if (auction.sellerId === userId) throw new ApiError(409, 'seller_cannot_bid', 'Seller cannot bid on this auction');

        const previousBidderRef = auction.highestBidderId && auction.highestBidderId !== userId
          ? db.collection('users').doc(String(auction.highestBidderId))
          : null;
        const [bidderDoc, previousBidderDoc] = await Promise.all([
          tx.get(bidderRef),
          previousBidderRef ? tx.get(previousBidderRef) : Promise.resolve(null),
        ]);
        if (!bidderDoc.exists) throw new ApiError(409, 'session_required', 'Sync the Telegram session first');
        const bidderSource = bidderDoc.data() || {};
        const bidder = rollUserRecord(bidderSource, now);
        if (auction.highestBidderId === userId && Number(auction.highestBid) === amount) {
          if (hasVisibleUserChange(bidderSource, bidder, now)) {
            bumpUserRevision(bidder);
            tx.set(bidderRef, bidder, { merge: true });
          }
          return { bidder, repeated: true };
        }
        if (auction.status !== 'active' || Number(auction.endsAt) <= now) throw new ApiError(409, 'auction_closed', 'Auction is closed');
        const minimum = auctionMinimumBid(Number(auction.highestBid) || 0, Number(auction.openingBid) || 1);
        if (amount < minimum) throw new ApiError(409, 'bid_too_low', `Minimum bid is ${minimum} coins`);

        const priorOwnBid = auction.highestBidderId === userId ? Number(auction.highestBid) || 0 : 0;
        const debit = amount - priorOwnBid;
        if (bidder.coins < debit) throw new ApiError(409, 'insufficient_coins', 'Not enough coins for this bid');
        bidder.coins -= debit;
        bumpUserRevision(bidder);
        tx.set(bidderRef, bidder, { merge: true });

        if (previousBidderDoc?.exists) {
          const previous = rollUserRecord(previousBidderDoc.data() || {}, now);
          previous.coins += Math.max(0, Number(auction.highestBid) || 0);
          previous.unreadNotifications += 1;
          bumpUserRevision(previous);
          tx.set(previousBidderDoc.ref, previous, { merge: true });
          notificationWrite(tx, db, previousBidderDoc.id, `outbid-${auctionId}-${auction.bidCount + 1}`, {
            type: 'auction', title: 'You were outbid', message: 'Your escrowed coins were returned.'
          }, now);
        }

        const endsAt = Number(auction.endsAt) - now <= ECONOMY.auctionExtensionWindowMs
          ? Number(auction.endsAt) + ECONOMY.auctionExtensionMs
          : Number(auction.endsAt);
        const bidCount = Math.max(0, Number(auction.bidCount) || 0) + 1;
        tx.update(auctionRef, { highestBid: amount, highestBidderId: userId, bidCount, endsAt, updatedAt: now });
        tx.create(auctionRef.collection('bids').doc(`${bidCount}-${userId}`), { bidderId: userId, amount, createdAt: now });
        tx.update(db.collection('chainCompositions').doc(String(auction.compositionId)), { bidCount, updatedAt: now });
        return { bidder, repeated: false };
      });
      return res.status(200).json({ auctionId, amount, repeated: bidResult.repeated, user: userSnapshot(bidResult.bidder, now) });
    }

    if (action === 'cancelAuction') {
      const auctionId = asString(payload.auctionId, 'auction_id', 80);
      const auctionRef = db.collection('auctions').doc(auctionId);
      const canceled = await db.runTransaction(async (tx) => {
        const auction = await tx.get(auctionRef);
        if (!auction.exists || auction.data()?.sellerId !== userId) throw new ApiError(403, 'auction_seller_required', 'Only the seller can cancel this auction');
        const compositionRef = db.collection('chainCompositions').doc(String(auction.data()?.compositionId || ''));
        if (auction.data()?.status === 'canceled') {
          tx.update(compositionRef, { activeAuctionId: null, updatedAt: now });
          return { repeated: true };
        }
        if (auction.data()?.status !== 'active' || Number(auction.data()?.bidCount) > 0) throw new ApiError(409, 'auction_not_cancelable', 'Auction cannot be canceled after a bid');
        tx.update(auctionRef, { status: 'canceled', canceledAt: now });
        tx.update(compositionRef, { activeAuctionId: null, updatedAt: now });
        return { repeated: false };
      });
      return res.status(200).json({ auctionId, canceled: true, repeated: canceled.repeated });
    }

    if (action === 'settleAuction') {
      const auctionId = asString(payload.auctionId, 'auction_id', 80);
      const settlement = await settleAuctionById(db, auctionId, now, userId);
      return res.status(200).json({ auctionId, ...settlement });
    }

    throw new ApiError(400, 'invalid_action', 'Unknown market action');
  } catch (error) {
    return sendError(res, error);
  }
}

export { settleExpiredAuctions, sortNodes };
