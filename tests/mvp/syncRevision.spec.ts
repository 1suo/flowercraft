import { describe, expect, it } from 'vitest';
import syncApiSource from '../../api/sync.ts?raw';

describe('session sync revision contract', () => {
  it('revisions only changes visible in the complete user snapshot', () => {
    expect(syncApiSource).toMatch(/previousSyncAt[\s\S]*previousSnapshot[\s\S]*userSnapshot\(existing, previousSyncAt\)/);
    expect(syncApiSource).toMatch(/sameUserSnapshotContent\(previousSnapshot, userSnapshot\(user, now\)\)[\s\S]*bumpUserRevision\(user\)/);
    expect(syncApiSource).toMatch(/user\.lastSync = now[\s\S]*sameUserSnapshotContent/);
  });
});
