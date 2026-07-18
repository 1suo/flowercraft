import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  MAX_CHAIN_CONTEXT_BYTES,
  contextDataHash,
  parseCanonicalContextData,
  serializeContextSource,
} from '../../api/_utils/lineage';

describe('canonical TON chemical context encoding', () => {
  it('hashes the exact deterministic UTF-8 JSON sent to DNA Store v4', () => {
    const source = [{ z: 2, nested: { beta: true, alpha: 1 }, a: 'molecule' }];
    const contextData = serializeContextSource(source);
    expect(contextData).toBe('[{"a":"molecule","nested":{"alpha":1,"beta":true},"z":2}]');
    expect(contextDataHash(contextData)).toBe(crypto.createHash('sha256').update(contextData, 'utf8').digest('hex'));
    expect(parseCanonicalContextData(contextData, contextDataHash(contextData))).toEqual({
      source: JSON.parse(contextData),
      contextData,
      hash: contextDataHash(contextData),
    });
  });

  it('rejects noncanonical, mismatched, and over-limit chain chemistry', () => {
    const noncanonical = '[{"z":2,"a":1}]';
    expect(() => parseCanonicalContextData(noncanonical, contextDataHash(noncanonical))).toThrow(/canonically serialized/);
    const canonical = serializeContextSource([{ a: 1 }]);
    expect(() => parseCanonicalContextData(canonical, '0'.repeat(64))).toThrow(/registered hash/);
    expect(() => serializeContextSource([{ payload: 'x'.repeat(MAX_CHAIN_CONTEXT_BYTES) }])).toThrow(/chain limit/);
  });
});
