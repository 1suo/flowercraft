import { describe, expect, it, vi } from 'vitest';
import {
  collectRuntimeReadiness,
  createRuntimeReadinessCache,
  READINESS_VERSION,
} from '../../api/_utils/readiness';
import { ApiError } from '../../api/_utils/http';
import manifestApiSource from '../../api/tonconnect-manifest.ts?raw';
import vercelConfigSource from '../../vercel.json?raw';
import {
  DNA_STORE_PROTOCOL,
  dnaStoreProtocolTelemetry,
  isDnaStoreProtocolV5,
} from '../../src/contracts/tonProtocol.js';

const contractAddress = `0:${'1'.repeat(64)}`;
const configuredEnvironment = () => ({
  APP_URL: 'https://edenica-staging.vercel.app',
  BOT_TOKEN: 'telegram-token',
  BOT_USERNAME: 'edenica_staging_bot',
  SUPABASE_DATABASE_URL: 'postgres://database',
  SUPABASE_URL: 'https://storage.example',
  SUPABASE_SERVICE_ROLE_KEY: 'storage-key',
  DNA_CONTRACT_ADDRESS: contractAddress,
  TON_RPC_URL: 'https://toncenter.example/api/v2/jsonRPC',
  TON_NETWORK: 'testnet',
  VITE_DNA_CONTRACT_ADDRESS: contractAddress,
  VITE_TON_RPC_URL: 'https://toncenter.example/api/v2/jsonRPC',
  VITE_TON_NETWORK: 'testnet',
});

describe('deployed runtime readiness', () => {
  it('uses one exact DNA Store v5 protocol contract everywhere', () => {
    expect(isDnaStoreProtocolV5(DNA_STORE_PROTOCOL)).toBe(true);
    expect(dnaStoreProtocolTelemetry(DNA_STORE_PROTOCOL)).toEqual({
      version: 5,
      thumbnailCodec: 0x55,
      thumbnailHashFunction: 0x12,
    });
    expect(isDnaStoreProtocolV5({ ...DNA_STORE_PROTOCOL, version: 4n })).toBe(false);
  });

  it('passes only after database and live protocol probes succeed', async () => {
    const databaseProbe = vi.fn(async () => {});
    const tonProbe = vi.fn(async () => ({
      network: 'testnet',
      protocol: DNA_STORE_PROTOCOL,
    }));
    const report = await collectRuntimeReadiness({
      env: configuredEnvironment(),
      databaseProbe,
      tonProbe,
      now: () => 1_000,
    });

    expect(report).toMatchObject({
      version: READINESS_VERSION,
      ready: true,
      checkedAt: new Date(1_000).toISOString(),
      checks: {
        app: { ready: true },
        telegram: { ready: true },
        database: { ready: true },
        storage: { ready: true },
        ton: { ready: true, protocolVersion: 5, rpcAuthenticated: false },
      },
    });
    expect(databaseProbe).toHaveBeenCalledOnce();
    expect(tonProbe).toHaveBeenCalledOnce();
  });

  it('coalesces concurrent probes and refreshes after the readiness TTL', async () => {
    let now = 1_000;
    const collector = vi.fn(async () => ({ ready: true, sequence: collector.mock.calls.length }));
    const current = createRuntimeReadinessCache(collector, 30_000, () => now);

    const [first, concurrent] = await Promise.all([current(), current()]);
    expect(first).toBe(concurrent);
    expect(collector).toHaveBeenCalledOnce();
    expect(await current()).toBe(first);
    expect(collector).toHaveBeenCalledOnce();

    now += 30_001;
    expect(await current()).not.toBe(first);
    expect(collector).toHaveBeenCalledTimes(2);
  });

  it('routes public readiness through the existing manifest lambda', () => {
    const config = JSON.parse(vercelConfigSource);
    expect(config.rewrites).toContainEqual({
      source: '/api/readiness',
      destination: '/api/tonconnect-manifest?readiness=1',
    });
    expect(manifestApiSource).toMatch(/req\.query\.readiness === '1'/);
    expect(manifestApiSource).toMatch(/currentRuntimeReadiness\(\)/);
  });

  it('fails closed before probing mismatched client and server TON settings', async () => {
    const tonProbe = vi.fn(async () => ({
      network: 'testnet',
      protocol: DNA_STORE_PROTOCOL,
    }));
    const report = await collectRuntimeReadiness({
      env: {
        ...configuredEnvironment(),
        VITE_DNA_CONTRACT_ADDRESS: `0:${'2'.repeat(64)}`,
      },
      databaseProbe: async () => {},
      tonProbe,
    });

    expect(report.ready).toBe(false);
    expect(report.checks.ton).toMatchObject({
      ready: false,
      code: 'ton_configuration_mismatch',
      protocolVersion: null,
    });
    expect(tonProbe).not.toHaveBeenCalled();
  });

  it('reports an inconsistent live TON network with a stable code', async () => {
    const report = await collectRuntimeReadiness({
      env: configuredEnvironment(),
      databaseProbe: async () => {},
      tonProbe: async () => ({
        network: 'mainnet',
        protocol: DNA_STORE_PROTOCOL,
      }),
    });

    expect(report.ready).toBe(false);
    expect(report.checks.ton).toMatchObject({
      ready: false,
      code: 'ton_network_mismatch',
      protocolVersion: 5,
    });
  });

  it('reports live database and protocol failures without exposing credentials', async () => {
    const report = await collectRuntimeReadiness({
      env: configuredEnvironment(),
      databaseProbe: async () => {
        throw new Error('postgres://secret');
      },
      tonProbe: async () => ({
        network: 'testnet',
        protocol: { ...DNA_STORE_PROTOCOL, version: 4n },
      }),
    });
    const serialized = JSON.stringify(report);

    expect(report.ready).toBe(false);
    expect(report.checks.database).toEqual({ ready: false, code: 'database_unavailable' });
    expect(report.checks.ton).toMatchObject({
      ready: false,
      code: 'ton_protocol_mismatch',
      protocolVersion: 4,
    });
    expect(serialized).not.toContain('postgres://secret');
    expect(serialized).not.toContain('storage-key');
    expect(serialized).not.toContain('telegram-token');
  });

  it('preserves the typed incomplete-migration readiness failure', async () => {
    const report = await collectRuntimeReadiness({
      env: configuredEnvironment(),
      databaseProbe: async () => {
        throw new ApiError(503, 'database_schema_unready', 'Migrations are incomplete');
      },
      tonProbe: async () => ({
        network: 'testnet',
        protocol: DNA_STORE_PROTOCOL,
      }),
    });

    expect(report.ready).toBe(false);
    expect(report.checks.database).toEqual({ ready: false, code: 'database_schema_unready' });
  });
});
