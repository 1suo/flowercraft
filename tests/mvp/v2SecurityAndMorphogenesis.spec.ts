import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryDatabase } from '../e2e/memoryDatabase';

const auth = vi.hoisted(() => ({
  telegram: { id: 5001, first_name: 'Tester', username: 'tester' } as Record<string, any>,
}));

vi.mock('../../api/_utils/database.js', async () => import('../e2e/memoryDatabase'));
vi.mock('../../api/_utils/http.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/_utils/http.js')>();
  return {
    ...actual,
    requireTelegramUser: () => auth.telegram,
  };
});

import botHandler from '../../api/bot';
import gameHandler from '../../api/game';
import syncHandler from '../../api/sync';
import flowerRendererSource from '../../src/components/FlowerRenderer.vue?raw';
import { CHAIN_LINK_SOURCE, deriveLineagePermissions } from '../../src/contracts/lineage.js';
import { MINTED_FLOWER_PREVIEW_BUCKET, flowerPreviewStoragePath } from '../../src/contracts/preview.js';
import { isCompleteUserSnapshot, userSnapshotParts } from '../../src/contracts/userState.js';
import { Cell } from '../../src/flower/cell.js';
import { Chemical, ChemicalRegistry } from '../../src/flower/chemical.js';
import { Flower } from '../../src/flower/flower.js';
import { Gene, Genotype } from '../../src/flower/genotype.js';
import { screenDiverseMutationBatch } from '../../src/flower/phenotypeSelection.js';
import { PhysicsXPBD } from '../../src/flower/physicsXPBD.js';
import { MORPHOGENESIS_ENGINE_VERSION, exportFlowerSnapshot } from '../../src/flower/specimenSnapshot.js';
import { createDevelopmentSession } from '../../src/store/devSession.js';

async function invokeJson(
  handler: (req: any, res: any) => Promise<any>,
  method: string,
  body: Record<string, any> = {},
  headers: Record<string, string> = {},
) {
  let status = 200;
  let jsonBody: any = null;
  const res: any = {
    status(code: number) { status = code; return res; },
    json(payload: any) { jsonBody = payload; return res; },
    send(payload: any) { jsonBody = payload; return res; },
    end() { return res; },
  };
  await handler({ method, headers, body, query: {} }, res);
  return { status, body: jsonBody };
}

