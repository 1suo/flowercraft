import { describe, expect, it } from 'vitest';
import { decodeDocument } from '../../api/_utils/database';

describe('Supabase document adapter compatibility', () => {
  it('decodes JSON strings and legacy string-array object shards', () => {
    expect(decodeDocument(JSON.stringify({ id: 'plain-string', updatedAt: 1 }))).toEqual({
      id: 'plain-string',
      updatedAt: 1,
    });
    expect(decodeDocument([
      JSON.stringify({ id: 'chunked', genotypeHex: 'aa', ownerUserId: '7' }),
      JSON.stringify({ contextOverrideId: 'c1', effectiveContextId: 'c1', updatedAt: 2 }),
    ])).toEqual({
      id: 'chunked',
      genotypeHex: 'aa',
      ownerUserId: '7',
      contextOverrideId: 'c1',
      effectiveContextId: 'c1',
      updatedAt: 2,
    });
  });
});
