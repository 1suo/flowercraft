import { describe, expect, it } from 'vitest';
import gameApiSource from '../../api/game.ts?raw';
import lineageApiSource from '../../api/lineages.ts?raw';

describe('mint reward provenance', () => {
  it('records the authenticated attacher in direct and recovered mint paths', () => {
    expect(lineageApiSource.match(/mintedByUserId: userId/g)).toHaveLength(2);
    expect(gameApiSource).toMatch(/lineageMintRecorderId\(mintedNodeDoc\.data\(\)\) !== userId/);
    expect(gameApiSource).not.toMatch(/String\(mintedNodeDoc\.data\(\)\?\.creatorId/);
  });
});
