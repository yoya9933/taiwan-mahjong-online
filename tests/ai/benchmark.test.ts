import { describe, expect, it } from 'vitest';
import { createHeuristicBot } from '../../src/ai';
import {
  applyAction,
  createRound,
  projectViewForSeat,
  type Seat,
} from '../../src/engine';

describe('hard AI multi-round benchmark', () => {
  it('outperforms 3 easy bots in win rate and deal-in rate across 100 deterministic rounds', () => {
    const bots = [
      createHeuristicBot('hard', 11),
      createHeuristicBot('easy', 2),
      createHeuristicBot('easy', 3),
      createHeuristicBot('easy', 4),
    ];

    const wins = [0, 0, 0, 0];
    const selfDraws = [0, 0, 0, 0];
    const dealIns = [0, 0, 0, 0];
    let draws = 0;
    let roundsCompleted = 0;
    let illegalActions = 0;

    for (let r = 0; r < 100; r++) {
      let { state } = createRound({
        seed: `bench-${r}`,
        dealer: (r % 4) as Seat,
      });

      while (state.phase !== 'round_over') {
        const seat =
          state.phase === 'self_action'
            ? state.turn
            : state.pendingClaim!.eligibleSeats.find(
                (s) => state.pendingClaim!.responses[s] === undefined,
              )!;
        const view = projectViewForSeat(state, seat);
        const action = bots[seat].chooseAction(view);
        try {
          state = applyAction(state, action).state;
        } catch {
          illegalActions++;
          break;
        }
      }

      if (state.phase !== 'round_over' || !state.result) continue;
      roundsCompleted++;
      if (state.result.winType === 'exhaustive_draw') {
        draws++;
        continue;
      }
      for (const w of state.result.winners) {
        wins[w]++;
        if (state.result.winType === 'self_draw') selfDraws[w]++;
      }
      if (
        (state.result.winType === 'discard' || state.result.winType === 'rob_kong') &&
        state.result.loser !== undefined
      ) {
        dealIns[state.result.loser]++;
      }
    }

    const hardSeat = 0;
    const easySeats = [1, 2, 3];
    const easyAvgWins = easySeats.reduce((s, seat) => s + wins[seat], 0) / 3;
    const easyAvgDealIns = easySeats.reduce((s, seat) => s + dealIns[seat], 0) / 3;
    const totalWins = wins[0] + wins[1] + wins[2] + wins[3];

    console.log('100-round hard benchmark (Seat 0 hard vs 3 easy):', {
      wins,
      draws,
      selfDraws,
      dealIns,
      totalWins,
      roundsCompleted,
      illegalActions,
    });

    expect(illegalActions).toBe(0);
    expect(roundsCompleted).toBe(100);
    expect(wins[hardSeat]).toBeGreaterThan(35);
    expect(wins[hardSeat]).toBeGreaterThan(easyAvgWins * 2);
    expect(dealIns[hardSeat]).toBeLessThan(easyAvgDealIns);
    expect(selfDraws[hardSeat]).toBeGreaterThan(0);
  }, 120_000);
});
