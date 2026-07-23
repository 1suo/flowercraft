import { describe, expect, it } from 'vitest';
import {
  ONBOARDING_TIP_IDS,
  normalizeOnboardingRecord,
  onboardingStage,
  projectOnboardingState,
} from '../../src/contracts/onboarding.js';
import gameSource from '../../api/game.ts?raw';
import eventsSource from '../../api/events.ts?raw';
import devSessionSource from '../../src/store/devSession.js?raw';
import storeSource from '../../src/store/index.js?raw';

describe('onboarding progression', () => {
  it('follows growth with three accepted generations and then Garden', () => {
    expect(onboardingStage({ maxAge: 0, acceptedGenerations: 0 })).toBe('grow');
    expect(onboardingStage({ maxAge: 10, acceptedGenerations: 0 })).toBe('mutate');
    expect(onboardingStage({ maxAge: 10, acceptedGenerations: 1 })).toBe('generation-2');
    expect(onboardingStage({ maxAge: 10, acceptedGenerations: 2 })).toBe('generation-3');
    expect(onboardingStage({ maxAge: 10, acceptedGenerations: 3 })).toBe('complete');
  });

  it('persists skip and dismiss while canonical completion wins', () => {
    const skipped = normalizeOnboardingRecord(
      { status: 'skipped', dismissedTipIds: ['grow-first', 'invalid'] },
      { maxAge: 0, acceptedGenerations: 0 },
      100,
    );
    expect(skipped).toEqual({
      version: 1,
      status: 'skipped',
      stage: 'grow',
      dismissedTipIds: ['grow-first'],
      completedAt: null,
    });
    expect(projectOnboardingState(skipped, { acceptedGenerations: 3 }, 200)).toEqual({
      version: 1,
      status: 'complete',
      stage: 'complete',
      dismissedTipIds: ['grow-first'],
      completedAt: 200,
    });
    expect(ONBOARDING_TIP_IDS).toContain('garden-next');
  });

  it('keeps server and development operations aligned', () => {
    for (const source of [gameSource, devSessionSource]) {
      expect(source).toMatch(/operation === 'skip'[\s\S]*operation === 'dismiss'[\s\S]*operation === 'replay'/);
      expect(source).toMatch(/normalizeOnboardingRecord/);
    }
  });

  it('records a bounded first-party funnel without blocking product actions', () => {
    expect(eventsSource).toMatch(/requireTelegramUser[\s\S]*PRODUCT_EVENTS[\s\S]*productEvents[\s\S]*tx\.create/);
    expect(eventsSource).toMatch(/Object\.entries[\s\S]*\.slice\(0, 12\)/);
    expect(storeSource).toMatch(/trackProductEvent[\s\S]*catch \{[\s\S]*return false/);
  });
});
