import { describe, expect, it } from 'vitest';
import lineageStoreSource from '../../src/store/lineageStore.js?raw';

describe('lineage permission wiring', () => {
  it('does not let raw owner fields bypass normalized context permission', () => {
    expect(lineageStoreSource).toMatch(/relinkContext[\s\S]*if \(!node\.canManage\)/);
    expect(lineageStoreSource).not.toMatch(/!node\.canManage && !\[node\.creatorId, node\.ownerUserId\]/);
  });
});
