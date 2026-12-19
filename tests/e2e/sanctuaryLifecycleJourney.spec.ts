import crypto from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { v4 as uuidv4 } from 'uuid';
import { memoryDatabase } from './memoryDatabase.js';
import { BABYLON_AQUEDUCT_PRESETS, toCanonicalContextObject } from '../../src/flower/contextChemistry.js';
import { Genotype } from '../../src/flower/genotype.js';

vi.mock('../../api/_utils/database.js', async () => {
  const mod = await import('./memoryDatabase.js');
  return {
    db: mod.db,
    pingDatabase: async () => {},
  };
});

const TEST_BOT_TOKEN = '123456:TEST_EDENICA_BOT_TOKEN';

function signTelegramInitData(user: Record<string, any>) {
  const authDate = String(Math.floor(Date.now() / 1000));
  const userJson = JSON.stringify(user);
  const entries = [
    ['auth_date', authDate],
    ['user', userJson],
  ].sort(([a], [b]) => a.localeCompare(b));
  const dataCheckString = entries.map(([k, v]) => `${k}=${v}`).join('\n');
  const secret = crypto.createHmac('sha256', 'WebAppData').update(TEST_BOT_TOKEN).digest();
  const hash = crypto.createHmac('sha256', secret).update(dataCheckString).digest('hex');
  const params = new URLSearchParams({
    auth_date: authDate,
    user: userJson,
    hash,
  });
  return params.toString();
}

function mockRes() {
  const out: any = {
    statusCode: 200,
    headers: {},
    payload: null,
    setHeader(k: string, v: string) {
      this.headers[k] = v;
      return this;
    },
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(data: any) {
      this.payload = data;
      return this;
    },
  };
  return out;
}

