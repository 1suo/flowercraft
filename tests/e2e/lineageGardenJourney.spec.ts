import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { Genotype, Gene } from '../../src/flower/genotype.js';
import { compositionId } from '../../src/contracts/lineage.js';
import { memoryDatabase } from './memoryDatabase';

const auth = vi.hoisted(() => ({ userId: '1001' }));

vi.mock('../../api/_utils/database.js', async () => import('./memoryDatabase'));
vi.mock('../../api/_utils/http.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/_utils/http.js')>();
  return {
    ...actual,
    requireTelegramUser: () => ({ id: Number(auth.userId), first_name: 'Journey' }),
  };
});

import lineageHandler from '../../api/lineages';

const ROOT_ID = '11111111-1111-4111-8111-111111111111';
const CHILD_ID = '22222222-2222-4222-8222-222222222222';
const ROOT_GENOTYPE = new Genotype([new Gene(4, 'ATCG')]).toHexString();
const CHILD_GENOTYPE = new Genotype([new Gene(4, 'TAGC')]).toHexString();
const CHANGED_GENOTYPE = new Genotype([new Gene(4, 'GGGG')]).toHexString();

function contextSource(id: string, notation: string, atomType: number) {
  return [{
    amount: 1,
    quantity: 1,
    context: { version: 'fc-context-3', mode: 'manual', fluxRate: 0, matterBasis: 'atom-count-v1' },
    molecule: {
      id,
      name: id,
      notation,
      position: { x: 0, y: 0, z: 0 },
      nodes: [{ atomId: atomType, id: 0, type: atomType, charge: 0, x: 0, y: 0, z: 0, chirality: 0 }],
      edges: [],
    },
  }];
}

function specimen(genotypeHex: string, age: number) {
  return {
    version: 1,
    biology: {
      version: 1,
      genotypeHex,
      age,
      cells: [{ id: 0 }],
      graph: { edges: [] },
      molecules: {},
      nextParticleId: 0,
      nextSeedId: 0,
    },
  };
}

async function request(action: string, payload: Record<string, any> = {}, userId = '1001') {
  auth.userId = userId;
  let status = 0;
  let body: any = null;
  const response: any = {
    status(value: number) { status = value; return response; },
    json(value: any) { body = value; return value; },
  };
  await lineageHandler({
    method: 'POST',
    headers: { authorization: 'Bearer e2e' },
    body: { action, payload },
    query: {},
  } as any, response);
  return { status, body };
}

async function ok(action: string, payload: Record<string, any> = {}, userId = '1001') {
  const result = await request(action, payload, userId);
  expect(result.status, JSON.stringify(result.body)).toBe(200);
  return result.body;
}

async function createContext(id: string, notation: string, atomType: number) {
  return ok('saveContext', { source: contextSource(id, notation, atomType), name: id });
}

async function createRoot(contextId: string) {
  return ok('saveNode', {
    nodeId: ROOT_ID,
    genotypeHex: ROOT_GENOTYPE,
    parentNodeIds: [],
    selectedContextId: contextId,
    contextLinkKind: 'explicit',
    source: 'generated',
  });
}

