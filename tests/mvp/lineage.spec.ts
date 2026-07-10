import { describe, expect, it } from 'vitest';
import { ApiError } from '../../api/_utils/http';
import { canonicalize, sha256Json, validateContextSource } from '../../api/_utils/lineage';

describe('chemical context identity', () => {
  it('hashes object-key order canonically', () => {
    const left = [{ amount: 20, molecule: { nodes: [{ id: 1, element: 'C' }], edges: [] } }];
    const right = [{ molecule: { edges: [], nodes: [{ element: 'C', id: 1 }] }, amount: 20 }];
    expect(canonicalize(left)).toEqual(canonicalize(right));
    expect(sha256Json(left)).toBe(sha256Json(right));
  });

  it('requires a bounded non-empty context', () => {
    expect(() => validateContextSource([])).toThrow(ApiError);
    expect(validateContextSource([{ molecule: { nodes: [], edges: [] }, amount: 1 }])).toHaveLength(1);
  });
});
