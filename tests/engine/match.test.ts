import { describe, expect, it } from 'vitest';
import { createRound } from '../../src/engine';
import { emptyMatchStats, isMatchComplete, rankMatch, recordMatchRound } from '../../src/engine/match';

describe('finite match formats', () => {
  it('ends east/full only when the last dealer loses the relevant wind; free never ends', () => {
    const state = createRound({ seed: 'format', dealer: 3, prevailingWind: 0 }).state;
    state.phase = 'round_over';
    state.result = { winType: 'discard', winners: [1], loser: 3 };
    expect(isMatchComplete('east', state)).toBe(true);
    expect(isMatchComplete('full', state)).toBe(false);
    expect(isMatchComplete('free', state)).toBe(false);
    state.prevailingWind = 3;
    expect(isMatchComplete('full', state)).toBe(true);
    state.result.winners = [3];
    expect(isMatchComplete('full', state)).toBe(false);
    state.result = { winType: 'exhaustive_draw', winners: [] };
    expect(isMatchComplete('full', state)).toBe(false);
  });
  it('tracks multi-winner results without counting one deal-in twice', () => {
    const stats = recordMatchRound(emptyMatchStats(), {
      winType: 'discard', winners: [1,2].map(winnerSeat => ({
        winnerSeat: winnerSeat as 1 | 2, breakdown: { items: [], totalTai: 8, bestDecomposition: null }, paymentsFrom: [],
      })), netDeltas: [-2000,1000,1000,0],
    }, 0);
    expect(stats.map(s => s.wins)).toEqual([0,1,1,0]);
    expect(stats[0].dealIns).toBe(1);
    expect(stats[2].maxTai).toBe(8);
    expect(rankMatch([18000,21000,21000,20000], stats).map(r => r.seat)).toEqual([1,2,3,0]);
  });
});
