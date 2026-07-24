import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { memoryDatabase } from './memoryDatabase';

const auth = vi.hoisted(() => ({
  telegram: { id: 1001, first_name: 'Inviter', username: 'inviter' } as Record<string, any>,
}));

vi.mock('../../api/_utils/database.js', async () => import('./memoryDatabase'));
vi.mock('../../api/_utils/http.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/_utils/http.js')>();
  return {
    ...actual,
    requireTelegramUser: () => auth.telegram,
  };
});

import gameHandler from '../../api/game';
import syncHandler from '../../api/sync';

async function request(
  handler: typeof gameHandler | typeof syncHandler,
  telegram: Record<string, any>,
  body: Record<string, any>,
) {
  auth.telegram = telegram;
  let status = 0;
  let responseBody: any = null;
  const response: any = {
    status(value: number) { status = value; return response; },
    json(value: any) { responseBody = value; return value; },
  };
  await handler({
    method: 'POST',
    headers: { authorization: 'Bearer e2e' },
    body,
    query: {},
  } as any, response);
  return { status, body: responseBody };
}

async function sync(telegram: Record<string, any>, referralCode = '') {
  const result = await request(syncHandler, telegram, { referralCode });
  expect(result.status, JSON.stringify(result.body)).toBe(200);
  return result.body;
}

async function game(telegram: Record<string, any>, action: string, requestId: string, payload = {}) {
  const result = await request(gameHandler, telegram, { action, requestId, payload });
  expect(result.status, JSON.stringify(result.body)).toBe(200);
  return result.body;
}

describe('referral and task reliability journeys', () => {
  const inviter = { id: 1001, first_name: 'Inviter', username: 'inviter' };
  const invitee = { id: 2002, first_name: 'Invitee', username: 'invitee' };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.UTC(2026, 6, 24, 12));
    memoryDatabase.reset();
    process.env.BOT_USERNAME = 'edenica_test_bot';
  });

  afterEach(() => {
    vi.useRealTimers();
    delete process.env.BOT_USERNAME;
  });

  it('binds, lists, and late-qualifies a direct referral exactly once', async () => {
    const inviterSession = await sync(inviter);
    const joined = await sync(invitee, inviterSession.referral.code);
    expect(joined.referral.referredBy).toBe(String(inviter.id));

    const refreshed = await sync(inviter);
    expect(refreshed.referral).toMatchObject({ count: 1, qualifiedCount: 0 });
    expect(refreshed.referralInvites).toEqual([
      expect.objectContaining({
        id: String(invitee.id),
        name: 'invitee',
        username: 'invitee',
        acceptedGenerations: 0,
        qualified: false,
      }),
    ]);

    const inviteeRecord = memoryDatabase.read(`users/${invitee.id}`);
    memoryDatabase.replace(`users/${invitee.id}`, {
      ...inviteeRecord,
      acceptedGenerations: 10,
      taskProgress: { ...inviteeRecord.taskProgress, acceptedGenerations: 10 },
      seeds: { ...inviteeRecord.seeds, used: 0 },
    });

    await game(invitee, 'acceptMutation', 'late-referral-qualification-1');
    expect(memoryDatabase.read(`users/${inviter.id}`)).toMatchObject({ qualifiedReferralCount: 1 });
    expect(memoryDatabase.read(`users/${inviter.id}/notifications/referral-qualified-${invitee.id}`)).toBeTruthy();

    await game(invitee, 'acceptMutation', 'late-referral-qualification-2');
    expect(memoryDatabase.read(`users/${inviter.id}`)).toMatchObject({ qualifiedReferralCount: 1 });
  });

  it('persists growth task metrics through replay and claims only the displayed task', async () => {
    const grower = { id: 3003, first_name: 'Grower', username: 'grower' };
    await sync(grower);

    const reserved = await game(grower, 'reserveGrowth', 'growth-reservation-1', { requestedCells: 120 });
    const committed = await game(grower, 'commitGrowth', `commit-${reserved.result.reservationId}`, {
      reservationId: reserved.result.reservationId,
      actualCells: 100,
      age: 10,
      cellCount: 100,
    });
    expect(committed.user.task.current).toMatchObject({
      id: 'age-10',
      progress: 10,
      claimable: true,
    });

    const replayed = await game(grower, 'commitGrowth', `commit-${reserved.result.reservationId}`, {
      reservationId: reserved.result.reservationId,
      actualCells: 100,
      age: 10,
      cellCount: 100,
    });
    expect(replayed.user.growth.used).toBe(100);
    expect(replayed.user.task.current).toMatchObject({ id: 'age-10', progress: 10, claimable: true });

    const refreshed = await sync(grower);
    expect(refreshed.task.current).toMatchObject({ id: 'age-10', progress: 10, claimable: true });

    const claimed = await game(grower, 'claimTask', 'claim-age-10', { taskId: 'age-10' });
    expect(claimed.user.task.current).toMatchObject({ id: 'accept-1', progress: 0, claimable: false });
    expect(claimed.result).toMatchObject({ taskId: 'age-10', rewardCoins: 25 });
  });

  it('repairs qualified referral counters and markers without a later double count', async () => {
    const inviterSession = await sync(inviter);
    await sync(invitee, inviterSession.referral.code);
    const inviteeRecord = memoryDatabase.read(`users/${invitee.id}`);
    memoryDatabase.replace(`users/${invitee.id}`, {
      ...inviteeRecord,
      acceptedGenerations: 10,
      taskProgress: { ...inviteeRecord.taskProgress, acceptedGenerations: 10 },
      seeds: { ...inviteeRecord.seeds, used: 0 },
    });

    const repaired = await sync(inviter);
    expect(repaired.referral).toMatchObject({ count: 1, qualifiedCount: 1 });
    expect(memoryDatabase.read(`users/${inviter.id}/notifications/referral-qualified-${invitee.id}`)).toBeTruthy();

    await game(invitee, 'acceptMutation', 'qualified-after-repair');
    expect(memoryDatabase.read(`users/${inviter.id}`)).toMatchObject({ qualifiedReferralCount: 1 });
  });
});
