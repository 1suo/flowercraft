import { describe, expect, it } from 'vitest';
import { ApiError } from '../../api/_utils/http';
import { canonicalize, sha256Json, validateContextSource } from '../../api/_utils/lineage';
import { nodeIdFromUint128, nodeIdToUint128 } from '../../src/contracts/lineage';

const molecule = () => ({
  id: 'ctx_atom',
  notation: '[Aa]',
  position: { x: 0, y: 0, z: 0 },
  nodes: [{ atomId: 0, id: 0, type: 1, charge: 0, x: 0, y: 0, z: 0, chirality: 0 }],
  edges: [],
});

describe('chemical context identity', () => {
  it('hashes object-key order canonically', () => {
    const left = [{ amount: 20, quantity: 20, molecule: molecule() }];
    const right = [{ molecule: molecule(), quantity: 20, amount: 20 }];
    expect(canonicalize(left)).toEqual(canonicalize(right));
    expect(sha256Json(left)).toBe(sha256Json(right));
  });

  it('requires a bounded non-empty context with exact positive quantities', () => {
    expect(() => validateContextSource([])).toThrow(ApiError);
    expect(validateContextSource([{ molecule: molecule(), amount: 1, quantity: 1 }])).toHaveLength(1);
    expect(() => validateContextSource([{ molecule: molecule(), amount: 1 }])).toThrow(/unsupported schema/);
    expect(() => validateContextSource([{ molecule: molecule(), amount: 0, quantity: 0 }])).toThrow(/quantity/);
    expect(() => validateContextSource([{ molecule: molecule(), amount: 1, quantity: 2 }])).toThrow(/quantity/);
    expect(() => validateContextSource([{ molecule: molecule(), amount: Infinity, quantity: Infinity }])).toThrow(/quantity/);
    expect(() => validateContextSource([{ molecule: molecule(), amount: Number.MIN_VALUE, quantity: Number.MIN_VALUE }])).toThrow(/quantity/);
    expect(() => validateContextSource([{ molecule: molecule(), amount: Number.MAX_VALUE, quantity: Number.MAX_VALUE }])).toThrow(/quantity/);
  });

  it('round-trips stable UUID node identities through the uint128 chain encoding', () => {
    const nodeId = '00112233-4455-4677-8899-aabbccddeeff';
    expect(nodeIdFromUint128(nodeIdToUint128(nodeId))).toBe(nodeId);
    expect(() => nodeIdToUint128('not-a-uuid')).toThrow(/UUID v4/);
    expect(() => nodeIdFromUint128(0x00112233445566778899aabbccddeeffn)).toThrow(/UUID v4/);
    expect(() => nodeIdFromUint128(0n)).toThrow(/invalid/);
  });
});
