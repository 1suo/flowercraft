import { describe, expect, it } from 'vitest';
import lineageApiSource from '../../api/lineages.ts?raw';

describe('lineage user state responses', () => {
  it('revisions wallet and entitlement mutations and returns complete user state', () => {
    expect(lineageApiSource).toMatch(/function userWithWallet[\s\S]*forceRevision \|\| hasVisibleUserChange\(source, user, now\)[\s\S]*bumpUserRevision/);
    expect(lineageApiSource).toMatch(/user\.walletAddress = canonicalTonAddress\(walletAddress\)/);
    expect(lineageApiSource).not.toMatch(/tx\.update\(userDoc\.ref, \{ walletAddress \}\)/);
    expect(lineageApiSource).toMatch(/attachTon[\s\S]*user: userSnapshot\(updatedUser, now\)/);
    expect(lineageApiSource).toMatch(/acquireTon[\s\S]*acquiredNodeId: nodeId[\s\S]*user: userSnapshot\(acquisition\.user, now\)/);
  });
});
