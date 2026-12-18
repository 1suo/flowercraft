import { describe, expect, it } from 'vitest';
import { v4 as uuidv4 } from 'uuid';
import {
  contextDataHash,
  parseCanonicalContextData,
  parseCanonicalGenotypeData,
  serializeContextSource,
} from '../../api/_utils/lineage.js';
import { inspectWebp } from '../../api/_utils/previews.js';
import { nodeIdFromUint128, nodeIdToUint128 } from '../../src/contracts/lineage.js';
import { normalizeSanctuaryRecord } from '../../src/contracts/sanctuaryState.js';
import { paceTonClientGetters } from '../../src/contracts/tonRpc.js';
import { normalizeUserSnapshot } from '../../src/contracts/userState.js';
import { BABYLON_AQUEDUCT_PRESETS, toCanonicalContextObject } from '../../src/flower/contextChemistry.js';
import { Genotype } from '../../src/flower/genotype.js';

describe('Platform, TON DNA Store v5, and Persistence Contracts', () => {
  it('reversibly maps UUID v4 lineage node IDs to unsigned 128-bit TON DNA identities', () => {
    const id = uuidv4();
    const u128 = nodeIdToUint128(id);
    expect(u128 > 0n).toBe(true);
    expect(nodeIdFromUint128(u128)).toBe(id.toLowerCase());
  });

  it('validates canonical hg01 genotypes and hg-chem-1 SHA-256 contexts for chain storage', () => {
    const hex = Genotype.createArchetype('lapis-fern', 42).toHexString();
    expect(parseCanonicalGenotypeData(hex)).toBe(hex);
    expect(() => parseCanonicalGenotypeData('fc01deadbeef')).toThrow();

    const canonicalObj = toCanonicalContextObject(BABYLON_AQUEDUCT_PRESETS[1]);
    const serialized = serializeContextSource(canonicalObj);
    const hash = contextDataHash(serialized);
    const parsed = parseCanonicalContextData(serialized, hash);
    expect(parsed.hash).toBe(hash);
    expect(parsed.source.version).toBe('hg-chem-1');
  });

  it('normalizes user snapshots and 14-slot sanctuary terrace records safely', () => {
    const user = normalizeUserSnapshot({
      id: '998877',
      telegramId: 998877,
      name: 'Nebuchadnezzar',
      username: '@BabylonKing',
      stateRevision: 3,
      amber: 128,
      mintedLineages: 2,
    });
    expect(user.username).toBe('babylonking');
    expect(user.amber).toBe(128);

    const sanctuary = normalizeSanctuaryRecord({
      season: 14,
      amberYield: 42.6,
      slots: [{ plotIndex: 2, nodeId: 'abc', pinned: true }],
    });
    expect(sanctuary.slots.length).toBe(14);
    expect(sanctuary.slots[2].pinned).toBe(true);
    expect(sanctuary.slots[0].nodeId).toBeNull();
  });

  it('paces anonymous TON RPC getter calls and rejects malformed WebP buffers', async () => {
    let calls = 0;
    const client = paceTonClientGetters(
      {
        async callGetMethod() {
          calls++;
          return { ok: true };
        },
      },
      { apiKey: 'test-key' },
    );
    await client.callGetMethod();
    expect(calls).toBe(1);

    expect(() => inspectWebp(new Uint8Array([1, 2, 3, 4]))).toThrow();
  });
});
