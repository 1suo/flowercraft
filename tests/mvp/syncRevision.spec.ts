import { describe, expect, it } from 'vitest';
import syncApiSource from '../../api/sync.ts?raw';
import botApiSource from '../../api/bot.ts?raw';
import lineageApiSource from '../../api/lineages.ts?raw';
import mainStoreSource from '../../src/store/index.js?raw';

describe('session sync revision contract', () => {
  it('revisions only changes visible in the complete user snapshot', () => {
    expect(syncApiSource).toMatch(/user\.id = userId[\s\S]*user\.telegramId = telegram\.id/);
    expect(syncApiSource).toMatch(/previousSyncAt[\s\S]*previousSnapshot[\s\S]*userSnapshot\(existing, previousSyncAt\)/);
    expect(syncApiSource).toMatch(/sameUserSnapshotContent\(previousSnapshot, userSnapshot\(user, now\)\)[\s\S]*bumpUserRevision\(user\)/);
    expect(syncApiSource).toMatch(/user\.lastSync = now[\s\S]*sameUserSnapshotContent/);
  });

  it('uses the same visible-change comparison for cleanup and wallet writes', () => {
    expect(syncApiSource).toMatch(/releaseExpiredReservations[\s\S]*hasVisibleUserChange\(source, user, now\)[\s\S]*bumpUserRevision\(user\)/);
    expect(lineageApiSource).toMatch(/function updatedUserRecord[\s\S]*forceRevision \|\| hasVisibleUserChange\(source, user, now\)[\s\S]*bumpUserRevision\(user\)/);
  });

  it('lets only the latest session read own authentication state', () => {
    expect(mainStoreSource).toMatch(/let syncReadRevision = 0[\s\S]*const revision = \+\+syncReadRevision/);
    expect(mainStoreSource).toMatch(/await apiFetch\('\/api\/sync'[\s\S]*revision !== syncReadRevision[\s\S]*applySnapshot\(incoming\)/);
    expect(mainStoreSource).toMatch(/catch \(cause\) \{[\s\S]*revision !== syncReadRevision[\s\S]*authStatus\.value = 'error'[\s\S]*clearSessionState\(\)/);
    expect(mainStoreSource).toMatch(/usingDevelopmentSession\.value = false;[\s\S]*await apiFetch\('\/api\/sync'/);
    expect(mainStoreSource).toMatch(/const refreshSession = async[\s\S]*await apiFetch\('\/api\/sync'[\s\S]*applySnapshot\(incoming\)/);
  });

  it('starts the recipient bot before opening a referral session', () => {
    expect(syncApiSource).toMatch(/`https:\/\/t\.me\/\$\{bot\}\?start=\$\{encodeURIComponent\(code\)\}`/);
    expect(syncApiSource).not.toMatch(/\?startapp=/);
    expect(botApiSource).toMatch(/bot\.command\('start'[\s\S]*ctx\.match[\s\S]*\?ref=\$\{encodeURIComponent\(referral\)\}/);
    expect(mainStoreSource).toMatch(/queryReferral[\s\S]*referralCode: launch\.startParam \|\| queryReferral/);
    expect(syncApiSource).toMatch(/!user\.referredBy && referrerRef && referrerRef\.id !== userId/);
    expect(syncApiSource).not.toMatch(/isNew && referrerRef/);
    expect(syncApiSource).toMatch(/where\('referredBy', '==', userId\)[\s\S]*referralInvites/);
  });
});