describe('lineage and Garden customer journeys', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(2_000_000_000_000);
    memoryDatabase.reset();
    memoryDatabase.replace('users/1001', {
      id: '1001',
      telegramId: 1001,
      name: 'Journey',
      stateRevision: 0,
      coins: 500,
      gardenSpotCount: 1,
      createdAt: Date.now(),
      lastSync: Date.now(),
    });
  });

  afterEach(() => vi.useRealTimers());

  it('keeps local originals owned through inheritance and context relinking', async () => {
    const first = await createContext('hydrogen', 'H', 1);
    const second = await createContext('oxygen', 'O', 8);
    const root = await createRoot(first.contextId);
    const child = await ok('saveNode', {
      nodeId: CHILD_ID,
      genotypeHex: CHILD_GENOTYPE,
      parentNodeIds: [ROOT_ID],
      primaryParentNodeId: ROOT_ID,
      selectedContextId: first.contextId,
      contextLinkKind: 'inherited',
      source: 'mutation',
    });

    expect(root.node).toMatchObject({ id: ROOT_ID, canManage: true, canPlace: true });
    expect(root.node.ownership).toMatchObject({ owned: true, permissions: { view: true, changeContext: true } });
    expect(child.node).toMatchObject({ id: CHILD_ID, generation: 1, effectiveContextId: first.contextId });

    const relinked = await ok('setContext', { nodeId: ROOT_ID, contextId: second.contextId });
    expect(relinked.nodes.map((node: any) => node.id)).toEqual([ROOT_ID, CHILD_ID]);
    expect((await ok('loadNode', { nodeId: CHILD_ID })).node).toMatchObject({
      effectiveContextId: second.contextId,
      canManage: true,
      canPlace: true,
    });
    expect(memoryDatabase.read(`lineageNodes/${ROOT_ID}`).genotypeHex).toBe(ROOT_GENOTYPE);

    const immutableReplay = await request('saveNode', {
      nodeId: ROOT_ID,
      genotypeHex: CHANGED_GENOTYPE,
      parentNodeIds: [],
      selectedContextId: second.contextId,
      contextLinkKind: 'explicit',
    });
    expect(immutableReplay).toMatchObject({ status: 409, body: { error: 'immutable_genotype_conflict' } });

    expect((await ok('listUserLineages', {}, '2002')).nodes).toEqual([]);
    const foreignLoad = await request('loadNode', { nodeId: ROOT_ID }, '2002');
    expect(foreignLoad).toMatchObject({ status: 403, body: { error: 'workspace_object_required' } });
  });

  it('places, grows, reloads, repairs, and removes one exact Garden composition', async () => {
    const first = await createContext('garden-hydrogen', 'H', 1);
    const second = await createContext('garden-oxygen', 'O', 8);
    await createRoot(first.contextId);

    const saved = await ok('saveGarden', {
      nodeId: ROOT_ID,
      contextId: first.contextId,
      age: 3,
      cellCount: 1,
      specimen: specimen(ROOT_GENOTYPE, 3),
    });
    expect(saved.item).toMatchObject({
      nodeId: ROOT_ID,
      contextId: first.contextId,
      compositionId: compositionId(ROOT_ID, first.contextId),
      targetAge: 3,
      gardenAge: 0,
      growthInitialized: false,
    });

    expect((await ok('listGarden')).spotCount).toBe(1);
    expect(await ok('buyGardenSpot')).toMatchObject({ spotCount: 2, coins: 400 });
    const placed = await ok('setGardenSlot', { nodeId: ROOT_ID, contextId: first.contextId, slotIndex: 1 });
    expect(placed).toMatchObject({ slotIndex: 1, placementRevision: 1 });

    const initialized = await ok('initializeGardenGrowth', {
      nodeId: ROOT_ID,
      contextId: first.contextId,
      revision: saved.item.growthRevision,
      specimen: specimen(ROOT_GENOTYPE, 0),
    });
    expect(initialized.item).toMatchObject({ gardenAge: 0, targetAge: 3, growthInitialized: true });

    vi.setSystemTime(Date.now() + 60_000);
    const grown = await ok('checkpointGardenGrowth', {
      nodeId: ROOT_ID,
      contextId: first.contextId,
      revision: initialized.item.growthRevision,
      steps: 1,
      pollen: 0,
      seeds: 0,
      specimen: specimen(ROOT_GENOTYPE, 1),
    });
    expect(grown.item).toMatchObject({ gardenAge: 1, targetAge: 3, slotIndex: 1 });

    const extended = await ok('saveGarden', {
      nodeId: ROOT_ID,
      contextId: first.contextId,
      age: 8,
      cellCount: 1,
      specimen: specimen(ROOT_GENOTYPE, 8),
    });
    expect(extended.item).toMatchObject({
      gardenAge: 1,
      targetAge: 8,
      growthInitialized: true,
      growthRevision: grown.item.growthRevision,
      slotIndex: 1,
    });

    const staleTarget = await ok('saveGarden', {
      nodeId: ROOT_ID,
      contextId: first.contextId,
      age: 4,
      cellCount: 1,
      specimen: specimen(ROOT_GENOTYPE, 4),
    });
    expect(staleTarget.item).toMatchObject({
      gardenAge: 1,
      targetAge: 8,
      growthRevision: grown.item.growthRevision,
      targetSpecimen: { biology: { age: 8 } },
    });

    await ok('setContext', { nodeId: ROOT_ID, contextId: second.contextId });
    expect((await ok('listGarden')).items[0]).toMatchObject({ contextId: first.contextId, gardenAge: 1 });

    const nodePath = `lineageNodes/${ROOT_ID}`;
    memoryDatabase.replace(nodePath, {
      ...memoryDatabase.read(nodePath),
      effectiveContextId: first.contextId,
    });
    const gardenPath = `users/1001/garden/${ROOT_ID}`;
    const legacy = memoryDatabase.read(gardenPath);
    delete legacy.contextId;
    delete legacy.compositionId;
    legacy.bakedMesh = { positions: [0, 0, 0] };
    legacy.specimen = { relaxation: { topology: 'legacy', nodes: [] } };
    memoryDatabase.replace(gardenPath, legacy);

    const repaired = await ok('listGarden');
    expect(repaired.items[0]).toMatchObject({
      nodeId: ROOT_ID,
      contextId: first.contextId,
      compositionId: compositionId(ROOT_ID, first.contextId),
      gardenAge: 1,
    });
    expect(memoryDatabase.read(gardenPath)).toMatchObject({
      contextId: first.contextId,
      compositionId: compositionId(ROOT_ID, first.contextId),
    });
    expect(memoryDatabase.read(gardenPath)).not.toHaveProperty('bakedMesh');
    expect(memoryDatabase.read(gardenPath)).not.toHaveProperty('specimen');

    const cachedLegacy = memoryDatabase.read(gardenPath);
    delete cachedLegacy.contextId;
    delete cachedLegacy.compositionId;
    memoryDatabase.replace(gardenPath, cachedLegacy);

    const wrongComposition = await request('resetGardenPlacement', {
      nodeId: ROOT_ID,
      contextId: second.contextId,
      revision: grown.item.growthRevision,
      specimen: specimen(ROOT_GENOTYPE, 0),
    });
    expect(wrongComposition).toMatchObject({ status: 409, body: { error: 'garden_composition_changed' } });

    const staleRemoval = await request('resetGardenPlacement', {
      nodeId: ROOT_ID,
      contextId: first.contextId,
      revision: grown.item.growthRevision - 1,
      specimen: specimen(ROOT_GENOTYPE, 0),
    });
    expect(staleRemoval).toMatchObject({ status: 409, body: { error: 'garden_revision_conflict' } });

    const removed = await ok('resetGardenPlacement', {
      nodeId: ROOT_ID,
      contextId: first.contextId,
      revision: grown.item.growthRevision,
      specimen: { version: 1, biology: { version: 1, age: 99, cells: [], graph: { edges: [] } } },
    });
    expect(removed.item).toMatchObject({
      contextId: first.contextId,
      compositionId: compositionId(ROOT_ID, first.contextId),
      slotIndex: null,
      gardenAge: 0,
      targetAge: 8,
      growthInitialized: true,
      pendingPollen: 0,
      pendingSeeds: 0,
    });
    expect(removed.item.gardenSpecimen.biology).toMatchObject({
      genotypeHex: ROOT_GENOTYPE,
      age: 0,
      cells: [{ id: 0 }],
    });

    const reloaded = await ok('listGarden');
    expect(reloaded).toMatchObject({ spotCount: 2, items: [{ slotIndex: null, gardenAge: 0, targetAge: 8 }] });
    expect((await ok('loadNode', { nodeId: ROOT_ID })).node).toMatchObject({
      selectedContextId: second.contextId,
      canManage: true,
      canPlace: true,
    });
  });
});
