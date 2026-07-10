import { VercelRequest, VercelResponse } from '@vercel/node';
import { TelegramUser, verifyTelegramInitData } from './auth.js';

export class ApiError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function requireMethod(req: VercelRequest, method: string) {
  if (req.method !== method) throw new ApiError(405, 'method_not_allowed', 'Method not allowed');
}

export function requireTelegramUser(req: VercelRequest): TelegramUser {
  const initData = req.headers.authorization?.replace(/^Bearer\s+/i, '');
  if (!initData) throw new ApiError(401, 'missing_authorization', 'Missing Telegram authorization');
  const user = verifyTelegramInitData(initData);
  if (!user) throw new ApiError(401, 'invalid_authorization', 'Invalid Telegram authorization');
  return user;
}

export function bodyObject(req: VercelRequest) {
  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) return {} as Record<string, any>;
  return req.body as Record<string, any>;
}

export function sendError(res: VercelResponse, error: unknown) {
  if (error instanceof ApiError) {
    return res.status(error.status).json({ error: error.code, message: error.message });
  }
  console.error(error);
  return res.status(500).json({ error: 'internal_error', message: 'Internal server error' });
}

export function asInteger(value: unknown, min: number, max: number, fallback?: number) {
  const number = Number(value);
  if (!Number.isFinite(number)) {
    if (fallback !== undefined) return fallback;
    throw new ApiError(400, 'invalid_number', 'Expected a finite number');
  }
  return Math.max(min, Math.min(max, Math.floor(number)));
}

export function asString(value: unknown, name: string, maxLength = 128) {
  const normalized = String(value || '').trim();
  if (!normalized || normalized.length > maxLength) {
    throw new ApiError(400, `invalid_${name}`, `${name} is required and must be at most ${maxLength} characters`);
  }
  return normalized;
}
