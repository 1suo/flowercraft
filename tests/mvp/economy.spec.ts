import { describe, expect, it } from 'vitest';
import { ECONOMY, auctionMinimumBid, leagueForPoints, resourceLimits } from '../../api/_utils/economy';

describe('MVP economy', () => {
  it('uses the launch free and premium limits', () => {
    expect(resourceLimits(false)).toEqual({ growthCells: 2_000, seeds: 10 });
    expect(resourceLimits(true)).toEqual({ growthCells: 20_000, seeds: 100 });
    expect(ECONOMY.premiumReferralCount).toBe(5);
  });

  it('requires the larger of ten coins and five percent for rebids', () => {
    expect(auctionMinimumBid(0, 25)).toBe(25);
    expect(auctionMinimumBid(100, 1)).toBe(110);
    expect(auctionMinimumBid(1_000, 1)).toBe(1_050);
  });

  it('maps exact league boundaries', () => {
    expect(leagueForPoints(499).id).toBe('sprout');
    expect(leagueForPoints(500).id).toBe('bud');
    expect(leagueForPoints(2_000).id).toBe('bloom');
    expect(leagueForPoints(10_000).id).toBe('eden');
  });
});
