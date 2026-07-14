import { describe, expect, it } from 'vitest';
import gameApiSource from '../../api/game.ts?raw';

describe('game event replay state', () => {
  it('revisions and persists visible rollover before returning an idempotent result', () => {
    expect(gameApiSource).toMatch(/if \(eventDoc\.exists\)[\s\S]*hasVisibleUserChange\(source, user, now\)[\s\S]*bumpUserRevision\(user\)[\s\S]*tx\.set\(userRef, user\)[\s\S]*eventDoc\.data\(\)\?\.result/);
  });
});
