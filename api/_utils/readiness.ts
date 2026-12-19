import { Address } from '@ton/core';
import { dnaStoreProtocolTelemetry } from '../../src/contracts/tonProtocol.js';
import { pingDatabase } from './database.js';
import { ApiError } from './http.js';
import { probeConfiguredDnaStore } from './tonProtocol.js';

export const READINESS_VERSION = 1;

type ReadinessCheck = {
  ready: boolean;
  code?: string;
  protocolVersion?: number | null;
  rpcAuthenticated?: boolean;
};

type ReadinessDependencies = {
  env?: NodeJS.ProcessEnv;
  databaseProbe?: () => Promise<void>;
  tonProbe?: () => Promise<{ network: string; protocol: any }>;
  now?: () => number;
};

function hasValues(env: NodeJS.ProcessEnv, names: string[]) {
  return names.every((name) => String(env[name] || '').trim().length > 0);
}

function appConfiguration(env: NodeJS.ProcessEnv): ReadinessCheck {
  try {
    const url = new URL(String(env.APP_URL || ''));
    return url.protocol === 'https:' && url.pathname === '/'
      ? { ready: true }
      : { ready: false, code: 'app_url_invalid' };
  } catch {
    return { ready: false, code: 'app_url_invalid' };
  }
}

function tonConfiguration(env: NodeJS.ProcessEnv): ReadinessCheck {
  if (!hasValues(env, [
    'DNA_CONTRACT_ADDRESS',
    'TON_RPC_URL',
    'TON_NETWORK',
    'VITE_DNA_CONTRACT_ADDRESS',
    'VITE_TON_RPC_URL',
    'VITE_TON_NETWORK',
  ])) {
    return { ready: false, code: 'ton_unconfigured' };
  }
  try {
    const rpc = new URL(String(env.TON_RPC_URL));
    const clientRpc = new URL(String(env.VITE_TON_RPC_URL));
    const serverAddress = Address.parse(String(env.DNA_CONTRACT_ADDRESS));
    const clientAddress = Address.parse(String(env.VITE_DNA_CONTRACT_ADDRESS));
    const network = String(env.TON_NETWORK);
    const clientNetwork = String(env.VITE_TON_NETWORK);
    if (rpc.protocol !== 'https:'
      || clientRpc.protocol !== 'https:'
      || !['mainnet', 'testnet'].includes(network)
      || network !== clientNetwork
      || !serverAddress.equals(clientAddress)) {
      return { ready: false, code: 'ton_configuration_mismatch' };
    }
    return {
      ready: true,
      rpcAuthenticated: String(env.TON_RPC_API_KEY || '').trim().length > 0,
    };
  } catch {
    return { ready: false, code: 'ton_configuration_invalid' };
  }
}

function failureCode(error: unknown, fallback: string) {
  return error instanceof ApiError ? error.code : fallback;
}

export async function collectRuntimeReadiness(dependencies: ReadinessDependencies = {}) {
  const env = dependencies.env || process.env;
  const databaseProbe = dependencies.databaseProbe || pingDatabase;
  const tonProbe = dependencies.tonProbe || probeConfiguredDnaStore;
  const app = appConfiguration(env);
  const requiredTelegramKeys = env.VERCEL_ENV === 'production'
    ? ['BOT_TOKEN', 'BOT_USERNAME', 'BOT_WEBHOOK_SECRET']
    : ['BOT_TOKEN', 'BOT_USERNAME'];
  const telegram = hasValues(env, requiredTelegramKeys)
    ? { ready: true }
    : {
        ready: false,
        code: env.VERCEL_ENV === 'production' && hasValues(env, ['BOT_TOKEN', 'BOT_USERNAME'])
          ? 'bot_webhook_secret_unconfigured'
          : 'telegram_unconfigured',
      };
  const storage = hasValues(env, ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'])
    ? { ready: true }
    : { ready: false, code: 'storage_unconfigured' };
  const databaseConfigured = hasValues(env, ['SUPABASE_DATABASE_URL']);
  const tonConfigured = tonConfiguration(env);

  const [database, ton] = await Promise.all([
    databaseConfigured
      ? databaseProbe()
        .then(() => ({ ready: true }))
        .catch((error) => ({ ready: false, code: failureCode(error, 'database_unavailable') }))
      : Promise.resolve({ ready: false, code: 'database_unconfigured' }),
    tonConfigured.ready
      ? tonProbe()
        .then((result) => {
          const telemetry = dnaStoreProtocolTelemetry(result.protocol);
          const protocolReady = telemetry.version === 5
            && telemetry.thumbnailCodec === 0x55
            && telemetry.thumbnailHashFunction === 0x12;
          const networkReady = result.network === env.TON_NETWORK;
          return {
            ready: protocolReady && networkReady,
            ...(!protocolReady
              ? { code: 'ton_protocol_mismatch' }
              : !networkReady
                ? { code: 'ton_network_mismatch' }
                : {}),
            protocolVersion: telemetry.version,
            rpcAuthenticated: tonConfigured.rpcAuthenticated,
          };
        })
        .catch((error) => ({
          ready: false,
          code: failureCode(error, 'ton_protocol_unavailable'),
          protocolVersion: null,
          rpcAuthenticated: tonConfigured.rpcAuthenticated,
        }))
      : Promise.resolve({ ...tonConfigured, protocolVersion: null }),
  ]);

  const checks = { app, telegram, database, storage, ton };
  return {
    version: READINESS_VERSION,
    ready: Object.values(checks).every((check) => check.ready),
    checkedAt: new Date((dependencies.now || Date.now)()).toISOString(),
    checks,
  };
}

export function createRuntimeReadinessCache<T>(
  collector: () => Promise<T>,
  ttlMs = 30_000,
  now = Date.now,
) {
  let cached: { expiresAt: number; report: T } | null = null;
  let pending: Promise<T> | null = null;
  return async () => {
    const currentTime = now();
    if (cached && cached.expiresAt > currentTime) return cached.report;
    if (!pending) {
      pending = collector()
        .then((report) => {
          cached = { expiresAt: now() + ttlMs, report };
          return report;
        })
        .finally(() => {
          pending = null;
        });
    }
    return pending;
  };
}

export const currentRuntimeReadiness = createRuntimeReadinessCache(collectRuntimeReadiness);
