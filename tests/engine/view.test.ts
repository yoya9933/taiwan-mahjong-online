import { describe, expect, it } from 'vitest';
import { createRound, projectEventsForSeat, projectViewForSeat, type GameEvent } from '../../src/engine';

describe('private information projection', () => {
  it('reveals only the viewer claim eligibility, response and furiten', () => {
    const { state } = createRound({ seed: 'privacy' });
    state.phase = 'claim_window';
    state.pendingClaim = {
      kind: 'discard', fromSeat: 0, targetTile: 1, eligibleSeats: [1, 2],
      winEligibleSeats: [2], responses: { 2: { type: 'pass', seat: 2 } },
    };
    state.players[2].furitenUntilDraw = true;
    const viewer = projectViewForSeat(state, 1);
    expect(viewer.pendingClaim?.eligibleSeats).toEqual([1]);
    expect(viewer.pendingClaim?.respondedSeats).toEqual([]);
    expect(viewer.players[2].furitenUntilDraw).toBe(false);
    const owner = projectViewForSeat(state, 2);
    expect(owner.pendingClaim?.respondedSeats).toEqual([2]);
    expect(owner.players[2].furitenUntilDraw).toBe(true);
    expect(projectViewForSeat(state, 3).pendingClaim?.eligibleSeats).toEqual([]);
  });

  it('redacts opponent concealed kongs and passes without mutating engine events', () => {
    const events: GameEvent[] = [
      { type: 'meld_declared', seat: 1, kind: 'kong_concealed', tiles: [4, 5, 6, 7] },
      { type: 'player_passed', seat: 1 },
      { type: 'tile_drawn', seat: 1, fromTail: true },
    ];
    expect(projectEventsForSeat(events, 0)).toEqual([
      { type: 'meld_declared', seat: 1, kind: 'kong_concealed', tiles: [] },
      { type: 'tile_drawn', seat: 1, fromTail: true },
    ]);
    expect(projectEventsForSeat(events, 1)).toEqual(events);
    expect(projectEventsForSeat(events, 0, true)).toEqual(events);
    expect(events[0]).toMatchObject({ tiles: [4, 5, 6, 7] });
  });
});
