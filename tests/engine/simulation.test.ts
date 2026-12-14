import { describe, expect, it } from 'vitest';
import {
  applyAction,
  createRound,
  getLegalActions,
  TOTAL_TILE_COUNT,
  type PlayerAction,
  type RoundState,
  type Seat,
} from '../../src/engine';

function nextXorShift(x: number): number {
  let v = x | 0;
  v ^= v << 13;
  v ^= v >>> 17;
  v ^= v << 5;
  return v >>> 0;
}

function assertTileConservation(state: RoundState): void {
  const seen = new Set<number>();
  let total = 0;

  for (let i = state.wallHead; i <= state.wallTail; i++) {
    seen.add(state.wall[i]);
    total++;
  }
  for (const p of state.players) {
    for (const t of p.hand) {
      seen.add(t);
      total++;
    }
    for (const f of p.flowers) {
      seen.add(f);
      total++;
    }
    for (const d of p.discards) {
      seen.add(d);
      total++;
    }
    for (const m of p.melds) {
      for (const t of m.tiles) {
        seen.add(t);
        total++;
      }
    }
  }
  if (state.pendingClaim?.kind === 'rob_kong') {
    seen.add(state.pendingClaim.targetTile);
    total++;
  }
  if (
    (state.result?.winType === 'discard' || state.result?.winType === 'rob_kong') &&
    state.result.winningTile !== undefined
  ) {
    seen.add(state.result.winningTile);
    total++;
  }

  if (total !== TOTAL_TILE_COUNT || seen.size !== TOTAL_TILE_COUNT) {
    throw new Error(`Tile conservation failed: total=${total}, unique=${seen.size}, seed=${state.rngSeed}`);
  }
}

describe('10,000-round simulation and deterministic replay', () => {
  it('completes 10,000 random-legal-action rounds with 0 errors and full tile conservation', () => {
    let rng = 20261214;
    const stats = {
      self_draw: 0,
      discard: 0,
      rob_kong: 0,
      eight_flowers: 0,
      exhaustive_draw: 0,
    };

    for (let r = 0; r < 10_000; r++) {
      let { state } = createRound({
        seed: `sim-${r}`,
        dealer: (r % 4) as Seat,
      });

      assertTileConservation(state);
      let steps = 0;
      while (state.phase !== 'round_over') {
        steps++;
        if (steps > 400) {
          throw new Error(`Round ${r} exceeded 400 actions without terminating`);
        }

        if (state.phase === 'self_action') {
          const actions = getLegalActions(state, state.turn);
          const win = actions.find((a) => a.type === 'win_self');
          let chosen: PlayerAction;
          if (win) {
            chosen = win;
          } else {
            rng = nextXorShift(rng);
            chosen = actions[rng % actions.length];
          }
          state = applyAction(state, chosen).state;
        } else if (state.phase === 'claim_window' && state.pendingClaim) {
          const seat = state.pendingClaim.eligibleSeats.find(
            (s) => state.pendingClaim!.responses[s] === undefined,
          )!;
          const actions = getLegalActions(state, seat);
          const win = actions.find((a) => a.type === 'win_discard');
          let chosen: PlayerAction;
          if (win) {
            chosen = win;
          } else {
            rng = nextXorShift(rng);
            chosen = actions[rng % actions.length];
          }
          state = applyAction(state, chosen).state;
        }
        assertTileConservation(state);
      }

      expect(state.result).not.toBeNull();
      stats[state.result!.winType]++;
      assertTileConservation(state);
    }

    const totalFinished =
      stats.self_draw +
      stats.discard +
      stats.rob_kong +
      stats.eight_flowers +
      stats.exhaustive_draw;
    console.log('10,000-round simulation stats:', stats);
    expect(totalFinished).toBe(10_000);
  }, 120_000);

  it('replays a round deterministically from seed + actionLog', () => {
    let { state } = createRound({ seed: 'replay-check-seed', dealer: 2 });
    let rng = 123456789;
    while (state.phase !== 'round_over') {
      const seat =
        state.phase === 'self_action'
          ? state.turn
          : state.pendingClaim!.eligibleSeats.find(
              (s) => state.pendingClaim!.responses[s] === undefined,
            )!;
      const actions = getLegalActions(state, seat);
      rng = nextXorShift(rng);
      state = applyAction(state, actions[rng % actions.length]).state;
    }

    let replayed = createRound({ seed: 'replay-check-seed', dealer: 2 }).state;
    for (const action of state.actionLog) {
      replayed = applyAction(replayed, action).state;
    }
    expect(replayed.result).toEqual(state.result);
    expect(replayed.players).toEqual(state.players);
  });
});
