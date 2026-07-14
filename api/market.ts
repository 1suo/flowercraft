import crypto from 'node:crypto';
import { VercelRequest, VercelResponse } from '@vercel/node';
import { db } from './_utils/database.js';
import { ECONOMY, auctionMinimumBid } from './_utils/economy.js';
import { ApiError, asInteger, asString, bodyObject, requireTelegramUser, sendError } from './_utils/http.js';
import { bumpUserRevision, hasVisibleUserChange, notificationWrite, rollUserRecord, userSnapshot } from './_utils/users.js';
import { tonCatalog, tonGraphScope } from './_utils/tonCatalog.js';
import { lineageOwnership } from '../src/contracts/lineage.js';
import { canonicalTonAddress } from '../src/contracts/tonAddress.js';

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

function marketNodeForUser(node: any, userId: string) {
  const ownership = node.lineageNodeId ? lineageOwnership(node, userId) : null;
  return { ...node, canSellAccess: Boolean(ownership?.permissions.sellAccess) };
}

async function marketNodesForUser(nodes: any[], userId: string) {
  const nodeIds = [...new Set(nodes.map((node) => node.lineageNodeId).filter(Boolean).map(String))];
  const canonical = nodeIds.length
    ? await db.getAll(...nodeIds.map((nodeId) => db.collection('lineageNodes').doc(nodeId)))
    : [];
  const provenance = new Map(canonical.filter((doc) => doc.exists).map((doc) => [doc.id, doc.data() || {}]));
  return nodes.map((node) => {
    const lineage = provenance.get(String(node.lineageNodeId));
    return marketNodeForUser(lineage ? {
      ...node,
      creatorId: lineage.creatorId,
      mintedByUserId: lineage.mintedByUserId,
      ownerUserId: lineage.ownerUserId,
    } : node, userId);
  });
}

