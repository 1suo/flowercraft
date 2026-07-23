import { describe, expect, it } from 'vitest';
import gameApiSource from '../../api/game.ts?raw';
import usersSource from '../../api/_utils/users.ts?raw';

describe('game event replay state', () => {
  it('revisions and persists visible rollover before returning an idempotent result', () => {
    expect(gameApiSource).toMatch(/if \(eventDoc\.exists\)[\s\S]*hasVisibleUserChange\(source, user, now\)[\s\S]*bumpUserRevision\(user\)[\s\S]*tx\.set\(userRef, user\)[\s\S]*eventDoc\.data\(\)\?\.result/);
  });

  it('keys daily and task claims by stable domain identity', () => {
    expect(gameApiSource).toMatch(/claimedTaskId = action === 'claimTask'[\s\S]*`task-\$\{claimedTaskId\}`[\s\S]*`daily-\$\{utcDayKey\(now\)\}`/);
    expect(gameApiSource).toMatch(/case 'claimTask'[\s\S]*task\.id !== claimedTaskId[\s\S]*task_changed/);
  });

  it('revisions an inviter only when their visible state changes', () => {
    expect(usersSource).toMatch(/if \(referrerSource\)[\s\S]*referrer = rollUserRecord\(referrerSource, now\)/);
    expect(gameApiSource).toMatch(/hasVisibleUserChange\(referrerSource \|\| \{\}, accepted\.referrer, now\)[\s\S]*bumpUserRevision\(accepted\.referrer\)[\s\S]*tx\.set\(referrerDoc\.ref, accepted\.referrer\)/);
  });
});
