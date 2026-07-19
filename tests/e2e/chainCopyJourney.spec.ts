import { describe, expect, it } from 'vitest';
import { createDevelopmentSession } from '../../src/store/devSession';
import { MINTED_FLOWER_PREVIEW_BUCKET, flowerPreviewStoragePath } from '../../src/contracts/preview.js';

const STORAGE_KEY = 'chain-copy-journey';
const NODE_ID = '33333333-3333-4333-8333-333333333333';
const CHILD_ID = '44444444-4444-4444-8444-444444444444';
const WALLET = `0:${'2'.repeat(64)}`;

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  };
}

function publishPreview(session: any, nodeId: string, contextId: string) {
  const contentHash = '3'.repeat(64);
  session.lineageAction('savePreview', {
    nodeId,
    contextId,
    preview: {
      contextId,
      contentHash,
      visibility: 'public',
      bucket: MINTED_FLOWER_PREVIEW_BUCKET,
      storagePath: flowerPreviewStoragePath(contentHash),
    },
  });
}

describe('mint and acquisition customer journey', () => {
  it('keeps the minted original and materializes an acquired copy that can branch and enter Garden', () => {
    const storage = memoryStorage();
    const minter = createDevelopmentSession(1_000, { storage, storageKey: STORAGE_KEY });
    const first = minter.lineageAction('saveContext', { source: [{ atom: 'H' }] });
    const second = minter.lineageAction('saveContext', { source: [{ atom: 'O' }] });
    const retained = minter.lineageAction('saveNode', {
      nodeId: NODE_ID,
      genotypeHex: 'aa',
      parentNodeIds: [],
      selectedContextId: first.contextId,
      contextLinkKind: 'explicit',
      source: 'generated',
    });

    publishPreview(minter, NODE_ID, first.contextId);
    minter.lineageAction('attachTon', { nodeId: NODE_ID, tonDnaId: 17, walletAddress: WALLET });
    expect(minter.lineageAction('loadNode', { nodeId: NODE_ID }).node).toMatchObject({
      id: retained.node.id,
      canManage: true,
      canPlace: true,
      canMint: false,
      lineageObject: { origin: 'local-original' },
      ownership: { owned: true, minted: true },
    });

    minter.lineageAction('setContext', { nodeId: NODE_ID, contextId: second.contextId });
    expect(minter.lineageAction('loadNode', { nodeId: NODE_ID }).node).toMatchObject({
      selectedContextId: second.contextId,
      tonDnaId: null,
      canManage: true,
      canPlace: true,
      canMint: true,
      lineageObject: { origin: 'local-original' },
    });

    const persisted = JSON.parse(storage.getItem(STORAGE_KEY)!);
    persisted.lineageObjects = persisted.lineageObjects.filter(([nodeId]: [string]) => nodeId !== NODE_ID);
    persisted.contextObjects = [];
    persisted.garden = [];
    storage.setItem(STORAGE_KEY, JSON.stringify(persisted));

    const acquirer = createDevelopmentSession(2_000, { storage, storageKey: STORAGE_KEY });
    expect(acquirer.lineageAction('listUserLineages').nodes).toEqual([]);
    const acquired = acquirer.lineageAction('acquireTon', { nodeId: NODE_ID, tonDnaId: 17, walletAddress: WALLET });
    expect(acquired).toMatchObject({
      nodeId: NODE_ID,
      contextId: first.contextId,
      tonDnaId: 17,
      acquired: true,
      appCopyCreated: true,
    });
    expect(acquirer.lineageAction('loadNode', { nodeId: NODE_ID }).node).toMatchObject({
      canManage: true,
      canPlace: true,
      canMint: false,
      lineageObject: { origin: 'acquired-copy' },
      ownership: { owned: true, minted: true },
    });

    const child = acquirer.lineageAction('saveNode', {
      nodeId: CHILD_ID,
      genotypeHex: 'bb',
      parentNodeIds: [NODE_ID],
      primaryParentNodeId: NODE_ID,
      selectedContextId: first.contextId,
      contextLinkKind: 'inherited',
      source: 'mutation',
    });
    expect(child.node).toMatchObject({
      id: CHILD_ID,
      generation: 1,
      canManage: true,
      canPlace: true,
      lineageObject: { origin: 'local-original' },
    });

    acquirer.lineageAction('saveGarden', {
      nodeId: CHILD_ID,
      contextId: first.contextId,
      age: 2,
      specimen: { version: 1, biology: { age: 2, cells: [{}], graph: { edges: [] } } },
    });
    acquirer.lineageAction('setGardenSlot', { nodeId: CHILD_ID, contextId: first.contextId, slotIndex: 0 });
    expect(acquirer.lineageAction('listGarden').items).toMatchObject([{
      nodeId: CHILD_ID,
      contextId: first.contextId,
      slotIndex: 0,
      gardenAge: 0,
      targetAge: 2,
    }]);
  });
});
