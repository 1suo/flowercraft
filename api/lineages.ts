import crypto from 'node:crypto';
import { VercelRequest, VercelResponse } from '@vercel/node';
import { Address } from '@ton/core';
import { DnaStore } from '../src/store/DnaStore_DnaStore.js';
import { db } from './_utils/database.js';
import { ApiError, asInteger, asString, bodyObject, requireTelegramUser, sendError } from './_utils/http.js';
import {
  contextDataHash,
  parseCanonicalContextData,
  parseCanonicalGenotypeData,
  serializeContextSource,
  validateContextSource,
} from './_utils/lineage.js';
import {
  CHAIN_LINK_SOURCE,
  CONTEXT_LINK_KIND,
  LINEAGE_OBJECT_ORIGIN,
  compositionChainLink,
  compositionId,
  createLineageObject,
  nodeIdToUint128,
} from '../src/contracts/lineage.js';
import {
  acquiredContextObject,
  acquiredLineageObject,
  chainCompositionRef,
  contextLink,
  contextObjectRef,
  lineageObjectRef,
  localContextObject,
  projectWorkspaceNode,
  withChainLink,
} from './_utils/lineageWorkspace.js';
import { MINT_TRANSACTION_TTL_SECONDS, normalizedMintPending } from './_utils/mintPending.js';
import { publicPreviewUrl, publishWorkspacePreview, withPreviewUrls } from './_utils/previews.js';
import { ensureTonProjection } from './_utils/tonCatalog.js';
import { requireProvedWallet } from './_utils/tonProof.js';
import { requireDnaStoreV5 } from './_utils/tonProtocol.js';
import { createServerTonClient } from './_utils/tonRpc.js';
import { bumpUserRevision, rollUserRecord, userSnapshot } from './_utils/users.js';
import { getStonePack } from '../src/contracts/stonePacks.js';
import { normalizeSanctuaryRecord } from '../src/contracts/sanctuaryState.js';
import { canonicalTonAddress } from '../src/contracts/tonAddress.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const telegram = requireTelegramUser(req);
    const userId = String(telegram.id);
    const userRef = db.collection('users').doc(userId);

    if (req.method === 'GET') {
      const [lineageObjSnap, contextObjSnap] = await Promise.all([
        userRef.collection('lineageObjects').limit(200).get(),
        userRef.collection('contextObjects').limit(200).get(),
      ]);

      const contextObjects = new Map<string, any>();
      for (const doc of contextObjSnap.docs) {
        contextObjects.set(doc.id, { contextId: doc.id, ...doc.data() });
      }

      const nodeIds = lineageObjSnap.docs.map((d) => d.id);
      const contextIds = [...contextObjects.keys()];

      const [nodeDocs, contextDocs] = await Promise.all([
        nodeIds.length ? db.getAll(...nodeIds.map((id) => db.collection('lineageNodes').doc(id))) : Promise.resolve([]),
        contextIds.length ? db.getAll(...contextIds.map((id) => db.collection('chemicalContexts').doc(id))) : Promise.resolve([]),
      ]);

      const nodesById = new Map(nodeDocs.filter((d) => d.exists).map((d) => [d.id, { id: d.id, ...d.data() }]));
      const contextsById = new Map(contextDocs.filter((d) => d.exists).map((d) => [d.id, { id: d.id, ...d.data() }]));

      const rawProjected = lineageObjSnap.docs
        .map((doc) => {
          const obj = { nodeId: doc.id, ...doc.data() };
          const canonicalNode = nodesById.get(doc.id);
          if (!canonicalNode) return null;
          // Filter out incompatible legacy non-hg01 genotypes cleanly
          if (!String((canonicalNode as any).genotypeHex || '').startsWith('hg01')) return null;
          const projected = projectWorkspaceNode(canonicalNode, userId, obj, contextObjects);
          const ctxRecord: any = contextsById.get(projected.effectiveContextId);
          return {
            ...projected,
            contextSource: ctxRecord?.source || null,
          };
        })
        .filter(Boolean) as any[];

      const lineages = await withPreviewUrls(rawProjected);
      return res.status(200).json({ lineages });
    }

    if (req.method !== 'POST') {
      throw new ApiError(405, 'method_not_allowed', 'Method not allowed');
    }

    const body = bodyObject(req);
    const action = asString(body.action, 'action', 40);
    const now = Date.now();

    // 1. Save Hangings Gardens Sanctuary Terrace Snapshot & update user Royal Amber balance
    if (action === 'saveSanctuary') {
      const normalized = normalizeSanctuaryRecord({
        ...(body.sanctuary || {}),
        updatedAt: now,
      });
      if (normalized.aqueductContext) {
        normalized.aqueductContext = validateContextSource(normalized.aqueductContext);
      }
      if (Array.isArray(normalized.shrines)) {
        normalized.shrines = normalized.shrines.map((entry: any) => ({
          tileIndex: entry.tileIndex,
          context: validateContextSource(entry.context),
        }));
      }

      const sanctuaryRef = userRef.collection('sanctuary').doc('state');
      const result = await db.runTransaction(async (tx) => {
        const [userDoc, sancDoc] = await Promise.all([tx.get(userRef), tx.get(sanctuaryRef)]);
        if (!userDoc.exists) throw new ApiError(409, 'session_required', 'Sync session first');
        const prevRev = Number(sancDoc.data()?.revision) || 0;
        normalized.revision = prevRev + 1;
        tx.set(sanctuaryRef, normalized);

        const user = rollUserRecord(userDoc.data() || {}, now);
        const reportedAmber = Math.floor(normalized.amberYield);
        if (reportedAmber > user.amber) {
          // Bounded season progression yield ceiling
          const maxStepGain = Math.max(25, (normalized.season + 1) * 8);
          user.amber = Math.min(reportedAmber, user.amber + maxStepGain);
          bumpUserRevision(user, now);
          tx.set(userRef, user);
        }
        return { user, sanctuary: normalized };
      });

      return res.status(200).json({
        user: userSnapshot(result.user, now),
        sanctuary: result.sanctuary,
      });
    }

    // 1b. Create a Telegram Stars (XTR) invoice link for a Stone pack
    if (action === 'createStoneInvoice') {
      const packId = asString(body.packId, 'pack_id', 40);
      const pack = getStonePack(packId);
      if (!pack) throw new ApiError(400, 'invalid_pack', 'Unknown Stone pack');
      const botToken = String(process.env.BOT_TOKEN || '').trim();
      if (!botToken) throw new ApiError(503, 'payments_unconfigured', 'Telegram Stars payments are not configured');

      const payload = JSON.stringify({
        userId: String(userId),
        packId: pack.id,
        nonce: `${now}-${Math.random().toString(36).slice(2, 8)}`,
      });
      const tgRes = await fetch(`https://api.telegram.org/bot${botToken}/createInvoiceLink`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: pack.label,
          description: `Adds +${pack.stone} Stone to your Edenica sanctuary.`,
          payload,
          provider_token: '',
          currency: 'XTR',
          prices: [{ label: `${pack.stone} Stone`, amount: pack.stars }],
        }),
      });
      const tgJson: any = await tgRes.json().catch(() => ({}));
      if (!tgRes.ok || !tgJson?.ok || !tgJson?.result) {
        throw new ApiError(502, 'invoice_failed', tgJson?.description || 'Failed to create Stars invoice');
      }
      return res.status(200).json({ url: String(tgJson.result), pack });
    }

    // 2. Save immutable Royal Lineage node & Aqueduct Context into workspace
    if (action === 'saveLineage') {
      const nodeId = asString(body.nodeId, 'node_id', 64).toLowerCase();
      // Ensure nodeId is a valid UUID v4 compatible with TON DNA Store v5 uint128
      nodeIdToUint128(nodeId);
      const name = String(body.name || 'Edenica Flora').trim().slice(0, 64);
      const genotypeHex = parseCanonicalGenotypeData(body.genotypeHex);
      const contextSource = validateContextSource(body.context);
      const contextData = serializeContextSource(contextSource);
      const contextId = contextDataHash(contextData);
      const generation = asInteger(body.generation, 0, 10_000, 0);
      const parentNodeIds = Array.isArray(body.parentNodeIds)
        ? body.parentNodeIds.map((id: any) => String(id).trim().toLowerCase()).filter(Boolean).slice(0, 2)
        : [];
      const primaryParentNodeId = parentNodeIds[0] || null;

      const contextRef = db.collection('chemicalContexts').doc(contextId);
      const nodeRef = db.collection('lineageNodes').doc(nodeId);
      const userCtxRef = contextObjectRef(db, userId, contextId);
      const userNodeRef = lineageObjectRef(db, userId, nodeId);

      await db.runTransaction(async (tx) => {
        const [existingCtx, existingNode, existingUserNode] = await Promise.all([
          tx.get(contextRef),
          tx.get(nodeRef),
          tx.get(userNodeRef),
        ]);

        if (!existingCtx.exists) {
          tx.set(contextRef, {
            id: contextId,
            hash: contextId,
            name: contextSource.title,
            source: contextSource,
            contextData,
            createdAt: now,
            updatedAt: now,
          });
        }
        tx.set(userCtxRef, localContextObject(contextId, userId, now));

        if (existingNode.exists) {
          const prevHex = String(existingNode.data()?.genotypeHex || '');
          if (prevHex && prevHex !== genotypeHex) {
            throw new ApiError(409, 'genotype_immutable', 'Existing lineage node genotype is immutable');
          }
        } else {
          tx.set(nodeRef, {
            id: nodeId,
            name,
            genotypeHex,
            genotypeHash: crypto.createHash('sha256').update(genotypeHex).digest('hex'),
            generation,
            parentNodeIds,
            primaryParentNodeId,
            creatorUserId: userId,
            createdAt: now,
            updatedAt: now,
          });
        }

        const prevObj = existingUserNode.exists ? existingUserNode.data() : null;
        const nextObj = createLineageObject({
          ...(prevObj || {}),
          nodeId,
          ownerUserId: userId,
          origin: prevObj?.origin || LINEAGE_OBJECT_ORIGIN.LOCAL_ORIGINAL,
          selectedContextId: contextId,
          contextLinks: [
            ...(prevObj?.contextLinks || []),
            contextLink(contextId, CONTEXT_LINK_KIND.EXPLICIT, null, now),
          ],
          createdAt: prevObj?.createdAt || now,
          updatedAt: now,
        });
        tx.set(userNodeRef, nextObj);
      });

      return res.status(200).json({
        saved: true,
        nodeId,
        contextId,
      });
    }

    // 3. Delete a local workspace lineage object
    if (action === 'deleteLineage') {
      const nodeId = asString(body.nodeId, 'node_id', 64).toLowerCase();
      const userNodeRef = lineageObjectRef(db, userId, nodeId);
      await db.runTransaction(async (tx) => {
        const doc = await tx.get(userNodeRef);
        if (!doc.exists) return;
        if (doc.data()?.mintPending) {
          throw new ApiError(409, 'mint_pending', 'Cannot delete a lineage while a TON mint confirmation is pending');
        }
        tx.delete(userNodeRef);
      });
      return res.status(200).json({ deleted: true, nodeId });
    }

    // 4. Prepare TON DNA Store v5 Mint (publishes 256x256 WebP preview & locks pending marker)
    if (action === 'prepareMint') {
      const proved = await requireProvedWallet(req, userId);
      const nodeId = asString(body.nodeId, 'node_id', 64).toLowerCase();
      const uint128Id = nodeIdToUint128(nodeId);

      const userNodeRef = lineageObjectRef(db, userId, nodeId);
      const nodeRef = db.collection('lineageNodes').doc(nodeId);
      const [userNodeDoc, nodeDoc] = await Promise.all([userNodeRef.get(), nodeRef.get()]);
      if (!userNodeDoc.exists || !nodeDoc.exists) {
        throw new ApiError(404, 'node_not_found', 'Save the lineage before minting to TON');
      }

      const lineageObj: any = userNodeDoc.data() || {};
      const contextId = String(lineageObj.selectedContextId || '').toLowerCase();
      if (!contextId) throw new ApiError(400, 'missing_context', 'No chemical context is linked to this lineage');
      if (compositionChainLink(lineageObj, contextId)) {
        throw new ApiError(409, 'already_minted', 'This exact genotype & aqueduct composition is already minted on TON');
      }

      const ctxDoc = await db.collection('chemicalContexts').doc(contextId).get();
      if (!ctxDoc.exists) throw new ApiError(404, 'context_not_found', 'Aqueduct chemical context not found');
      const contextData = serializeContextSource(ctxDoc.data()?.source);
      if (contextDataHash(contextData) !== contextId) {
        throw new ApiError(409, 'context_hash_mismatch', 'Stored chemical context hash mismatch');
      }

      const genotypeHex = parseCanonicalGenotypeData(nodeDoc.data()?.genotypeHex);
      const publishedPreview = await publishWorkspacePreview(userId, nodeId, contextId);
      const validUntil = Math.floor(now / 1000) + MINT_TRANSACTION_TTL_SECONDS;
      const markerId = crypto.randomUUID();

      const pending = normalizedMintPending({
        id: markerId,
        nodeId,
        contextId,
        compositionId: compositionId(nodeId, contextId),
        parentDnaIds: [],
        primaryParentDnaId: null,
        contextOverrideId: contextId,
        thumbnailDigest: publishedPreview.contentHash,
        walletAddress: proved.walletAddress,
        validUntil,
        createdAt: now,
      });

      await userNodeRef.update({ mintPending: pending, updatedAt: now });

      return res.status(200).json({
        markerId,
        nodeId,
        uint128NodeId: uint128Id.toString(),
        genotypeHex,
        contextId,
        contextData,
        thumbnailDigest: publishedPreview.contentHash,
        publicPreviewUrl: publicPreviewUrl(publishedPreview),
        walletAddress: proved.walletAddress,
        validUntil,
      });
    }

    // 5. Attach confirmed TON DNA Store v5 transaction to workspace lineage
    if (action === 'attachTon') {
      const proved = await requireProvedWallet(req, userId);
      const nodeId = asString(body.nodeId, 'node_id', 64).toLowerCase();
      const contextId = asString(body.contextId, 'context_id', 64).toLowerCase();

      const contractAddress = String(process.env.DNA_CONTRACT_ADDRESS || '').trim();
      const rpcEndpoint = String(process.env.TON_RPC_URL || '').trim();
      if (!contractAddress || !rpcEndpoint) throw new ApiError(503, 'ton_unconfigured', 'TON DNA contract is not configured');

      const client = createServerTonClient(rpcEndpoint);
      const contract = client.open(DnaStore.fromAddress(Address.parse(contractAddress)));
      await requireDnaStoreV5(contract);

      const uint128Node = nodeIdToUint128(nodeId);
      const contextHashBig = BigInt(`0x${contextId}`);
      const onChainDnaId = await contract.getGetDnaIdByComposition(uint128Node, contextHashBig);
      if (onChainDnaId === null) {
        throw new ApiError(409, 'ton_composition_not_found', 'TON DNA composition is not confirmed on-chain yet');
      }

      const tonDnaId = Number(onChainDnaId);
      const entry = await contract.getGetDna(onChainDnaId);
      if (!entry) throw new ApiError(409, 'ton_dna_missing', 'TON DNA entry could not be read');
      if (canonicalTonAddress(entry.owner.toString()) !== proved.walletAddress) {
        throw new ApiError(403, 'ton_owner_mismatch', 'Minted TON DNA owner does not match authenticated wallet');
      }

      await ensureTonProjection(tonDnaId).catch(() => {});

      const userNodeRef = lineageObjectRef(db, userId, nodeId);
      const compRef = chainCompositionRef(db, nodeId, contextId);

      const updatedUser = await db.runTransaction(async (tx) => {
        const [uDoc, lDoc] = await Promise.all([tx.get(userRef), tx.get(userNodeRef)]);
        if (!uDoc.exists || !lDoc.exists) throw new ApiError(404, 'workspace_missing', 'Workspace record missing');

        const linked = withChainLink(lDoc.data(), {
          nodeId,
          contextId,
          tonDnaId,
          source: CHAIN_LINK_SOURCE.MINT,
          mintedByUserId: userId,
          linkedAt: now,
        });
        delete (linked as any).mintPending;
        tx.set(userNodeRef, linked);
        tx.set(compRef, {
          id: compositionId(nodeId, contextId),
          genotypeNodeId: nodeId,
          contextId,
          tonDnaId,
          minterUserId: userId,
          updatedAt: now,
        });

        const user = rollUserRecord(uDoc.data() || {}, now);
        user.mintedLineages += 1;
        bumpUserRevision(user, now);
        tx.set(userRef, user);
        return user;
      });

      return res.status(200).json({
        attached: true,
        tonDnaId,
        nodeId,
        contextId,
        user: userSnapshot(updatedUser, now),
      });
    }

    // 6. Acquire an on-chain TON DNA specimen into the user's Hanging Gardens archive
    if (action === 'acquireTonDna') {
      const proved = await requireProvedWallet(req, userId);
      const tonDnaId = asInteger(body.tonDnaId, 0, 1_000_000_000);
      const projected = await ensureTonProjection(tonDnaId);
      if (!projected) {
        throw new ApiError(404, 'ton_dna_not_found', 'TON DNA record could not be projected');
      }
      if (canonicalTonAddress(String(projected.ownerAddress || '')) !== proved.walletAddress) {
        throw new ApiError(403, 'ton_owner_required', 'Your connected wallet must own this TON DNA to claim it');
      }

      const nodeId = String(projected.lineageNodeId);
      const contextId = String(projected.effectiveContextId);
      const ctxDoc = await db.collection('chemicalContexts').doc(contextId).get();
      if (ctxDoc.exists) {
        parseCanonicalContextData(ctxDoc.data()?.contextData, contextId);
      }

      await db.runTransaction(async (tx) => {
        tx.set(contextObjectRef(db, userId, contextId), acquiredContextObject(contextId, userId, now));
        tx.set(lineageObjectRef(db, userId, nodeId), acquiredLineageObject(nodeId, contextId, userId, tonDnaId, now));
      });

      return res.status(200).json({
        acquired: true,
        tonDnaId,
        nodeId,
        contextId,
      });
    }

    throw new ApiError(400, 'unsupported_action', `Unsupported lineage action: ${action}`);
  } catch (error) {
    return sendError(res, error);
  }
}
