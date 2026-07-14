import { describe, expect, it } from 'vitest';
import lineageStoreSource from '../../src/store/lineageStore.js?raw';

describe('lineage permission wiring', () => {
  it('does not let raw owner fields bypass normalized context permission', () => {
    expect(lineageStoreSource).toMatch(/relinkContext[\s\S]*if \(!node\.canManage\)/);
    expect(lineageStoreSource).not.toMatch(/!node\.canManage && !\[node\.creatorId, node\.ownerUserId\]/);
  });

  it('deletes owned contextless nodes locally without requiring impossible persistence', () => {
    expect(lineageStoreSource).toMatch(/contextlessLocalOnly[\s\S]*candidate\.syncState === 'error'[\s\S]*!candidate\.effectiveContextId/);
    expect(lineageStoreSource).toMatch(/localOnly: true[\s\S]*if \(preview\.localOnly\)[\s\S]*current\.some\(\(node\) => !node\.canDelete \|\| node\.tonDnaId != null\)/);
    expect(lineageStoreSource).toMatch(/else \{[\s\S]*lineageAction\('deleteLocalSubtree'/);
  });
});
