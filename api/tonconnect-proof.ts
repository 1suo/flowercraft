import type { VercelRequest, VercelResponse } from '@vercel/node';
import { Address } from '@ton/ton';
import { db } from './_utils/database.js';
import { ApiError, bodyObject, requireMethod, requireTelegramUser, sendError } from './_utils/http.js';
import {
  TON_PROOF_CHALLENGE_TTL_MS,
  TON_PROOF_MAX_CHALLENGES,
  TON_PROOF_MAX_SESSIONS,
  TON_PROOF_SESSION_TTL_MS,
  createTonProofSecret,
  expectedTonChain,
  expectedTonProofDomain,
  hashTonProofSecret,
  provedWalletFromRecord,
  requireProvedWallet,
  tonProofSecretMatches,
  verifyTonProof,
  walletProofRef,
  walletSessionToken,
} from './_utils/tonProof.js';
import type { TonChain, TonProofInput } from './_utils/tonProof.js';
import { bumpUserRevision, hasVisibleUserChange, rollUserRecord, userSnapshot } from './_utils/users.js';

interface StoredChallenge {
  hash: string;
  expiresAt: number;
}

interface StoredSession {
  sessionHash: string;
  walletAddress: string;
  chain: TonChain;
  verifiedAt: number;
  expiresAt: number;
}

const HASH_PATTERN = /^[0-9a-f]{64}$/;

function malformedProof(): never {
  throw new ApiError(400, 'invalid_ton_proof', 'TON wallet proof is malformed');
}

function requiredProofString(value: unknown, maxLength: number) {
  if (typeof value !== 'string' || !value || value.length > maxLength) malformedProof();
  return value;
}

function proofInput(body: Record<string, any>): TonProofInput {
  const proof = body.proof;
  if (!proof || typeof proof !== 'object' || Array.isArray(proof)
    || !proof.domain || typeof proof.domain !== 'object' || Array.isArray(proof.domain)
    || !Number.isSafeInteger(proof.timestamp)
    || !Number.isSafeInteger(proof.domain.lengthBytes)) {
    malformedProof();
  }
  return {
    address: requiredProofString(body.address, 128),
    network: requiredProofString(body.network, 16),
    walletStateInit: requiredProofString(body.walletStateInit, 16_384),
    proof: {
      timestamp: proof.timestamp,
      domain: {
        lengthBytes: proof.domain.lengthBytes,
        value: requiredProofString(proof.domain.value, 255),
      },
      payload: requiredProofString(proof.payload, 128),
      signature: requiredProofString(proof.signature, 128),
    },
  };
}

function activeChallenges(source: Record<string, any> | undefined, now: number) {
  if (!Array.isArray(source?.challenges)) return [] as StoredChallenge[];
  const seen = new Set<string>();
  const challenges: StoredChallenge[] = [];
  for (const candidate of source.challenges) {
    const hash = typeof candidate?.hash === 'string' ? candidate.hash : '';
    const expiresAt = candidate?.expiresAt;
    if (!HASH_PATTERN.test(hash) || !Number.isSafeInteger(expiresAt) || expiresAt <= now || seen.has(hash)) continue;
    seen.add(hash);
    challenges.push({ hash, expiresAt });
  }
  return challenges.slice(-TON_PROOF_MAX_CHALLENGES);
}

function storedSessions(source: Record<string, any> | undefined, userId: string, now: number) {
  if (String(source?.userId || '') !== userId) return [] as StoredSession[];
  const candidates = Array.isArray(source?.sessions) ? source.sessions : [source];
  const seen = new Set<string>();
  const sessions: StoredSession[] = [];
  for (const candidate of candidates) {
    const sessionHash = String(candidate?.sessionHash || '');
    const verifiedAt = candidate?.verifiedAt;
    const expiresAt = candidate?.expiresAt;
    if (!HASH_PATTERN.test(sessionHash) || seen.has(sessionHash)
      || !Number.isSafeInteger(verifiedAt) || !Number.isSafeInteger(expiresAt)
      || verifiedAt > now + 60_000 || expiresAt <= now || expiresAt <= verifiedAt
      || expiresAt > verifiedAt + TON_PROOF_SESSION_TTL_MS
      || (candidate?.chain !== '-3' && candidate?.chain !== '-239')) continue;
    try {
      sessions.push({
        sessionHash,
        walletAddress: Address.parse(String(candidate.walletAddress || '')).toRawString(),
        chain: candidate.chain,
        verifiedAt,
        expiresAt,
      });
      seen.add(sessionHash);
    } catch {
      // Ignore malformed or legacy session records.
    }
  }
  return sessions.slice(-TON_PROOF_MAX_SESSIONS);
}

function proofRecord(
  source: Record<string, any> | undefined,
  userId: string,
  challenges: StoredChallenge[],
  now: number,
  replacement?: StoredSession[],
) {
  const sessions = replacement === undefined ? storedSessions(source, userId, now) : replacement.slice(-TON_PROOF_MAX_SESSIONS);
  const latest = sessions.at(-1) || null;
  return {
    userId,
    challenges: challenges.slice(-TON_PROOF_MAX_CHALLENGES),
    sessions,
    sessionHash: latest?.sessionHash || null,
    walletAddress: latest?.walletAddress || null,
    chain: latest?.chain || null,
    verifiedAt: latest?.verifiedAt || null,
    expiresAt: latest?.expiresAt || null,
    updatedAt: now,
  };
}

