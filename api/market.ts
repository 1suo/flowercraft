import crypto from 'node:crypto';
import { VercelRequest, VercelResponse } from '@vercel/node';
import { db } from './_utils/firebase.js';
import { ECONOMY, auctionMinimumBid } from './_utils/economy.js';
import { ApiError, asInteger, asString, bodyObject, requireTelegramUser, sendError } from './_utils/http.js';
import { notificationWrite, rollUserRecord } from './_utils/users.js';

function marketNode(doc: FirebaseFirestore.DocumentSnapshot) {
  const data = doc.data() || {};
  return {
    id: doc.id,
    genotypeHash: data.genotypeHash,
    generation: data.generation || 0,
    parentNodeIds: data.parentNodeIds || [],
    primaryParentNodeId: data.primaryParentNodeId || null,
    rootNodeId: data.rootNodeId,
    contextOverrideId: data.contextOverrideId || null,
    effectiveContextId: data.effectiveContextId,
    creatorId: data.creatorId,
    ownerUserId: data.ownerUserId,
    tonDnaId: data.tonDnaId,
    tonPriceNano: data.tonPriceNano || '0',
    isForSale: Boolean(data.isForSale),
    childCount: data.childCount || 0,
    purchaseCount: data.purchaseCount || 0,
    accessCount: data.accessCount || 0,
    bidCount: data.bidCount || 0,
    createdAt: data.createdAt || 0,
  };
}