async function activeAuctions(nodeIds: unknown[]) {
  const scopedNodeIds = [...new Set(nodeIds.filter(Boolean).map(String))];
  if (!scopedNodeIds.length) return new Map();
  const snapshot = await db.collection('auctions').where('status', '==', 'active').where('nodeId', 'in', scopedNodeIds).get();
  return new Map(snapshot.docs.map((doc) => [doc.data().nodeId, { id: doc.id, ...doc.data() }]));
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    const telegram = requireTelegramUser(req);
    const userId = String(telegram.id);
    const now = Date.now();

    if (req.method === 'GET') {
      const graphValue = Array.isArray(req.query.graph) ? req.query.graph[0] : req.query.graph;
      if (graphValue !== undefined) {
        const tonDnaId = asInteger(graphValue, 0, Number.MAX_SAFE_INTEGER);
        const graph = await tonGraphScope(tonDnaId);
        const projectedNodes = await marketNodesForUser(graph.nodes, userId);
        const auctions = await activeAuctions(projectedNodes.map((node: any) => node.lineageNodeId));
        return res.status(200).json({
          ...graph,
          nodes: projectedNodes.map((node: any) => ({
            ...node,
            auction: node.lineageNodeId ? auctions.get(node.lineageNodeId) || null : null,
          })),
        });
      }
      const sort = String(Array.isArray(req.query.sort) ? req.query.sort[0] : req.query.sort || 'latest');
      const filter = String(Array.isArray(req.query.filter) ? req.query.filter[0] : req.query.filter || 'all');
      const requestedOwner = req.query.ownerAddress === undefined
        ? ''
        : asString(Array.isArray(req.query.ownerAddress) ? req.query.ownerAddress[0] : req.query.ownerAddress, 'owner_address', 128);
      const ownerAddress = requestedOwner ? canonicalTonAddress(requestedOwner) : '';
      if (requestedOwner && !ownerAddress) throw new ApiError(400, 'invalid_owner_address', 'TON owner address is invalid');
      const page = asInteger(Array.isArray(req.query.page) ? req.query.page[0] : req.query.page, 1, 1000, 1);
      const pageSize = 20;
      const chainNodes = await tonCatalog();
      const projectedNodes = await marketNodesForUser(chainNodes, userId);
      const auctions = await activeAuctions(projectedNodes.map((node: any) => node.lineageNodeId));
      let nodes = projectedNodes.map((node) => ({
        ...node,
        auction: node.lineageNodeId ? auctions.get(node.lineageNodeId) || null : null,
      }));
      if (filter === 'auction') nodes = nodes.filter((node) => node.auction);
      if (filter === 'sale') nodes = nodes.filter((node) => node.isForSale);
      if (ownerAddress) nodes = nodes.filter((node) => canonicalTonAddress(node.ownerAddress) === ownerAddress);
      nodes = sortNodes(nodes, sort);
      const start = (page - 1) * pageSize;
      return res.status(200).json({ items: nodes.slice(start, start + pageSize), page, pageSize, hasMore: start + pageSize < nodes.length });
    }
    if (req.method !== 'POST') throw new ApiError(405, 'method_not_allowed', 'Method not allowed');

    const body = bodyObject(req);
    const action = asString(body.action, 'action', 32);
    const payload = body.payload && typeof body.payload === 'object' ? body.payload : {};

    if (action === 'createAuction') {
      const nodeId = asString(payload.nodeId, 'node_id', 80);
      const openingBid = asInteger(payload.openingBid, 1, 10_000_000);
      const existing = await db.collection('auctions').where('nodeId', '==', nodeId).where('status', '==', 'active').limit(1).get();
      if (!existing.empty) {
        const active: any = existing.docs[0].data() || {};
        if (String(active.sellerId) === userId && Number(active.openingBid) === openingBid) {
          return res.status(200).json({ auctionId: existing.docs[0].id, endsAt: Number(active.endsAt), repeated: true });
        }
        throw new ApiError(409, 'auction_exists', 'An active auction already exists for this lineage');
      }
      const auctionId = crypto.randomUUID();
      const auctionRef = db.collection('auctions').doc(auctionId);
      const nodeRef = db.collection('lineageNodes').doc(nodeId);
      const gardenRef = db.collection('users').doc(userId).collection('garden').doc(nodeId);
      const created = await db.runTransaction(async (tx) => {
        const [node, gardenDoc] = await Promise.all([tx.get(nodeRef), tx.get(gardenRef)]);
        if (!node.exists) throw new ApiError(404, 'node_not_found', 'Lineage node not found');
        const activeAuctionId = node.data()?.activeAuctionId ? String(node.data()?.activeAuctionId) : '';
        if (activeAuctionId) {
          const activeAuction = await tx.get(db.collection('auctions').doc(activeAuctionId));
          const active: any = activeAuction.data() || {};
          if (activeAuction.exists && active.status === 'active') {
            if (String(active.sellerId) === userId && Number(active.openingBid) === openingBid) {
              return { auctionId: activeAuction.id, endsAt: Number(active.endsAt), repeated: true };
            }
            throw new ApiError(409, 'auction_exists', 'An active auction already exists for this lineage');
          }
        }
        const ownership = lineageOwnership(node.data(), userId, {
          gardenCopy: gardenDoc.exists,
          localGarden: gardenDoc.data()?.protection === 'local',
        });
        if (!ownership.permissions.sellAccess) {
          throw new ApiError(403, 'auction_seller_required', 'Only the creator or current owner can auction lineage access');
        }
        tx.create(auctionRef, {
          id: auctionId,
          nodeId,
          sellerId: userId,
          openingBid,
          highestBid: 0,
          highestBidderId: null,
          bidCount: 0,
          status: 'active',
          createdAt: now,
          endsAt: now + ECONOMY.auctionDurationMs,
        });
        tx.update(nodeRef, { activeAuctionId: auctionId, updatedAt: now });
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
        tx.update(db.collection('lineageNodes').doc(auction.nodeId), { bidCount, updatedAt: now });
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
        if (auction.data()?.status === 'canceled') {
          tx.update(db.collection('lineageNodes').doc(String(auction.data()?.nodeId)), { activeAuctionId: null, updatedAt: now });
          return { repeated: true };
        }
        if (auction.data()?.status !== 'active' || Number(auction.data()?.bidCount) > 0) throw new ApiError(409, 'auction_not_cancelable', 'Auction cannot be canceled after a bid');
        tx.update(auctionRef, { status: 'canceled', canceledAt: now });
        tx.update(db.collection('lineageNodes').doc(String(auction.data()?.nodeId)), { activeAuctionId: null, updatedAt: now });
        return { repeated: false };
      });
      return res.status(200).json({ auctionId, canceled: true, repeated: canceled.repeated });
    }

    if (action === 'settleAuction') {
      const auctionId = asString(payload.auctionId, 'auction_id', 80);
      const auctionRef = db.collection('auctions').doc(auctionId);
      const initial = await auctionRef.get();
      if (!initial.exists) throw new ApiError(404, 'auction_not_found', 'Auction not found');
      const initialAuction: any = initial.data() || {};
      const winnerRef = initialAuction.highestBidderId ? db.collection('users').doc(String(initialAuction.highestBidderId)) : null;
      const sellerRef = db.collection('users').doc(String(initialAuction.sellerId));
      const nodeRef = db.collection('lineageNodes').doc(String(initialAuction.nodeId));
      const entitlementRef = winnerRef?.collection('entitlements').doc(String(initialAuction.nodeId)) || null;

      const settlement = await db.runTransaction(async (tx) => {
        const [auctionDoc, sellerDoc, winnerDoc, nodeDoc] = await Promise.all([
          tx.get(auctionRef),
          tx.get(sellerRef),
          winnerRef ? tx.get(winnerRef) : Promise.resolve(null),
          tx.get(nodeRef),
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
          tx.update(nodeRef, { activeAuctionId: null, updatedAt: now });
          return {
            repeated: true,
            winnerId: auction.highestBidderId,
            user: callerUser ? userSnapshot(callerUser, now) : undefined,
          };
        }
        if (auction.status !== 'active' || Number(auction.endsAt) > now) throw new ApiError(409, 'auction_not_ended', 'Auction has not ended');
        if (!sellerDoc.exists) throw new ApiError(409, 'seller_missing', 'Auction seller is unavailable');

        if (!winnerDoc?.exists || !winnerRef || !entitlementRef) {
          tx.update(auctionRef, { status: 'settled', settledAt: now, settlement: 'no-bids' });
          tx.update(nodeRef, { activeAuctionId: null, updatedAt: now });
          return { winnerId: null };
        }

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
        tx.set(entitlementRef, { nodeId: auction.nodeId, source: 'coin-auction', auctionId, acquiredAt: now }, { merge: true });
        tx.update(nodeRef, { accessCount: Math.max(0, Number(nodeDoc.data()?.accessCount) || 0) + 1, activeAuctionId: null, updatedAt: now });
        tx.update(auctionRef, { status: 'settled', settledAt: now, protocolFeeCoins: fee, sellerProceedsCoins: highestBid - fee });
        notificationWrite(tx, db, sellerRef.id, `auction-sold-${auctionId}`, {
          type: 'auction', title: 'Lineage access sold', message: `Auction settled for ${highestBid} coins.`
        }, now);
        notificationWrite(tx, db, winnerRef.id, `auction-won-${auctionId}`, {
          type: 'auction', title: 'Auction won', message: 'Permanent lineage access is now available in the Lab.'
        }, now);
        return {
          winnerId: winnerRef.id,
          highestBid,
          fee,
          user: userId === sellerRef.id ? userSnapshot(seller, now) : userId === winnerRef.id ? userSnapshot(winner, now) : undefined,
        };
      });
      return res.status(200).json({ auctionId, ...settlement });
    }

    throw new ApiError(400, 'invalid_action', 'Unknown market action');
  } catch (error) {
    return sendError(res, error);
  }
}

export { sortNodes };