function actionName(body: Record<string, any>) {
  const action = typeof body.action === 'string' ? body.action.trim() : '';
  if (!action || action.length > 32) throw new ApiError(400, 'invalid_action', 'Wallet proof action is required');
  return action;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store');
  try {
    requireMethod(req, 'POST');
    const telegram = requireTelegramUser(req);
    const userId = String(telegram.id);
    const userRef = db.collection('users').doc(userId);
    const proofRef = walletProofRef(userId);
    const body = bodyObject(req);
    const action = actionName(body);
    const now = Date.now();

    if (action === 'challenge') {
      const payload = createTonProofSecret();
      const challenge: StoredChallenge = {
        hash: hashTonProofSecret(payload),
        expiresAt: now + TON_PROOF_CHALLENGE_TTL_MS,
      };
      await db.runTransaction(async (tx) => {
        const userDoc = await tx.get(userRef);
        if (!userDoc.exists) throw new ApiError(409, 'session_required', 'Sync the Telegram session before connecting a wallet');
        const proofDoc = await tx.get(proofRef);
        const source = proofDoc.data();
        const challenges = activeChallenges(source, now).filter((entry) => entry.hash !== challenge.hash);
        challenges.push(challenge);
        tx.set(proofRef, proofRecord(source, userId, challenges, now));
      });
      return res.status(200).json({ payload, expiresAt: challenge.expiresAt });
    }

    if (action === 'verify') {
      const input = proofInput(body);
      const initialProof = await proofRef.get();
      const initialChallenge = activeChallenges(initialProof.data(), now)
        .some((challenge) => tonProofSecretMatches(challenge.hash, input.proof.payload));
      if (!initialProof.exists || !initialChallenge) {
        throw new ApiError(401, 'ton_proof_challenge_mismatch', 'TON wallet proof challenge is invalid or expired');
      }
      const chain = expectedTonChain();
      const verified = await verifyTonProof(input, {
        expectedDomain: expectedTonProofDomain(),
        expectedChain: chain,
        expectedPayload: input.proof.payload,
        nowSeconds: Math.floor(now / 1_000),
      });
      const sessionToken = createTonProofSecret();
      const session: StoredSession = {
        sessionHash: hashTonProofSecret(sessionToken),
        walletAddress: verified.walletAddress,
        chain: verified.chain,
        verifiedAt: now,
        expiresAt: now + TON_PROOF_SESSION_TTL_MS,
      };
      const storedUser = await db.runTransaction(async (tx) => {
        const userDoc = await tx.get(userRef);
        if (!userDoc.exists) throw new ApiError(409, 'session_required', 'Sync the Telegram session before connecting a wallet');
        const proofDoc = await tx.get(proofRef);
        const source = proofDoc.data();
        const challenges = activeChallenges(source, now);
        const challengeIndex = challenges.findIndex((challenge) => tonProofSecretMatches(challenge.hash, input.proof.payload));
        if (challengeIndex < 0) {
          throw new ApiError(401, 'ton_proof_challenge_mismatch', 'TON wallet proof challenge was already used or has expired');
        }
        challenges.splice(challengeIndex, 1);
        const userSource = userDoc.data() || {};
        const user = rollUserRecord(userSource, now);
        user.walletAddress = verified.walletAddress;
        if (hasVisibleUserChange(userSource, user, now)) bumpUserRevision(user);
        tx.set(userRef, user);
        const sessions = storedSessions(source, userId, now)
          .filter((candidate) => candidate.sessionHash !== session.sessionHash);
        sessions.push(session);
        tx.set(proofRef, proofRecord(source, userId, challenges, now, sessions));
        return user;
      });
      return res.status(200).json({
        sessionToken,
        walletAddress: session.walletAddress,
        chain: session.chain,
        verifiedAt: session.verifiedAt,
        expiresAt: session.expiresAt,
        user: userSnapshot(storedUser, now),
      });
    }

    if (action === 'session') {
      const wallet = await requireProvedWallet(req, userId);
      return res.status(200).json(wallet);
    }

    if (action === 'revoke') {
      const token = walletSessionToken(req);
      const chain = expectedTonChain();
      const result = await db.runTransaction(async (tx) => {
        const userDoc = await tx.get(userRef);
        if (!userDoc.exists) throw new ApiError(409, 'session_required', 'Sync the Telegram session before connecting a wallet');
        const proofDoc = await tx.get(proofRef);
        if (!proofDoc.exists) throw new ApiError(401, 'wallet_proof_required', 'Reconnect the TON wallet to verify ownership');
        const source = proofDoc.data();
        const wallet = provedWalletFromRecord(source, token, userId, now, chain);
        const userSource = userDoc.data() || {};
        const user = rollUserRecord(userSource, now);
        const sessions = storedSessions(source, userId, now)
          .filter((session) => !tonProofSecretMatches(session.sessionHash, token));
        user.walletAddress = sessions.at(-1)?.walletAddress || null;
        if (hasVisibleUserChange(userSource, user, now)) bumpUserRevision(user);
        tx.set(userRef, user);
        tx.set(proofRef, proofRecord(source, userId, activeChallenges(source, now), now, sessions));
        return user;
      });
      return res.status(200).json({ revoked: true, user: userSnapshot(result, now) });
    }

    throw new ApiError(400, 'invalid_action', 'Unsupported wallet proof action');
  } catch (error) {
    return sendError(res, error);
  }
}
