import crypto from 'node:crypto';
import { ApiError } from './http.js';

export const MAX_CHAIN_CONTEXT_BYTES = 15_000;

export function canonicalize(value: any): any {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonicalize(value[key])]));
  }
  return value;
}

export function sha256Json(value: unknown) {
  return contextDataHash(serializeContextSource(value));
}

export function validateContextSource(value: unknown) {
  if (!Array.isArray(value) || !value.length || value.length > 64) {
    throw new ApiError(400, 'invalid_context', 'Chemical context must contain 1 to 64 molecules');
  }
  const canonical = canonicalize(value);
  const encoded = JSON.stringify(canonical);
  if (Buffer.byteLength(encoded) > MAX_CHAIN_CONTEXT_BYTES) {
    throw new ApiError(413, 'context_too_large', `Chemical context exceeds the ${MAX_CHAIN_CONTEXT_BYTES}-byte chain limit`);
  }
  return canonical;
}

export function serializeContextSource(value: unknown) {
  return JSON.stringify(validateContextSource(value));
}

export function contextDataHash(contextData: string) {
  return crypto.createHash('sha256').update(contextData, 'utf8').digest('hex');
}

export function parseCanonicalContextData(contextData: unknown, expectedHash?: string) {
  if (typeof contextData !== 'string' || !contextData) {
    throw new ApiError(409, 'invalid_chain_context', 'TON chemical context data is unavailable');
  }
  if (Buffer.byteLength(contextData, 'utf8') > MAX_CHAIN_CONTEXT_BYTES) {
    throw new ApiError(409, 'invalid_chain_context', 'TON chemical context exceeds the supported size');
  }
  let source: unknown;
  try {
    source = JSON.parse(contextData);
  } catch {
    throw new ApiError(409, 'invalid_chain_context', 'TON chemical context is not valid JSON');
  }
  const canonicalData = serializeContextSource(source);
  if (canonicalData !== contextData) {
    throw new ApiError(409, 'noncanonical_chain_context', 'TON chemical context is not canonically serialized');
  }
  const hash = contextDataHash(contextData);
  if (expectedHash && hash !== String(expectedHash).toLowerCase()) {
    throw new ApiError(409, 'chain_context_hash_mismatch', 'TON chemical context does not match its registered hash');
  }
  return { source: source as any[], contextData, hash };
}
