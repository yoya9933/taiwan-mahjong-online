import { describe, expect, it } from 'vitest';
import { createHeuristicBot } from '../../src/ai';
import {
  applyAction,
  calculateShanten,
  createRound,
  projectViewForSeat,
  type PlayerAction,
  type PlayerView,
  type Seat,
  type TileId,
  type TileKind,
} from '../../src/engine';

function makeTileIds(kinds: TileKind[]): TileId[] {
  const used = new Map<TileKind, number>();
  return kinds.map((k) => {
    const c = used.get(k) ?? 0;
    used.set(k, c + 1);
    return k * 4 + c;
  });
}

describe('shanten calculator and heuristic AI', () => {
  it('computes exact shanten for winning (-1), tenpai (0), 1-shanten (1), and open hands', () => {
    const winning17 = makeTileIds([
      0, 1, 2, 3, 4, 5, 9, 10, 11, 13, 14, 15, 18, 19, 20, 26, 26,
    ]);
    expect(calculateShanten(winning17, 0)).toBe(-1);

    const tenpai16 = makeTileIds([
      0, 1, 2, 3, 4, 5, 9, 10, 11, 13, 14, 15, 19, 20, 26, 26,
    ]);
    expect(calculateShanten(tenpai16, 0)).toBe(0);

    const oneShanten16 = makeTileIds([
      0, 1, 2, 3, 4, 5, 9, 10, 11, 13, 14, 15, 19, 24, 26, 26,
    ]);
    expect(calculateShanten(oneShanten16, 0)).toBe(1);

    // 3 open melds -> 7 tiles in hand for tenpai
    const openTenpai7 = makeTileIds([0, 1, 2, 19, 20, 26, 26]);
    expect(calculateShanten(openTenpai7, 3)).toBe(0);
  });

  it('all 3 bot difficulties choose legal actions fast (< 20ms per decision)', () => {
    const { state } = createRound({ seed: 'ai-speed-test', dealer: 0 });
    for (const difficulty of ['easy', 'normal', 'hard'] as const) {
      const bot = createHeuristicBot(difficulty, 101);
      const view = projectViewForSeat(state, 0);
      const t0 = performance.now();
      const action = bot.chooseAction(view);
      const dt = performance.now() - t0;

      expect(action.seat).toBe(0);
      expect(dt).toBeLessThan(20);
    }
  });

  it('all difficulties fall back safely when self_action has no discard actions', () => {
    const { state } = createRound({ seed: 'ai-empty-discard-guard', dealer: 0 });
    const base = projectViewForSeat(state, 0);
    const fallbackAction: PlayerAction = { type: 'pass', seat: 0 };
    const view: PlayerView = {
      ...base,
      phase: 'self_action',
      turn: 0,
      legalActions: [fallbackAction],
    };

    for (const difficulty of ['easy', 'normal', 'hard'] as const) {
      const bot = createHeuristicBot(difficulty, 9);
      expect(bot.chooseAction(view)).toEqual(fallbackAction);
    }
  });

  it('easy AI considers exposed kongs in claim windows instead of always passing', () => {
    const { state } = createRound({ seed: 'ai-easy-kong-claim', dealer: 0 });
    const base = projectViewForSeat(state, 0);
    const kongAction: PlayerAction = { type: 'kong_exposed', seat: 0, tiles: [0, 1, 2] };
    const passAction: PlayerAction = { type: 'pass', seat: 0 };
    const view: PlayerView = {
      ...base,
      phase: 'claim_window',
      turn: 1,
      legalActions: [kongAction, passAction],
    };

    let choseKong = false;
    for (let seed = 1; seed <= 100; seed++) {
      const action = createHeuristicBot('easy', seed).chooseAction(view);
      expect(['kong_exposed', 'pass']).toContain(action.type);
      if (action.type === 'kong_exposed') {
        choseKong = true;
        break;
      }
    }
    expect(choseKong).toBe(true);
  });

  it('normal AI clearly outperforms easy AI across a 60-round benchmark', () => {
    const bots = [
      createHeuristicBot('normal', 1),
      createHeuristicBot('easy', 2),
      createHeuristicBot('easy', 3),
      createHeuristicBot('easy', 4),
    ];

    const wins = [0, 0, 0, 0];
    let draws = 0;

    for (let r = 0; r < 60; r++) {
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
        state = applyAction(state, action).state;
      }

      if (state.result?.winType === 'exhaustive_draw') {
        draws++;
      } else {
        for (const w of state.result?.winners ?? []) {
          wins[w]++;
        }
      }
    }

    const totalWins = wins[0] + wins[1] + wins[2] + wins[3];
    const easyAvg = (wins[1] + wins[2] + wins[3]) / 3;
    console.log('60-round AI benchmark (Seat 0 normal vs 3 easy):', { wins, draws, totalWins });

    expect(totalWins).toBeGreaterThan(10);
    expect(wins[0]).toBeGreaterThan(easyAvg);
  }, 60_000);
});
