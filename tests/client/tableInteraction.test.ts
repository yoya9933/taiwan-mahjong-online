import { describe, expect, it } from 'vitest';
import { createRound, projectViewForSeat, type PlayerView } from '../../src/engine';
import { DEFAULT_AUTO_PLAY, getAutoAction } from '../../src/client/autoPlay';
import { getNewDiscard } from '../../src/client/table/discardMotion';

function view(): PlayerView {
  return projectViewForSeat(createRound({ seed: 'table-interaction', dealer: 0 }).state, 0);
}

describe('optional automatic play', () => {
  it('defaults to manual play and only discards the drawn tile when enabled', () => {
    const v = view();
    const tile = v.hand[0];
    v.lastDrawnTile = tile;
    v.legalActions = [{ type: 'discard', seat: 0, tile }];
    expect(getAutoAction(v, DEFAULT_AUTO_PLAY)).toBeUndefined();
    expect(getAutoAction(v, { ...DEFAULT_AUTO_PLAY, drawDiscard: true })).toEqual(v.legalActions[0]);
    v.lastDrawnTile = null;
    expect(getAutoAction(v, { ...DEFAULT_AUTO_PLAY, drawDiscard: true })).toBeUndefined();
  });

  it('never bypasses a legal win with auto-pass or auto-discard', () => {
    const v = view();
    v.phase = 'claim_window';
    v.legalActions = [{ type: 'pass', seat: 0 }, { type: 'win_discard', seat: 0 }];
    expect(getAutoAction(v, { ...DEFAULT_AUTO_PLAY, pass: true })).toBeUndefined();
    expect(getAutoAction(v, { ...DEFAULT_AUTO_PLAY, pass: true, win: true })).toEqual(v.legalActions[1]);
    v.phase = 'self_action';
    v.legalActions = [{ type: 'discard', seat: 0, tile: v.hand[0] }, { type: 'win_self', seat: 0 }];
    v.lastDrawnTile = v.hand[0];
    expect(getAutoAction(v, { ...DEFAULT_AUTO_PLAY, drawDiscard: true })).toBeUndefined();
    expect(getAutoAction(v, { ...DEFAULT_AUTO_PLAY, win: true })).toEqual(v.legalActions[1]);
  });

  it('passes optional calls, but never invents a pass or discards during a kong decision', () => {
    const v = view();
    v.phase = 'claim_window';
    v.legalActions = [{ type: 'pung', seat: 0, tiles: [1, 2] }, { type: 'pass', seat: 0 }];
    expect(getAutoAction(v, { ...DEFAULT_AUTO_PLAY, pass: true })).toEqual(v.legalActions[1]);
    v.legalActions = [];
    expect(getAutoAction(v, { ...DEFAULT_AUTO_PLAY, pass: true })).toBeUndefined();
    v.phase = 'self_action';
    v.lastDrawnTile = v.hand[0];
    v.legalActions = [{ type: 'discard', seat: 0, tile: v.hand[0] }, { type: 'kong_added', seat: 0, tile: v.hand[0] }];
    expect(getAutoAction(v, { ...DEFAULT_AUTO_PLAY, drawDiscard: true })).toBeUndefined();
  });
});

describe('public discard animation', () => {
  it('animates just one appended discard, never an initial or unchanged view', () => {
    const before = view();
    const after = structuredClone(before);
    after.players[0].discards.push(before.hand[0]);
    expect(getNewDiscard(null, after)).toBeNull();
    expect(getNewDiscard(before, after)).toEqual({ seat: 0, tile: before.hand[0] });
    expect(getNewDiscard(after, after)).toBeNull();
    expect(getNewDiscard(after, before)).toBeNull();
  });

  it('ignores catch-up frames and finished rounds', () => {
    const before = view();
    const after = structuredClone(before);
    after.players[1].discards.push(0, 1);
    expect(getNewDiscard(before, after)).toBeNull();
    after.players[1].discards.pop();
    after.phase = 'round_over';
    expect(getNewDiscard(before, after)).toBeNull();
  });
});
