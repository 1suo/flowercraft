import { describe, expect, it } from 'vitest';
import lineageApiSource from '../../api/lineages.ts?raw';
import lineageWorkspaceSource from '../../api/_utils/lineageWorkspace.ts?raw';
import lineageContractSource from '../../src/contracts/lineage.js?raw';
import lineageStoreSource from '../../src/store/lineageStore.js?raw';

describe('lineage workspace ownership wiring', () => {
  it('authorizes only explicit Telegram-account genotype and context objects', () => {
    expect(lineageContractSource).toMatch(/ownsLineageObject\(lineageObject, userId, node\?\.id \|\| node\?\.nodeId\)/);
    expect(lineageContractSource).toMatch(/ownsContextObject\(contextObject, userId, selectedLink\.contextId\)/);
    expect(lineageContractSource).not.toMatch(/node\?\.(creatorId|createdByUserId|mintedByUserId|ownerUserId)/);
    expect(lineageWorkspaceSource).toMatch(/users'[\s\S]*LINEAGE_OBJECT_COLLECTION[\s\S]*CONTEXT_OBJECT_COLLECTION/);
    expect(lineageApiSource).toMatch(/listUserLineages[\s\S]*collection\('lineageObjects'\)[\s\S]*ownsLineageObject/);
  });

  it('changes context through owned relation records without retained capabilities', () => {
    expect(lineageStoreSource).toMatch(/relinkContext[\s\S]*ensurePersisted\(node\.id\)[\s\S]*!node\.canManage[\s\S]*lineageAction\('setContext', \{ nodeId: node\.id, contextId: context\.contextId \}\)/);
    expect(lineageApiSource).toMatch(/action === 'setContext'[\s\S]*collection\('lineageObjects'\)[\s\S]*ownsLineageObject[\s\S]*contextObjectRef\(db, userId, contextId\)[\s\S]*ownsContextObject/);
    expect(lineageApiSource).toMatch(/action === 'clearContext'[\s\S]*workspaceBundle\(userId, nodeId\)[\s\S]*workspace_parent_required/);
    expect(`${lineageStoreSource}\n${lineageApiSource}`).not.toMatch(/ownershipKey|claimLocalNode|gardenProtectionFor|entitlement|gardenCopy/);
  });

  it('persists owned drafts before deleting an explicit workspace subtree', () => {
    expect(lineageStoreSource).toMatch(/previewDeleteSubtree[\s\S]*for \(const candidate of descendants\) await ensurePersisted\(candidate\.id\)[\s\S]*lineageAction\('previewDeleteSubtree'/);
    expect(lineageStoreSource).toMatch(/deleteLocalSubtree[\s\S]*lineageAction\('deleteLocalSubtree'[\s\S]*delete nodes\.value\[nodeId\]/);
    expect(lineageApiSource).toMatch(/workspaceLineageSubtree\(userId, nodeId\)[\s\S]*ownsLineageObject/);
    expect(lineageApiSource).toMatch(/freshObjects\.some\(\(doc\) => !doc\.exists \|\| !ownsLineageObject/);
  });
});