function sortNodes(nodes: any[], sort: string) {
  const copy = [...nodes];
  if (sort === 'popular') return copy.sort((a, b) => (b.purchaseCount + b.accessCount) - (a.purchaseCount + a.accessCount));
  if (sort === 'price-asc') return copy.sort((a, b) => BigInt(a.tonPriceNano) < BigInt(b.tonPriceNano) ? -1 : 1);
  if (sort === 'price-desc') return copy.sort((a, b) => BigInt(a.tonPriceNano) > BigInt(b.tonPriceNano) ? -1 : 1);
  return copy.sort((a, b) => b.createdAt - a.createdAt);
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    const telegram = requireTelegramUser(req);
    const userId = String(telegram.id);
    const now = Date.now();

    if (req.method === 'GET') {
      const sort = String(Array.isArray(req.query.sort) ? req.query.sort[0] : req.query.sort || 'latest');
      const filter = String(Array.isArray(req.query.filter) ? req.query.filter[0] : req.query.filter || 'all');
      const page = asInteger(Array.isArray(req.query.page) ? req.query.page[0] : req.query.page, 1, 1000, 1);
      const pageSize = 20;
      const [nodeSnapshot, auctionSnapshot] = await Promise.all([
        db.collection('lineageNodes').orderBy('createdAt', 'desc').limit(100).get(),
        db.collection('auctions').where('status', '==', 'active').limit(100).get(),
      ]);
      const auctions = new Map(auctionSnapshot.docs.map((doc) => [doc.data().nodeId, { id: doc.id, ...doc.data() }]));
      let nodes = nodeSnapshot.docs.map(marketNode).filter((node) => node.tonDnaId !== null && node.tonDnaId !== undefined).map((node) => ({ ...node, auction: auctions.get(node.id) || null }));
      if (filter === 'auction') nodes = nodes.filter((node) => node.auction);
      if (filter === 'sale') nodes = nodes.filter((node) => node.isForSale);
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
      if (!existing.empty) throw new ApiError(409, 'auction_exists', 'An active auction already exists for this lineage');
      const auctionId = crypto.randomUUID();
      const auctionRef = db.collection('auctions').doc(auctionId);
      const nodeRef = db.collection('lineageNodes').doc(nodeId);
      await db.runTransaction(async (tx) => {
        const node = await tx.get(nodeRef);
        if (!node.exists) throw new ApiError(404, 'node_not_found', 'Lineage node not found');
        if (node.data()?.creatorId !== userId && node.data()?.ownerUserId !== userId) {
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
      });
      return res.status(200).json({ auctionId, endsAt: now + ECONOMY.auctionDurationMs });
    }

    if (action === 'bid') {
      const auctionId = asString(payload.auctionId, 'auction_id', 80);
      const amount = asInteger(payload.amount, 1, 10_000_000);
      const auctionRef = db.collection('auctions').doc(auctionId);
      const bidderRef = db.collection('users').doc(userId);
      await db.runTransaction(async (tx) => {
        const auctionDoc = await tx.get(auctionRef);
        if (!auctionDoc.exists) throw new ApiError(404, 'auction_not_found', 'Auction not found');
        const auction: any = auctionDoc.data() || {};
        if (auction.status !== 'active' || Number(auction.endsAt) <= now) throw new ApiError(409, 'auction_closed', 'Auction is closed');
        if (auction.sellerId === userId) throw new ApiError(409, 'seller_cannot_bid', 'Seller cannot bid on this auction');

        const previousBidderRef = auction.highestBidderId && auction.highestBidderId !== userId
          ? db.collection('users').doc(String(auction.highestBidderId))
          : null;
        const [bidderDoc, previousBidderDoc] = await Promise.all([
          tx.get(bidderRef),
          previousBidderRef ? tx.get(previousBidderRef) : Promise.resolve(null),
        ]);
        if (!bidderDoc.exists) throw new ApiError(409, 'session_required', 'Sync the Telegram session first');
        const minimum = auctionMinimumBid(Number(auction.highestBid) || 0, Number(auction.openingBid) || 1);
        if (amount < minimum) throw new ApiError(409, 'bid_too_low', `Minimum bid is ${minimum} coins`);

        const bidder = rollUserRecord(bidderDoc.data() || {}, now);
        const priorOwnBid = auction.highestBidderId === userId ? Number(auction.highestBid) || 0 : 0;
        const debit = amount - priorOwnBid;
        if (bidder.coins < debit) throw new ApiError(409, 'insufficient_coins', 'Not enough coins for this bid');
        bidder.coins -= debit;
        tx.set(bidderRef, bidder, { merge: true });

        if (previousBidderDoc?.exists) {
          const previous = rollUserRecord(previousBidderDoc.data() || {}, now);
          previous.coins += Math.max(0, Number(auction.highestBid) || 0);
          previous.unreadNotifications += 1;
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
      });
      return res.status(200).json({ auctionId, amount });
    }

    if (action === 'cancelAuction') {
      const auctionId = asString(payload.auctionId, 'auction_id', 80);
      const auctionRef = db.collection('auctions').doc(auctionId);
      await db.runTransaction(async (tx) => {
        const auction = await tx.get(auctionRef);
        if (!auction.exists || auction.data()?.sellerId !== userId) throw new ApiError(403, 'auction_seller_required', 'Only the seller can cancel this auction');
        if (auction.data()?.status !== 'active' || Number(auction.data()?.bidCount) > 0) throw new ApiError(409, 'auction_not_cancelable', 'Auction cannot be canceled after a bid');
        tx.update(auctionRef, { status: 'canceled', canceledAt: now });
      });
      return res.status(200).json({ auctionId, canceled: true });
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
        if (auction.status === 'settled') return { repeated: true, winnerId: auction.highestBidderId };
        if (auction.status !== 'active' || Number(auction.endsAt) > now) throw new ApiError(409, 'auction_not_ended', 'Auction has not ended');
        if (!sellerDoc.exists) throw new ApiError(409, 'seller_missing', 'Auction seller is unavailable');

        if (!winnerDoc?.exists || !winnerRef || !entitlementRef) {
          tx.update(auctionRef, { status: 'settled', settledAt: now, settlement: 'no-bids' });
          return { winnerId: null };
        }

        const highestBid = Math.max(0, Number(auction.highestBid) || 0);
        const fee = Math.floor(highestBid * ECONOMY.auctionFeeBps / 10_000);
        const seller = rollUserRecord(sellerDoc.data() || {}, now);
        const winner = rollUserRecord(winnerDoc.data() || {}, now);
        seller.coins += highestBid - fee;
        seller.unreadNotifications += 1;
        const pointTotal = winner.pointCoinRemainder + highestBid;
        winner.points += Math.floor(pointTotal / ECONOMY.pointsCoinsPerPoint);
        winner.pointCoinRemainder = pointTotal % ECONOMY.pointsCoinsPerPoint;
        winner.unreadNotifications += 1;

        tx.set(sellerRef, seller, { merge: true });
        tx.set(winnerRef, winner, { merge: true });
        tx.set(entitlementRef, { nodeId: auction.nodeId, source: 'coin-auction', auctionId, acquiredAt: now }, { merge: true });
        tx.update(nodeRef, { accessCount: Math.max(0, Number(nodeDoc.data()?.accessCount) || 0) + 1, updatedAt: now });
        tx.update(auctionRef, { status: 'settled', settledAt: now, protocolFeeCoins: fee, sellerProceedsCoins: highestBid - fee });
        notificationWrite(tx, db, sellerRef.id, `auction-sold-${auctionId}`, {
          type: 'auction', title: 'Lineage access sold', message: `Auction settled for ${highestBid} coins.`
        }, now);
        notificationWrite(tx, db, winnerRef.id, `auction-won-${auctionId}`, {
          type: 'auction', title: 'Auction won', message: 'Permanent lineage access is now available in the Lab.'
        }, now);
        return { winnerId: winnerRef.id, highestBid, fee };
      });
      return res.status(200).json({ auctionId, ...settlement });
    }

    throw new ApiError(400, 'invalid_action', 'Unknown market action');
  } catch (error) {
    return sendError(res, error);
  }
}

export { sortNodes };
