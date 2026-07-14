import { describe, expect, it } from 'vitest';
import syncApiSource from '../../api/sync.ts?raw';
import lineageApiSource from '../../api/lineages.ts?raw';

describe('session sync revision contract', () => {
  it('revisions only changes visible in the complete user snapshot', () => {
    expect(syncApiSource).toMatch(/previousSyncAt[\s\S]*previousSnapshot[\s\S]*userSnapshot\(existing, previousSyncAt\)/);
    expect(syncApiSource).toMatch(/sameUserSnapshotContent\(previousSnapshot, userSnapshot\(user, now\)\)[\s\S]*bumpUserRevision\(user\)/);
    expect(syncApiSource).toMatch(/user\.lastSync = now[\s\S]*sameUserSnapshotContent/);
  });

  it('uses the same visible-change comparison for cleanup and wallet writes', () => {
    expect(syncApiSource).toMatch(/releaseExpiredReservations[\s\S]*hasVisibleUserChange\(source, user, now\)[\s\S]*bumpUserRevision\(user\)/);
    expect(lineageApiSource).toMatch(/function userWithWallet[\s\S]*forceRevision \|\| hasVisibleUserChange\(source, user, now\)[\s\S]*bumpUserRevision\(user\)/);
  });
});
