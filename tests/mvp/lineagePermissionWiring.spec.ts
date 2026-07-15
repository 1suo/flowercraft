import { describe, expect, it } from 'vitest';
import lineageApiSource from '../../api/lineages.ts?raw';
import lineageStoreSource from '../../src/store/lineageStore.js?raw';

describe('lineage permission wiring', () => {
  it('does not let raw owner fields bypass normalized context permission', () => {
    expect(lineageStoreSource).toMatch(/relinkContext[\s\S]*if \(!node\.canManage\)/);
    expect(lineageStoreSource).not.toMatch(/!node\.canManage && !\[node\.creatorId, node\.ownerUserId\]/);
  });

  it('restores retained ownership evidence before changing lineage context', () => {
    expect(lineageStoreSource).toMatch(/relinkContext[\s\S]*node\.ownershipKey \|\| !node\.canManage[\s\S]*ensurePersisted\(node\.id\)[\s\S]*lineageAction\('setContext'/);
    expect(lineageStoreSource).toMatch(/lineageAction\('setContext', \{ nodeId: node\.id, contextId: context\.contextId, ownershipKey: node\.ownershipKey \}\)/);
    expect(lineageStoreSource).toMatch(/lineageAction\('clearContext', \{ nodeId: node\.id, ownershipKey: node\.ownershipKey \}\)/);
    expect(lineageApiSource).toMatch(/action === 'setContext'[\s\S]*keyHash = ownershipKeyHash\(payload\.ownershipKey\)[\s\S]*ownershipKey: holdsKey[\s\S]*permissions\.changeContext/);
    expect(lineageApiSource).toMatch(/action === 'clearContext'[\s\S]*keyHash = ownershipKeyHash\(payload\.ownershipKey\)[\s\S]*ownershipKey: holdsKey[\s\S]*permissions\.changeContext/);
    expect(lineageStoreSource).toMatch(/needsOwnershipRepair = node\.tonDnaId == null && node\.ownershipKey[\s\S]*String\(node\.ownerUserId \|\| ''\) !== currentUserId[\s\S]*!needsOwnershipRepair\) return node/);
  });

  it('deletes owned contextless nodes locally without requiring impossible persistence', () => {
    expect(lineageStoreSource).toMatch(/contextlessLocalOnly[\s\S]*candidate\.syncState === 'error'[\s\S]*!candidate\.effectiveContextId/);
    expect(lineageStoreSource).toMatch(/localOnly: true[\s\S]*if \(preview\.localOnly\)[\s\S]*current\.some\(\(node\) => !node\.canDelete \|\| node\.tonDnaId != null\)/);
    expect(lineageStoreSource).toMatch(/else \{[\s\S]*lineageAction\('deleteLocalSubtree'/);
  });
});
