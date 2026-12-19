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
import {
  normalizeSanctuaryRecord,
  SANCTUARY_STATE_VERSION,
  SANCTUARY_TILE_COUNT,
} from '../../src/contracts/sanctuaryState.js';
import { paceTonClientGetters } from '../../src/contracts/tonRpc.js';
import { formatReferralCode, normalizeUserSnapshot, parseReferralCode } from '../../src/contracts/userState.js';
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

  it('normalizes user snapshots and 49-tile Edenica modular sanctuary records safely', () => {
    const user = normalizeUserSnapshot({
      id: '998877',
      telegramId: 998877,
      name: 'Amytis',
      username: '@EdenicaArchitect',
      stateRevision: 3,
      amber: 128,
      mintedLineages: 2,
    });
    expect(user.username).toBe('edenicaarchitect');
    expect(user.amber).toBe(128);
    expect(user.invitedBy).toBeNull();
    expect(user.invitedCount).toBe(0);
    expect(parseReferralCode('ref_424242')).toBe('424242');
    expect(parseReferralCode('424242')).toBe('424242');
    expect(parseReferralCode('bad_code')).toBeNull();
    expect(formatReferralCode(424242)).toBe('ref_424242');

    const sanctuary = normalizeSanctuaryRecord({
      season: 14,
      amberYield: 42.6,
      resources: { water: 310, flora: 185, stone: 420 },
      tiles: Array.from({ length: SANCTUARY_TILE_COUNT }, (_, index) => ({
        index,
        x: index % 7,
        z: Math.floor(index / 7),
        elevation: 1,
        blockType: 'plaza',
        facing: 0,
        unlocked: true,
      })),
      specimens: [{ tileIndex: 24, nodeId: 'abc', pinned: true }],
      shrines: [{ tileIndex: 8, context: toCanonicalContextObject(BABYLON_AQUEDUCT_PRESETS[2]) }],
    });
    expect(sanctuary.version).toBe(SANCTUARY_STATE_VERSION);
    expect(sanctuary.tiles.length).toBe(49);
    // Legacy `flora` migrates to `pollen` and obsolete `water` currency is dropped
    expect(sanctuary.resources.pollen).toBe(185);
    expect(sanctuary.resources.stone).toBe(420);
    expect('water' in sanctuary.resources).toBe(false);
    expect(sanctuary.amberYield).toBe(42.6);
    expect(sanctuary.specimens[0].pinned).toBe(true);
    expect(sanctuary.shrines).toHaveLength(1);
    expect(sanctuary.shrines[0].tileIndex).toBe(8);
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
