import { describe, expect, it } from 'vitest';
import lineageApiSource from '../../api/lineages.ts?raw';
import tonProofApiSource from '../../api/tonconnect-proof.ts?raw';

describe('lineage user state responses', () => {
  it('revisions proved-wallet and entitlement mutations and returns complete user state', () => {
    expect(lineageApiSource).toMatch(/function updatedUserRecord[\s\S]*forceRevision \|\| hasVisibleUserChange\(source, user, now\)[\s\S]*bumpUserRevision/);
    expect(lineageApiSource).toMatch(/TON_WALLET_ACTIONS\.has\(action\)[\s\S]*requireProvedWallet\(req, userId\)/);
    expect(tonProofApiSource).toMatch(/user\.walletAddress = verified\.walletAddress[\s\S]*hasVisibleUserChange[\s\S]*bumpUserRevision/);
    expect(lineageApiSource).not.toMatch(/tx\.update\(userDoc\.ref, \{ walletAddress \}\)/);
    expect(lineageApiSource).toMatch(/attachTon[\s\S]*user: userSnapshot\(updatedUser, now\)/);
    expect(lineageApiSource).toMatch(/acquireTon[\s\S]*acquiredNodeId: nodeId[\s\S]*user: userSnapshot\(acquisition\.user, now\)/);
  });
});
