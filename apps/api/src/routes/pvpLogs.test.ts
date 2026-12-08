import { describe, expect, it } from 'vitest';
import { aggregateCommunityMeta } from './pvpLogs.js';

describe('aggregateCommunityMeta', () => {
  it('computes usage %, raw winrate, lead count & Bayesian-smoothed score (small samples stay humble)', () => {
    const rows = [
      // 1 lucky win for a spice pick
      { teamA: ['spinda', 'azumarill'], teamB: ['medicham', 'skarmory'], winner: 0 },
      // 10 straight wins for a dominant staple
      ...Array.from({ length: 10 }, () => ({ teamA: ['azumarill', 'skarmory'], teamB: ['medicham', 'lanturn'], winner: 0 })),
      // 1 draw
      { teamA: ['lanturn'], teamB: ['medicham'], winner: null },
    ];
    const agg = aggregateCommunityMeta(rows);
    expect(agg.totalGames).toBe(12);
    const azu = agg.species.find((s) => s.speciesId === 'azumarill')!;
    const spinda = agg.species.find((s) => s.speciesId === 'spinda')!;
    expect(azu.wins).toBe(11);
    expect(azu.leadGames).toBe(10);
    expect(spinda.winRatePct).toBe(100);
    // Laplace prior pulls 1-0 spinda well below 11-0 azumarill!
    expect(azu.smoothedWinPct).toBeGreaterThan(spinda.smoothedWinPct);
    expect(agg.species[0]!.speciesId).toBe('azumarill');
  });
});
