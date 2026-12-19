import crypto from 'node:crypto';
import type { VercelRequest } from '@vercel/node';
import { sha256_sync, signVerify } from '@ton/crypto';
import {
  Address,
  Cell,
  TonClient,
  WalletContractV1R1,
  WalletContractV1R2,
  WalletContractV1R3,
  WalletContractV2R1,
  WalletContractV2R2,
  WalletContractV3R1,
  WalletContractV3R2,
  WalletContractV4,
  WalletContractV5R1,
  contractAddress,
  loadStateInit,
} from '@ton/ton';
import type { Slice, StateInit } from '@ton/ton';
import { db } from './database.js';
import { ApiError } from './http.js';

export type TonChain = '-3' | '-239';

export interface TonProofPayload {
  timestamp: number;
  domain: {
    lengthBytes: number;
    value: string;
  };
  payload: string;
  signature: string;
}

export interface TonProofInput {
  address: string;
  network: string;
  walletStateInit: string;
  proof: TonProofPayload;
}

export interface ProvedWallet {
  walletAddress: string;
  chain: TonChain;
  verifiedAt: number;
  expiresAt: number;
}

export interface VerifiedTonProof {
  walletAddress: string;
  chain: TonChain;
  proofTimestamp: number;
}

export interface VerifyTonProofOptions {
  expectedDomain: string;
  expectedChain: TonChain;
  expectedPayload?: string;
  nowSeconds?: number;
  maxAgeSeconds?: number;
  resolvePublicKey?: (address: Address) => Promise<Buffer | null>;
}

export const TON_PROOF_MAX_AGE_SECONDS = 15 * 60;
export const TON_PROOF_MAX_FUTURE_SKEW_SECONDS = 60;
export const TON_PROOF_CHALLENGE_TTL_MS = 10 * 60 * 1_000;
export const TON_PROOF_SESSION_TTL_MS = 24 * 60 * 60 * 1_000;
export const TON_PROOF_MAX_CHALLENGES = 4;
export const TON_PROOF_MAX_SESSIONS = 4;
export const TON_WALLET_SESSION_HEADER = 'x-edenica-wallet-session';

const SECRET_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const HASH_PATTERN = /^[0-9a-f]{64}$/;

const loadV1 = (slice: Slice) => {
  slice.loadUint(32);
  return slice.loadBuffer(32);
};
const loadV2 = (slice: Slice) => {
  slice.loadUint(32);
  return slice.loadBuffer(32);
};
const loadV3 = (slice: Slice) => {
  slice.loadUint(32);
  slice.loadUint(32);
  return slice.loadBuffer(32);
};
const loadV4 = (slice: Slice) => {
  slice.loadUint(32);
  slice.loadUint(32);
  return slice.loadBuffer(32);
};
const loadV5 = (slice: Slice) => {
  slice.loadBoolean();
  slice.loadUint(32);
  slice.loadUint(32);
  return slice.loadBuffer(32);
};

const emptyPublicKey = Buffer.alloc(32);
const knownWallets = [
  { code: WalletContractV1R1.create({ workchain: 0, publicKey: emptyPublicKey }).init.code, load: loadV1 },
  { code: WalletContractV1R2.create({ workchain: 0, publicKey: emptyPublicKey }).init.code, load: loadV1 },
  { code: WalletContractV1R3.create({ workchain: 0, publicKey: emptyPublicKey }).init.code, load: loadV1 },
  { code: WalletContractV2R1.create({ workchain: 0, publicKey: emptyPublicKey }).init.code, load: loadV2 },
  { code: WalletContractV2R2.create({ workchain: 0, publicKey: emptyPublicKey }).init.code, load: loadV2 },
  { code: WalletContractV3R1.create({ workchain: 0, publicKey: emptyPublicKey }).init.code, load: loadV3 },
  { code: WalletContractV3R2.create({ workchain: 0, publicKey: emptyPublicKey }).init.code, load: loadV3 },
  { code: WalletContractV4.create({ workchain: 0, publicKey: emptyPublicKey }).init.code, load: loadV4 },
  { code: WalletContractV5R1.create({ publicKey: emptyPublicKey }).init.code, load: loadV5 },
];

