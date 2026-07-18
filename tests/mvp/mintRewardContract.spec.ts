import { describe, expect, it } from 'vitest';
import gameApiSource from '../../api/game.ts?raw';
import lineageApiSource from '../../api/lineages.ts?raw';

describe('mint reward provenance', () => {
  it('records the authenticated attacher in direct and recovered mint paths', () => {
    const attached = lineageApiSource.match(/if \(action === 'attachTon'\)([\s\S]*?)if \(action === 'recoverTon'\)/)?.[1] || '';
    const recovered = lineageApiSource.match(/if \(action === 'recoverTon'\)([\s\S]*?)if \(action === 'acquireTon'\)/)?.[1] || '';
    expect(attached.match(/mintedByUserId: userId/g)).toHaveLength(2);
    expect(recovered.match(/mintedByUserId: userId/g)).toHaveLength(2);
    expect(gameApiSource).toMatch(/compositionChainLink\(lineageObject, mintedContextId\)[\s\S]*chainLink\?\.tonDnaId !== mintedTonDnaId/);
    expect(gameApiSource).toMatch(/chainLink\.mintedByUserId[\s\S]*mint_creator_required/);
    expect(gameApiSource).not.toMatch(/creatorId|lineageMintRecorderId/);
  });
});