describe('Edenica Modular Sanctuary & Lineage E2E API Journey', () => {
  beforeEach(() => {
    memoryDatabase.reset();
    process.env.BOT_TOKEN = TEST_BOT_TOKEN;
    process.env.APP_URL = 'https://edenica.vercel.app';
    process.env.TON_NETWORK = 'testnet';
  });

  it('authenticates Telegram session, persists 7x7 modular sanctuary state, saves & lists hg01 lineages, and issues TON proof challenges', async () => {
    const syncHandler = (await import('../../api/sync.js')).default;
    const lineagesHandler = (await import('../../api/lineages.js')).default;
    const proofHandler = (await import('../../api/tonconnect-proof.js')).default;

    const initData = signTelegramInitData({
      id: 777001,
      first_name: 'Amytis',
      username: 'queen_amytis',
    });
    const authHeader = { authorization: `Bearer ${initData}` };

    // 1. Sync initial session
    const syncRes = mockRes();
    await syncHandler({ method: 'POST', headers: authHeader, body: {} } as any, syncRes);
    expect(syncRes.statusCode).toBe(200);
    expect(syncRes.payload.user.username).toBe('queen_amytis');
    expect(syncRes.payload.sanctuary).toBeNull();

    // 2. Save Edenica Modular Sanctuary Snapshot & earn Flora/Amber progression
    const contextObj = toCanonicalContextObject(BABYLON_AQUEDUCT_PRESETS[0]);
    const saveSancRes = mockRes();
    await lineagesHandler(
      {
        method: 'POST',
        headers: authHeader,
        body: {
          action: 'saveSanctuary',
          sanctuary: {
            version: 'edenica-modular-1',
            season: 8,
            amberYield: 19.4,
            resources: { pollen: 210, stone: 390 },
            cjmProgress: { blocksBuilt: 2, labGrows: 1 },
            naturalSelectionEnabled: true,
            aqueductContext: contextObj,
            tiles: [{ index: 24, x: 3, z: 3, elevation: 3, blockType: 'shrine', facing: 1, unlocked: true }],
            specimens: [{ tileIndex: 25, nodeId: 'flw_crown', pinned: true }],
          },
        },
      } as any,
      saveSancRes,
    );
    expect(saveSancRes.statusCode).toBe(200);
    expect(saveSancRes.payload.user.amber).toBe(19);
    expect(saveSancRes.payload.sanctuary.version).toBe('edenica-modular-1');
    expect(saveSancRes.payload.sanctuary.revision).toBe(1);

    // 3. Save a prized hg01 Lineage + hg-chem-1 Aqueduct Context
    const nodeId = uuidv4();
    const genotypeHex = Genotype.createArchetype('star-lotus', 909).toHexString();
    const saveLinRes = mockRes();
    await lineagesHandler(
      {
        method: 'POST',
        headers: authHeader,
        body: {
          action: 'saveLineage',
          nodeId,
          name: 'Edenica Sun Lotus',
          genotypeHex,
          context: contextObj,
          generation: 3,
          parentNodeIds: [],
        },
      } as any,
      saveLinRes,
    );
    expect(saveLinRes.statusCode).toBe(200);
    expect(saveLinRes.payload.saved).toBe(true);
    expect(saveLinRes.payload.contextId).toMatch(/^[0-9a-f]{64}$/);

    // 4. List saved Lineages via GET /api/lineages
    const listRes = mockRes();
    await lineagesHandler({ method: 'GET', headers: authHeader } as any, listRes);
    expect(listRes.statusCode).toBe(200);
    expect(listRes.payload.lineages.length).toBe(1);
    expect(listRes.payload.lineages[0].id).toBe(nodeId);
    expect(listRes.payload.lineages[0].genotypeHex).toBe(genotypeHex);

    // 5. Request TonConnect cryptographic proof challenge
    const chalRes = mockRes();
    await proofHandler(
      {
        method: 'POST',
        headers: authHeader,
        body: { action: 'challenge' },
      } as any,
      chalRes,
    );
    expect(chalRes.statusCode).toBe(200);
    expect(typeof chalRes.payload.payload).toBe('string');
    expect(chalRes.payload.payload.length).toBeGreaterThan(16);

    // 6. Delete workspace lineage cleanly
    const delRes = mockRes();
    await lineagesHandler(
      {
        method: 'POST',
        headers: authHeader,
        body: { action: 'deleteLineage', nodeId },
      } as any,
      delRes,
    );
    expect(delRes.statusCode).toBe(200);
    expect(delRes.payload.deleted).toBe(true);

    // 7. Referral binding: one-time inviter/invitee Stone credit, self-referral & replay blocked
    const inviteeHeader = {
      authorization: `Bearer ${signTelegramInitData({ id: 777002, first_name: 'Nabu', username: 'nabu_gardener' })}`,
    };
    const selfRef = mockRes();
    await syncHandler({ method: 'POST', headers: authHeader, body: { startParam: 'ref_777001' } } as any, selfRef);
    expect(selfRef.statusCode).toBe(200);
    expect(selfRef.payload.user.invitedBy).toBeNull();

    const refBind = mockRes();
    await syncHandler({ method: 'POST', headers: inviteeHeader, body: { startParam: 'ref_777001' } } as any, refBind);
    expect(refBind.statusCode).toBe(200);
    expect(refBind.payload.user.invitedBy).toBe('777001');
    expect(refBind.payload.user.purchasedStone).toBe(25);

    const refReplay = mockRes();
    await syncHandler({ method: 'POST', headers: inviteeHeader, body: { startParam: 'ref_777001' } } as any, refReplay);
    expect(refReplay.statusCode).toBe(200);
    expect(refReplay.payload.user.purchasedStone).toBe(25);

    const inviterAfter = mockRes();
    await syncHandler({ method: 'POST', headers: authHeader, body: {} } as any, inviterAfter);
    expect(inviterAfter.payload.user.invitedCount).toBe(1);
    expect(inviterAfter.payload.user.purchasedStone).toBe(50);
  });
});
