import crypto from 'node:crypto';
import { ApiError } from './http.js';

export function canonicalize(value: any): any {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonicalize(value[key])]));
  }
  return value;
}

export function sha256Json(value: unknown) {
  return crypto.createHash('sha256').update(JSON.stringify(canonicalize(value))).digest('hex');
}

export function validateContextSource(value: unknown) {
  if (!Array.isArray(value) || !value.length || value.length > 64) {
    throw new ApiError(400, 'invalid_context', 'Chemical context must contain 1 to 64 molecules');
  }
  const encoded = JSON.stringify(value);
  if (Buffer.byteLength(encoded) > 500_000) throw new ApiError(413, 'context_too_large', 'Chemical context is too large');
  return canonicalize(value);
}