function invalidProof(code: string, message: string): never {
  throw new ApiError(401, code, message);
}

function parseBase64Signature(value: string) {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(value)) {
    invalidProof('invalid_ton_proof_signature', 'TON wallet proof signature is invalid');
  }
  const signature = Buffer.from(value, 'base64');
  const canonical = signature.toString('base64').replace(/=+$/, '');
  if (signature.length !== 64 || canonical !== value.replace(/=+$/, '')) {
    invalidProof('invalid_ton_proof_signature', 'TON wallet proof signature is invalid');
  }
  return signature;
}

function safeTimestamp(value: unknown) {
  return Number.isSafeInteger(value) && Number(value) > 0 ? Number(value) : null;
}

function secureHashEquals(left: string, right: string) {
  if (!HASH_PATTERN.test(left) || !HASH_PATTERN.test(right)) return false;
  const leftBytes = Buffer.from(left, 'hex');
  const rightBytes = Buffer.from(right, 'hex');
  if (typeof crypto.timingSafeEqual === 'function') return crypto.timingSafeEqual(leftBytes, rightBytes);
  // The browser crypto shim used by Vitest lacks timingSafeEqual. Both inputs
  // are fixed-size hashes, so retain a full-length comparison in that runtime.
  let mismatch = 0;
  for (let index = 0; index < leftBytes.length; index += 1) mismatch |= leftBytes[index] ^ rightBytes[index];
  return mismatch === 0;
}

function isStandardDappHostname(hostname: string) {
  const labels = hostname.toLowerCase().split('.');
  return labels.length >= 2
    && labels.every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))
    && /[a-z]/.test(labels.at(-1) || '');
}

function isStandardDappDomain(domain: string) {
  try {
    const url = new URL(`https://${domain}`);
    return url.host === domain && url.pathname === '/' && !url.search && !url.hash
      && !url.username && !url.password && isStandardDappHostname(url.hostname);
  } catch {
    return false;
  }
}

export function expectedTonChain(value = process.env.TON_NETWORK): TonChain {
  const network = String(value || '').trim().toLowerCase();
  if (network === 'testnet' || network === '-3') return '-3';
  if (network === 'mainnet' || network === '-239') return '-239';
  throw new ApiError(503, 'ton_network_unconfigured', 'TON_NETWORK must be configured as testnet or mainnet');
}

export function expectedTonProofDomain(value = process.env.APP_URL) {
  if (!value) throw new ApiError(503, 'ton_proof_unconfigured', 'APP_URL is required for TON wallet proof verification');
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || !url.host || url.username || url.password
      || !isStandardDappHostname(url.hostname)) {
      throw new Error('invalid URL');
    }
    return url.host;
  } catch {
    throw new ApiError(503, 'ton_proof_unconfigured', 'APP_URL is invalid for TON wallet proof verification');
  }
}

export function createTonProofSecret() {
  return crypto.randomBytes(32).toString('base64url');
}

