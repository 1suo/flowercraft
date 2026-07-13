import { describe, expect, it } from 'vitest';
import { ECONOMY, auctionMinimumBid, leagueForPollen, resourceLimits } from '../../api/_utils/economy';

describe('MVP economy', () => {
  it('uses the launch free and licensed limits', () => {
    expect(resourceLimits(false)).toEqual({ growthCells: 2_000, seeds: 10 });
    expect(resourceLimits(true)).toEqual({ growthCells: 20_000, seeds: 100 });
    expect(ECONOMY.licenseReferralCount).toBe(5);
  });

  it('requires the larger of ten coins and five percent for rebids', () => {
    expect(auctionMinimumBid(0, 25)).toBe(25);
    expect(auctionMinimumBid(100, 1)).toBe(110);
    expect(auctionMinimumBid(1_000, 1)).toBe(1_050);
  });

  it('maps exact league boundaries', () => {
    expect(leagueForPollen(499).id).toBe('sprout');
    expect(leagueForPollen(500).id).toBe('bud');
    expect(leagueForPollen(2_000).id).toBe('bloom');
    expect(leagueForPollen(10_000).id).toBe('eden');
  });
});
