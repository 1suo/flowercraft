import { describe, expect, it } from 'vitest';
import lineageApiSource from '../../api/lineages.ts?raw';
import lineageWorkspaceSource from '../../api/_utils/lineageWorkspace.ts?raw';
import lineageContractSource from '../../src/contracts/lineage.js?raw';
import lineageStoreSource from '../../src/store/lineageStore.js?raw';
import workspaceContextRepairSource from '../../supabase/migrations/202607180005_repair_workspace_context_links.sql?raw';
import mixedWorkspaceRepairSource from '../../supabase/migrations/202607190001_repair_mixed_workspace_documents.sql?raw';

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
    expect(lineageApiSource).toMatch(/action === 'setContext'[\s\S]*collection\('lineageObjects'\)[\s\S]*ownsLineageObject[\s\S]*contextObjectRef\(db, userId, contextId\)[\s\S]*normalizedContextObject/);
    expect(lineageApiSource).toMatch(/action === 'clearContext'[\s\S]*workspaceBundle\(userId, nodeId\)[\s\S]*workspace_parent_required/);
    expect(`${lineageStoreSource}\n${lineageApiSource}`).not.toMatch(/ownershipKey|claimLocalNode|gardenProtectionFor|entitlement|gardenCopy/);
  });

  it('repairs legacy context object shape from the authenticated document path', () => {
    const repair = lineageWorkspaceSource.match(/export function repairableContextObject[\s\S]*?\n\}/)?.[0] || '';
    const normalize = lineageWorkspaceSource.match(/export function normalizedContextObject[\s\S]*?\n\}/)?.[0] || '';
    const workspaceBundle = lineageApiSource.match(/async function workspaceBundle[\s\S]*?(?=\n\nasync function workspaceContextMap)/)?.[0] || '';
    expect(repair).toMatch(/ownsContextObject\(contextObject, userId, contextId\)/);
    expect(repair).toMatch(/Boolean\(userId && contextId\)/);
    expect(repair).not.toMatch(/storedOwner|storedContext|Array\.isArray/);
    expect(normalize).toMatch(/typeof contextObject === 'object'[\s\S]*: \{\}/);
    expect(normalize).toMatch(/createContextObject\(\{[\s\S]*contextId,[\s\S]*ownerUserId: userId/);
    expect(lineageApiSource).toMatch(/action === 'saveContext'[\s\S]*normalizedContextObject\(objectDoc\.data\(\), hash, userId/);
    expect(lineageApiSource).toMatch(/action === 'saveNode'[\s\S]*normalizedContextObject\(selectedContextObject\.data\(\), selectedContextId, userId/);
    expect(lineageApiSource).toMatch(/action === 'prepareMint'[\s\S]*normalizedContextObject\(contextDoc\.data\(\), contextId, userId/);
    expect(lineageApiSource).toMatch(/action === 'acquireTon'[\s\S]*normalizedContextObject\(existingContext\.data\(\), contextId, userId/);
    expect(workspaceBundle).toMatch(/contextDoc\.exists && !ownsContextObject\(contextObject, userId, contextId\)/);
    expect(workspaceBundle).toMatch(/normalizedContextObject\(contextDoc\.data\(\), contextId, userId\)[\s\S]*await contextRef\.set\(repairedContextObject\)[\s\S]*contextObject = repairedContextObject[\s\S]*lineageOwnership/);
    expect(`${repair}\n${normalize}`).not.toMatch(/creatorId|createdByUserId|mintedByUserId|\/garden\/|entitlement|market/i);
  });

  it('materializes exact context objects before roots, relinks, and retained nodes use them', () => {
    const rootCommit = lineageStoreSource.match(/const commitRootDraft = async[\s\S]*?\n  \};/)?.[0] || '';
    const relink = lineageStoreSource.match(/const relinkContext = async[\s\S]*?\n  \};/)?.[0] || '';
    const retainedPersistence = lineageStoreSource.match(/const ensurePersisted = async[\s\S]*?\n  \};/)?.[0] || '';
    expect(rootCommit).toMatch(/const context = await persistContext\(contextSource/);
    expect(rootCommit).not.toMatch(/needsContextPersistence|draft-context-/);
    expect(relink).toMatch(/const context = await persistContext\(contextSource/);
    expect(relink).not.toMatch(/reusableContextId/);
    expect(retainedPersistence).toMatch(/await persistenceQueue\.catch\(\(\) => \{\}\)/);
    expect(retainedPersistence).toMatch(/const context = await persistContext\(node\.contextSource/);
    expect(retainedPersistence).not.toMatch(/if \(!\/\^\[0-9a-f\]\{64\}\$\/i\.test/);
  });

  it('repairs missing context objects only from explicit persisted workspace links', () => {
    expect(workspaceContextRepairSource).toMatch(/lineageObjects[\s\S]*selectedContextId[\s\S]*contextLinks[\s\S]*chainLinks/);
    expect(workspaceContextRepairSource).toMatch(/object ->> 'ownerUserId' = user_id[\s\S]*object ->> 'nodeId' = node_id/);
    expect(workspaceContextRepairSource).toMatch(/collection_path = 'chemicalContexts'[\s\S]*users\/%s\/contextObjects\/%s/);
    expect(workspaceContextRepairSource).toMatch(/on conflict \(path\) do nothing/);
    expect(workspaceContextRepairSource).not.toMatch(/creatorId|createdByUserId|mintedByUserId|\/garden\/|entitlement|market/i);
  });

  it('decodes only the proven mixed workspace tail shape under canonical path identity', () => {
    expect(mixedWorkspaceRepairSource).toMatch(/jsonb_array_length\(value\) <> 2[\s\S]*value -> 0[\s\S]*'object'[\s\S]*value -> 1[\s\S]*'string'/);
    expect(mixedWorkspaceRepairSource).toMatch(/tail <> jsonb_build_object\('updatedAt', tail -> 'updatedAt'\)[\s\S]*tail ->> 'updatedAt' !~ '\^\[0-9\]\+\$'/);
    expect(mixedWorkspaceRepairSource).toMatch(/return \(value -> 0\) \|\| tail/);
    expect(mixedWorkspaceRepairSource).toMatch(/contextObjects\/\[0-9a-f\]\{64\}/);
    expect(mixedWorkspaceRepairSource).toMatch(/canonical\.data ->> 'id' = mixed\.context_id[\s\S]*canonical\.data ->> 'hash' = mixed\.context_id/);
    expect(mixedWorkspaceRepairSource).toMatch(/workspace_object ->> 'ownerUserId' = mixed\.user_id[\s\S]*workspace_object ->> 'contextId' = mixed\.context_id/);
    expect(mixedWorkspaceRepairSource).toMatch(/lineageObjects\/\[\^\/\]\+/);
    expect(mixedWorkspaceRepairSource).toMatch(/canonical_node\.data ->> 'id' = mixed\.node_id/);
    expect(mixedWorkspaceRepairSource).toMatch(/workspace_object ->> 'ownerUserId' = mixed\.user_id[\s\S]*workspace_object ->> 'nodeId' = mixed\.node_id/);
    expect(mixedWorkspaceRepairSource).toMatch(/contextLinks'[\s\S]*context_link ->> 'contextId' = mixed\.workspace_object ->> 'selectedContextId'/);
    expect(mixedWorkspaceRepairSource).toMatch(/context_object\.data ->> 'ownerUserId' = mixed\.user_id[\s\S]*context_object\.data ->> 'contextId' = mixed\.workspace_object ->> 'selectedContextId'/);
    expect(mixedWorkspaceRepairSource).toMatch(/chain_link ->> 'compositionId' is distinct from format\([\s\S]*mixed\.node_id[\s\S]*chain_link ->> 'contextId'/);
    expect(mixedWorkspaceRepairSource).toMatch(/where document\.path = repairable\.path[\s\S]*jsonb_typeof\(document\.data\) = 'array'/);
    expect(mixedWorkspaceRepairSource).not.toMatch(/creatorId|createdByUserId|mintedByUserId|\/garden\/|entitlement|market/i);
  });

  it('deletes workspace subtrees even when broken local contexts cannot be persisted', () => {
    expect(lineageStoreSource).toMatch(/previewDeleteSubtree[\s\S]*await persistenceQueue\.catch\(\(\) => \{\}\)[\s\S]*try \{ await ensurePersisted\(candidate\.id\); \}[\s\S]*catch \{ failed\.push\(candidate\.id\); \}/);
    expect(lineageStoreSource).toMatch(/localDeletionPreview[\s\S]*localOnly: true/);
    expect(lineageStoreSource).toMatch(/serverToken: serverPreview\.token[\s\S]*token: `\$\{serverPreview\.token\}\|local:\$\{localPreview\.token\}`/);
    expect(lineageStoreSource).toMatch(/deleteLocalSubtree[\s\S]*preview\.localOnly[\s\S]*preview\.serverToken \|\| preview\.token[\s\S]*delete nodes\.value\[nodeId\]/);
    expect(lineageApiSource).toMatch(/workspaceLineageSubtree\(userId, nodeId\)[\s\S]*ownsLineageObject/);
    expect(lineageApiSource).toMatch(/freshObjects\.some\(\(doc\) => !doc\.exists \|\| !ownsLineageObject/);
  });
});