export function hashTonProofSecret(value: string) {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function tonProofSecretMatches(hash: string, secret: string) {
  return secureHashEquals(hash, hashTonProofSecret(secret));
}

export function walletProofRef(userId: string) {
  const normalized = String(userId || '').trim();
  if (!/^\d{1,20}$/.test(normalized)) throw new ApiError(401, 'wallet_proof_required', 'A verified Telegram session is required');
  return db.collection('users').doc(normalized).collection('walletProof').doc('current');
}

export function tryExtractTonWalletPublicKey(stateInit: StateInit) {
  if (!stateInit.code || !stateInit.data) return null;
  for (const wallet of knownWallets) {
    try {
      if (wallet.code.equals(stateInit.code)) return wallet.load(stateInit.data.beginParse());
    } catch {
      // An unknown data layout must not be interpreted with another wallet parser.
    }
  }
  return null;
}

async function resolveTonWalletPublicKeyFromRpc(address: Address) {
  const endpoint = String(process.env.TON_RPC_URL || '').trim();
  if (!endpoint) return null;
  try {
    const client = new TonClient({ endpoint, apiKey: process.env.TON_RPC_API_KEY });
    const result = await client.runMethod(address, 'get_public_key');
    const value = result.stack.readBigNumber();
    if (value < 0n || value >= (1n << 256n)) return null;
    return Buffer.from(value.toString(16).padStart(64, '0'), 'hex');
  } catch {
    return null;
  }
}

export function tonProofDigest(address: Address, proof: Pick<TonProofPayload, 'timestamp' | 'domain' | 'payload'>) {
  const workchain = Buffer.alloc(4);
  workchain.writeInt32BE(address.workChain);
  const domain = Buffer.from(proof.domain.value, 'utf8');
  const domainLength = Buffer.alloc(4);
  domainLength.writeUInt32LE(domain.length);
  const timestamp = Buffer.alloc(8);
  timestamp.writeBigUInt64LE(BigInt(proof.timestamp));
  const message = Buffer.concat([
    Buffer.from('ton-proof-item-v2/', 'utf8'),
    workchain,
    address.hash,
    domainLength,
    domain,
    timestamp,
    Buffer.from(proof.payload, 'utf8'),
  ]);
  const inner = sha256_sync(message);
  return sha256_sync(Buffer.concat([
    Buffer.from([0xff, 0xff]),
    Buffer.from('ton-connect', 'utf8'),
    inner,
  ]));
}

export async function verifyTonProof(input: TonProofInput, options: VerifyTonProofOptions): Promise<VerifiedTonProof> {
  const nowSeconds = options.nowSeconds ?? Math.floor(Date.now() / 1_000);
  const maxAgeSeconds = options.maxAgeSeconds ?? TON_PROOF_MAX_AGE_SECONDS;
  const proof = input?.proof;
  if (!proof || typeof proof !== 'object'
    || typeof input.address !== 'string' || input.address.length > 128
    || typeof input.network !== 'string'
    || typeof input.walletStateInit !== 'string' || input.walletStateInit.length > 16_384
    || typeof proof.domain?.value !== 'string'
    || typeof proof.payload !== 'string'
    || typeof proof.signature !== 'string') {
    invalidProof('invalid_ton_proof', 'TON wallet proof is malformed');
  }
  if (input.network !== options.expectedChain) {
    invalidProof('ton_proof_network_mismatch', 'TON wallet proof was created for another network');
  }
  if (!isStandardDappDomain(options.expectedDomain) || proof.domain.value !== options.expectedDomain) {
    invalidProof('ton_proof_domain_mismatch', 'TON wallet proof was created for another application');
  }
  const domainBytes = Buffer.from(proof.domain.value, 'utf8');
  const payloadBytes = Buffer.from(proof.payload, 'utf8');
  if (!Number.isSafeInteger(proof.domain.lengthBytes)
    || proof.domain.lengthBytes !== domainBytes.length
    || payloadBytes.length === 0 || payloadBytes.length > 128
    || domainBytes.length + payloadBytes.length > 222) {
    invalidProof('invalid_ton_proof', 'TON wallet proof payload is invalid');
  }
  if (options.expectedPayload !== undefined && proof.payload !== options.expectedPayload) {
    invalidProof('ton_proof_challenge_mismatch', 'TON wallet proof challenge is invalid or expired');
  }
  const proofTimestamp = safeTimestamp(proof.timestamp);
  if (proofTimestamp === null || !Number.isSafeInteger(nowSeconds)
    || proofTimestamp > nowSeconds + TON_PROOF_MAX_FUTURE_SKEW_SECONDS
    || nowSeconds - proofTimestamp > maxAgeSeconds) {
    invalidProof('ton_proof_expired', 'TON wallet proof has expired');
  }

  let address: Address;
  let stateInit: StateInit;
  try {
    address = Address.parse(input.address);
    stateInit = loadStateInit(Cell.fromBase64(input.walletStateInit).beginParse());
  } catch {
    invalidProof('invalid_ton_wallet', 'TON wallet address or state init is invalid');
  }
  if (!contractAddress(address.workChain, stateInit).equals(address)) {
    invalidProof('ton_wallet_state_init_mismatch', 'TON wallet state init does not match its address');
  }
  const publicKey = tryExtractTonWalletPublicKey(stateInit)
    || await (options.resolvePublicKey || resolveTonWalletPublicKeyFromRpc)(address);
  if (!publicKey || publicKey.length !== 32) {
    invalidProof('ton_wallet_public_key_unavailable', 'TON wallet public key could not be verified');
  }
  const signature = parseBase64Signature(proof.signature);
  if (!signVerify(tonProofDigest(address, proof), signature, publicKey)) {
    invalidProof('invalid_ton_proof_signature', 'TON wallet proof signature is invalid');
  }
  return {
    walletAddress: address.toRawString(),
    chain: options.expectedChain,
    proofTimestamp,
  };
}

export function walletSessionToken(req: VercelRequest) {
  const value = req.headers[TON_WALLET_SESSION_HEADER];
  const token = String(Array.isArray(value) ? value[0] : value || '').trim();
  if (!token) throw new ApiError(401, 'wallet_proof_required', 'Reconnect the TON wallet to verify ownership');
  if (!SECRET_PATTERN.test(token)) throw new ApiError(401, 'invalid_wallet_session', 'TON wallet verification has expired');
  return token;
}

export function provedWalletFromRecord(
  source: Record<string, any> | null | undefined,
  token: string,
  userId: string,
  now = Date.now(),
  expectedChain = expectedTonChain(),
): ProvedWallet {
  if (String(source?.userId || '') !== String(userId)) {
    throw new ApiError(401, 'invalid_wallet_session', 'TON wallet verification has expired');
  }
  const tokenHash = hashTonProofSecret(token);
  const candidates = Array.isArray(source?.sessions)
    ? source.sessions
    : [{
        sessionHash: source?.sessionHash,
        walletAddress: source?.walletAddress,
        chain: source?.chain,
        verifiedAt: source?.verifiedAt,
        expiresAt: source?.expiresAt,
      }];
  const session = candidates.find((candidate: any) => (
    HASH_PATTERN.test(String(candidate?.sessionHash || ''))
    && secureHashEquals(String(candidate.sessionHash), tokenHash)
  ));
  if (!session) {
    throw new ApiError(401, 'invalid_wallet_session', 'TON wallet verification has expired');
  }
  const verifiedAt = safeTimestamp(session.verifiedAt);
  const expiresAt = safeTimestamp(session.expiresAt);
  if (verifiedAt === null || expiresAt === null
    || verifiedAt > now + 60_000
    || expiresAt <= now
    || expiresAt <= verifiedAt
    || expiresAt > verifiedAt + TON_PROOF_SESSION_TTL_MS) {
    throw new ApiError(401, 'invalid_wallet_session', 'TON wallet verification has expired');
  }
  if (session.chain !== expectedChain) {
    throw new ApiError(409, 'wallet_network_mismatch', 'Reconnect the TON wallet on the configured network');
  }
  let walletAddress: string;
  try {
    walletAddress = Address.parse(String(session.walletAddress || '')).toRawString();
  } catch {
    throw new ApiError(401, 'invalid_wallet_session', 'TON wallet verification has expired');
  }
  return { walletAddress, chain: expectedChain, verifiedAt, expiresAt };
}

export async function requireProvedWallet(req: VercelRequest, userId: string): Promise<ProvedWallet> {
  const token = walletSessionToken(req);
  const proofDoc = await walletProofRef(userId).get();
  if (!proofDoc.exists) throw new ApiError(401, 'wallet_proof_required', 'Reconnect the TON wallet to verify ownership');
  return provedWalletFromRecord(proofDoc.data(), token, userId);
}