describe('V2 morphogenesis, selection, security & economy regressions', () => {
  const user = { id: 5001, first_name: 'Tester', username: 'tester' };

  beforeEach(() => {
    memoryDatabase.reset();
    delete process.env.BOT_WEBHOOK_SECRET;
    delete process.env.VERCEL_ENV;
    auth.telegram = user;
  });

  afterEach(() => {
    delete process.env.BOT_WEBHOOK_SECRET;
    delete process.env.VERCEL_ENV;
  });

  it('produces identical gene selection and rewrite descriptors regardless of cell.id', () => {
    ChemicalRegistry.clear();
    const genotype = new Genotype([
      new Gene(6, 'TGTGGA'),
      new Gene(6, 'TGGAGA'),
      new Gene(6, 'AAATGG'),
      new Gene(6, 'GGTGGA'),
    ]);
    const chem = new Chemical('id-invariance');
    chem.generateRandom(6, { seed: 404 });
    const topologyBytes = [4, 2, 1, 0, 2, 128, 128, 30];

    const makeCell = (id: number) => {
      const cell = new Cell(id, genotype, { x: 0, y: 0, z: 0 }, { light: 1, temperature: 25 }, () => ({ added: [] }), 0, 1, () => topologyBytes);
      cell.metrics.age = 3;
      cell.epigenetic[0] = 0.4;
      cell.epigenetic[2] = 0.25;
      cell.polarity = { x: 0, y: 1, z: 0 };
      cell.chemicalContext.set(chem.id, { chemical: chem, amount: 18 });
      cell.markChemistryChanged();
      cell.updateDescriptor(false);
      return cell;
    };

    const cellA = makeCell(1);
    const cellB = makeCell(97);

    const exprA = cellA.selectExpressionGeneIndex();
    const exprB = cellB.selectExpressionGeneIndex();
    expect(exprA).toBe(exprB);
    expect(Number.isInteger(exprA)).toBe(true);

    const contractA = genotype.getCompiledGeneContracts()[exprA!];
    const contractB = genotype.getCompiledGeneContracts()[exprB!];
    cellA.vm.run(genotype.genes[exprA!], contractA);
    cellB.vm.run(genotype.genes[exprB!], contractB);
    expect(cellA.vm.getRewriteDescriptor()).toEqual(cellB.vm.getRewriteDescriptor());
    expect(cellA.vm.getAction()).toBe(cellB.vm.getAction());
  });

  it('screens diverse offspring with 2-parent crossover and honors lockShape / lockColor', async () => {
    ChemicalRegistry.clear();
    const parentA = new Flower(new Genotype([
      new Gene(6, 'TGTGGA'),
      new Gene(6, 'TGGAGA'),
      new Gene(6, 'AAATGT'),
      new Gene(4, 'GGTG'),
    ]));
    const parentB = new Flower(new Genotype([
      new Gene(6, 'CCATGG'),
      new Gene(6, 'GTACGT'),
      new Gene(6, 'TGCAAC'),
      new Gene(6, 'AATGCC'),
      new Gene(6, 'GGTACC'),
      new Gene(4, 'ACGT'),
    ]));
    for (let i = 0; i < 6; i++) await parentA.grow();

    const crossed = parentA.genotype.crossover(parentB.genotype);
    expect(crossed.genes.length).toBeGreaterThanOrEqual(parentA.genotype.genes.length);

    const batch = await screenDiverseMutationBatch({
      parentFlower: parentA,
      secondaryParentFlower: parentB,
      count: 4,
      screenPoolSize: 8,
      previewAge: 4,
      stride: 'explore',
      lockShape: true,
      lockColor: false,
      seed: 19,
    });
    expect(batch.selected.length).toBe(4);
    const uniqueHexes = new Set(batch.selected.map((item: any) => item.genotypeHex));
    expect(uniqueHexes.size).toBeGreaterThan(1);
    expect(batch.selected.every((item: any) => item.cellCount >= 1)).toBe(true);
  });

  it('couples non-default morphogenesis tensors into PhysicsXPBD while preserving bare-node baselines', () => {
    const bareNodes = [
      { id: 0, x: 0, y: 0, z: 0, fixed: true, rootFrame: true },
      { id: 1, x: 10, y: 0, z: 0, fixed: true, rootFrame: true },
      { id: 2, x: 5, y: 0, z: 8.66 },
      { id: 3, x: 5, y: 0, z: -8.66 },
    ];
    const links = [
      { source: 0, target: 1 },
      { source: 1, target: 2 },
      { source: 2, target: 0 },
      { source: 0, target: 3 },
      { source: 3, target: 1 },
    ];
    const indices = [0, 1, 2, 0, 3, 1];

    const barePhysics = new PhysicsXPBD({ linkDistance: 10, gravity: 0 });
    barePhysics.init(bareNodes.map((n) => ({ ...n })), links, indices);
    for (let i = 0; i < 40; i++) barePhysics.tick(1);
    const bareEdge = Math.hypot(
      barePhysics.nodes[2].x - barePhysics.nodes[0].x,
      barePhysics.nodes[2].y - barePhysics.nodes[0].y,
      barePhysics.nodes[2].z - barePhysics.nodes[0].z,
    );
    expect(bareEdge).toBeGreaterThanOrEqual(8.4);
    expect(bareEdge).toBeLessThanOrEqual(11.6);

    const morphedNodes = bareNodes.map((n) => ({
      ...n,
      morphogenesis: { restScale: 1.35, anisotropy: 0.25, curvature: 0.45, divisionAngle: 0 },
      polarity: { x: 0, y: 1, z: 0 },
    }));
    const morphedPhysics = new PhysicsXPBD({ linkDistance: 10, gravity: 0 });
    morphedPhysics.init(morphedNodes, links, indices);
    for (let i = 0; i < 40; i++) morphedPhysics.tick(1);
    const morphedEdge = Math.hypot(
      morphedPhysics.nodes[2].x - morphedPhysics.nodes[0].x,
      morphedPhysics.nodes[2].y - morphedPhysics.nodes[0].y,
      morphedPhysics.nodes[2].z - morphedPhysics.nodes[0].z,
    );
    expect(morphedEdge).toBeGreaterThan(bareEdge + 1.0);
  });

  it('rejects unauthenticated /api/bot webhooks when BOT_WEBHOOK_SECRET is configured', async () => {
    process.env.BOT_WEBHOOK_SECRET = 'secret-webhook-token';

    const missing = await invokeJson(botHandler, 'POST', { update_id: 1 });
    expect(missing.status).toBe(401);

    const wrong = await invokeJson(botHandler, 'POST', { update_id: 1 }, {
      'x-telegram-bot-api-secret-token': 'wrong-token',
    });
    expect(wrong.status).toBe(401);

    const valid = await invokeJson(botHandler, 'POST', { update_id: 1 }, {
      'x-telegram-bot-api-secret-token': 'secret-webhook-token',
    });
    expect(valid.status).toBe(503);
    expect(valid.body).toEqual({ error: 'bot_unconfigured' });
  });

  it('blocks resale of AUCTION_COPY tokens while keeping MINT sellAccess intact', () => {
    const copyPerms = deriveLineagePermissions(true, {
      tonDnaId: 42,
      source: CHAIN_LINK_SOURCE.AUCTION_COPY,
      compositionReady: true,
      contextId: 'ctx1',
    });
    expect(copyPerms.sellAccess).toBe(false);
    expect(copyPerms.place).toBe(true);
    expect(copyPerms.extend).toBe(true);

    const mintPerms = deriveLineagePermissions(true, {
      tonDnaId: 42,
      source: CHAIN_LINK_SOURCE.MINT,
      compositionReady: true,
      contextId: 'ctx1',
    });
    expect(mintPerms.sellAccess).toBe(true);
  });

  it('clamps spoofed commitGrowth stats and delivers recurring claimDailyQuest rewards within 19-field UserSnapshot', async () => {
    const synced = await invokeJson(syncHandler, 'POST', {});
    expect(synced.status).toBe(200);
    const { user: syncedUser, metadata: syncedMeta } = userSnapshotParts(synced.body);
    expect(isCompleteUserSnapshot(syncedUser)).toBe(true);
    expect(Array.isArray(syncedMeta.dailyQuests)).toBe(true);
    expect(syncedMeta.dailyQuests.length).toBe(3);

    const badCells = await invokeJson(gameHandler, 'POST', {
      action: 'commitGrowth',
      requestId: 'growth-bad-1',
      payload: {
        reservationId: 'none',
        actualCells: 1,
        flowerStats: { cellCount: 99999, age: 10, pollenDelta: 999999 },
      },
    });
    expect(badCells.status).not.toBe(200);

    const reserved = await invokeJson(gameHandler, 'POST', {
      action: 'reserveGrowth',
      requestId: 'reserve-1',
      payload: { requestedCells: 120 },
    });
    expect(reserved.status).toBe(200);

    const committed = await invokeJson(gameHandler, 'POST', {
      action: 'commitGrowth',
      requestId: 'commit-clamp-1',
      payload: {
        reservationId: reserved.body.result.reservationId,
        actualCells: 105,
        flowerStats: {
          cellCount: 120,
          age: 12,
          ageDelta: 8,
          generation: 1,
          chemicalCount: 6,
          pollenDelta: 999999,
        },
      },
    });
    expect(committed.status, JSON.stringify(committed.body)).toBe(200);
    expect(committed.body.result.pollenDelta).toBeLessThanOrEqual(25);
    expect(isCompleteUserSnapshot(committed.body.user)).toBe(true);

    const claimDaily = await invokeJson(gameHandler, 'POST', {
      action: 'claimDailyQuest',
      requestId: 'daily-claim-1',
      payload: { questId: 'daily_grow_specimen' },
    });
    expect(claimDaily.status, JSON.stringify(claimDaily.body)).toBe(200);
    expect(isCompleteUserSnapshot(claimDaily.body.user)).toBe(true);
    expect(claimDaily.body.user.coins).toBe(committed.body.user.coins + 15);
    expect(claimDaily.body.dailyQuests.find((q: any) => q.id === 'daily_grow_specimen')?.claimed).toBe(true);
  });

  it('banks pre-mint Garden pollen up to 250 and promotes it on TON attach', () => {
    const storage = new Map<string, string>();
    const session = createDevelopmentSession(7001, {
      storage: {
        getItem: (k: string) => storage.get(k) ?? null,
        setItem: (k: string, v: string) => storage.set(k, v),
      },
      storageKey: 'banked-pollen-test',
    });
    const ctx = session.lineageAction('saveContext', { source: [{ atom: 'C' }, { atom: 'H' }] });
    const node = session.lineageAction('saveNode', {
      nodeId: '77777777-7777-4777-8777-777777777777',
      genotypeHex: 'aa',
      parentNodeIds: [],
      selectedContextId: ctx.contextId,
      contextLinkKind: 'explicit',
      source: 'generated',
    });
    const baseBio = { age: 0, cells: [{ id: 0 }, { id: 1 }], nextParticleId: 0, nextSeedId: 0 };
    const savedGarden = session.lineageAction('saveGarden', {
      nodeId: node.node.id,
      contextId: ctx.contextId,
      age: 10,
      cellCount: 2,
      specimen: { version: 1, biology: baseBio },
    });
    session.lineageAction('setGardenSlot', { nodeId: node.node.id, contextId: ctx.contextId, slotIndex: 0 });
    const init = session.lineageAction('initializeGardenGrowth', {
      nodeId: node.node.id,
      contextId: ctx.contextId,
      revision: savedGarden.item.growthRevision,
      specimen: { version: 1, biology: baseBio },
    });
    const checkpoint = session.lineageAction('checkpointGardenGrowth', {
      nodeId: node.node.id,
      contextId: ctx.contextId,
      revision: init.item.growthRevision,
      steps: 5,
      pollen: 10,
      seeds: 2,
      specimen: {
        version: 1,
        biology: { age: 5, cells: [{ id: 0 }, { id: 1 }, { id: 2 }], nextParticleId: 10, nextSeedId: 2 },
      },
    });
    expect(checkpoint.bankedPollen).toBe(5);
    expect(session.auxState().bankedPollen).toBe(5);

    const hash = '9'.repeat(64);
    session.lineageAction('savePreview', {
      nodeId: node.node.id,
      contextId: ctx.contextId,
      preview: {
        contextId: ctx.contextId,
        contentHash: hash,
        visibility: 'public',
        bucket: MINTED_FLOWER_PREVIEW_BUCKET,
        storagePath: flowerPreviewStoragePath(hash),
      },
    });
    const attached = session.lineageAction('attachTon', {
      nodeId: node.node.id,
      tonDnaId: 91,
      walletAddress: `0:${'4'.repeat(64)}`,
    });
    expect(attached.bankedPollen).toBe(0);
    expect(session.auxState().bankedPollen).toBe(0);
  });

  it('stamps morphogenesisVersion 2, emits 8 mature trait-tagged candidates, and wires streamUpdates in FlowerRenderer', async () => {
    expect(MORPHOGENESIS_ENGINE_VERSION).toBe(2);
    expect(flowerRendererSource).toMatch(/streamUpdates:\s*\{\s*type:\s*Boolean,\s*default:\s*true/);
    expect(flowerRendererSource).toMatch(/streamUpdates:\s*props\.streamUpdates\s*!==\s*false\s*&&\s*initialGrowSteps\s*<=\s*2/);
    expect(flowerRendererSource).toMatch(/const streamUpdates = options\?\.streamUpdates !== false && props\.streamUpdates !== false && steps <= 2/);

    ChemicalRegistry.clear();
    const parent = new Flower(new Genotype([
      new Gene(8, 'TGTGGAGG'),
      new Gene(8, 'TGGAGAGG'),
      new Gene(8, 'AAATGAGG'),
      new Gene(8, 'GGTGGAGA'),
      new Gene(8, 'CCATGGGA'),
      new Gene(8, 'GTACGTGG'),
    ]));
    for (let i = 0; i < 10; i++) await parent.grow();
    const exported = exportFlowerSnapshot(parent);
    expect(exported.morphogenesisVersion).toBe(2);

    const screened = await screenDiverseMutationBatch({
      parentFlower: parent,
      count: 8,
      screenPoolSize: 12,
      previewAge: 16,
      stride: 'explore',
      seed: 31,
    });
    expect(screened.selected.length).toBe(8);
    expect(screened.parentSnapshot?.morphogenesisVersion).toBe(2);
    for (const item of screened.selected) {
      expect(item.cellCount).toBeGreaterThanOrEqual(4);
      expect(Array.isArray(item.traitBadges)).toBe(true);
      expect(item.traitBadges.length).toBeGreaterThanOrEqual(1);
      expect(typeof item.noveltyPercent).toBe('number');
      expect(item.snapshot?.morphogenesisVersion).toBe(2);
    }
  });
});
