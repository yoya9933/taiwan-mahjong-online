import { expect, it } from 'vitest';
import { computeTenpaiHints } from '../../src/client/tenpaiHints';
import { createRound, projectViewForSeat } from '../../src/engine';

it.each([0, 1, 2, 3] as const)('uses only visible copies and own melds at seat %i', (seat) => {
  const { state } = createRound({ seed: 'hints', dealer: seat });
  const me = state.players[seat];
  me.hand = [0, 4];
  me.melds = [
    { kind: 'pung', tiles: [1, 2, 3] },
    ...[9, 12, 18, 21].map((k) => ({ kind: 'chow' as const, tiles: [4 * k, 4 * k + 4, 4 * k + 8] })),
  ];
  const opponent = state.players[(seat + 1) % 4];
  opponent.discards = [5, 6];
  opponent.hand = [7];
  const hints = computeTenpaiHints(projectViewForSeat(state, seat));
  expect(hints.get(0)).toEqual([{ kind: 1, remaining: 1 }]);
  expect(hints.has(4)).toBe(false);
  expect(computeTenpaiHints(projectViewForSeat(state, opponent.seat)).size).toBe(0);
});
