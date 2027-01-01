import { describe, expect, it } from 'vitest';
import {
  applyAction,
  calculateShanten,
  canWinHand,
  createRound,
  drawableRemaining,
  getLegalActions,
  getWaitingTiles,
  isFlower,
  projectViewForSeat,
  resolveClaimTimeout,
  resolveClaimResponses,
  settleRound,
  STANDARD_TW16_CONFIG,
  tileKindOf,
  TOTAL_TILE_COUNT,
  type RoundState,
  type Seat,
  type TileId,
  type TileKind,
} from '../../src/engine';

function collectAllAccountedTiles(state: RoundState): TileId[] {
  const ids: TileId[] = [];
  for (let i = state.wallHead; i <= state.wallTail; i++) {
    ids.push(state.wall[i]);
  }
  for (const p of state.players) {
    ids.push(...p.hand, ...p.flowers, ...p.discards);
    for (const m of p.melds) {
      ids.push(...m.tiles);
    }
  }
  if (state.pendingClaim?.kind === 'rob_kong') {
    ids.push(state.pendingClaim.targetTile);
  }
  if (
    (state.result?.winType === 'discard' || state.result?.winType === 'rob_kong') &&
    state.result.winningTile !== undefined
  ) {
    ids.push(state.result.winningTile);
  }
  return ids;
}

function makeControlledState(hands: [TileKind[], TileKind[], TileKind[], TileKind[]]): RoundState {
  const used = new Map<TileKind, number>();
  const alloc = (kind: TileKind): TileId => {
    if (kind >= 34) return 136 + (kind - 34);
    const c = used.get(kind) ?? 0;
    if (c >= 4) throw new Error(`Exhausted kind ${kind}`);
    used.set(kind, c + 1);
    return kind * 4 + c;
  };

  const seatHands = hands.map((list) => list.map(alloc)) as [
    TileId[],
    TileId[],
    TileId[],
    TileId[],
  ];
  const usedSet = new Set<TileId>(seatHands.flat());
  const remaining: TileId[] = [];
  for (let id = 0; id < TOTAL_TILE_COUNT; id++) {
    if (!usedSet.has(id)) remaining.push(id);
  }

  return {
    wall: remaining,
    wallHead: 0,
    wallTail: remaining.length - 1,
    dealer: 0,
    dealerStreak: 0,
    prevailingWind: 0,
    turn: 0,
    phase: 'self_action',
    players: [
      { seat: 0, hand: seatHands[0], melds: [], flowers: [], discards: [], furitenUntilDraw: false },
      { seat: 1, hand: seatHands[1], melds: [], flowers: [], discards: [], furitenUntilDraw: false },
      { seat: 2, hand: seatHands[2], melds: [], flowers: [], discards: [], furitenUntilDraw: false },
      { seat: 3, hand: seatHands[3], melds: [], flowers: [], discards: [], furitenUntilDraw: false },
    ],
    pendingClaim: null,
    lastDrawnTile: seatHands[0][seatHands[0].length - 1] ?? null,
    lastDrawWasKongReplacement: false,
    result: null,
    config: { ...STANDARD_TW16_CONFIG },
    rngSeed: 'controlled-test',
    actionLog: [],
  };
}

describe('reducer and Taiwan 16-tile rules', () => {
  it.each([0, 1, 2, 3] as const)('tracks the actual extra tile of dealer %i through flower chains', (dealer) => {
    let extraFlowers = 0;
    for (let i = 0; i < 128; i++) {
      const { state } = createRound({ seed: `opening-${i}`, dealer });
      const queue = state.players[dealer].flowers;
      let expected = state.wall[64];
      if (isFlower(tileKindOf(expected))) extraFlowers++;
      while (isFlower(tileKindOf(expected))) {
        const index = queue.indexOf(expected);
        expect(index).toBeGreaterThanOrEqual(0);
        expected = state.wall[143 - index];
      }
      expect(state.lastDrawnTile).toBe(expected);
      expect(state.players[dealer].hand).toContain(expected);
    }
    expect(extraFlowers).toBeGreaterThan(0);
  });

  it('keeps flowers out of both the deal and later draws when disabled', () => {
    let { state } = createRound({ seed: 'without-flowers', config: { flowersEnabled: false } });
    expect(state.wall).toHaveLength(136);
    expect(drawableRemaining(state)).toBe(55);
    while (state.phase !== 'round_over') {
      state = state.pendingClaim ? resolveClaimTimeout(state).state :
        applyAction(state, { type: 'discard', seat: state.turn, tile: state.lastDrawnTile! }).state;
    }
    expect(state.result?.winType).toBe('exhaustive_draw');
    expect(state.players.flatMap((p) => p.flowers)).toEqual([]);
    expect(new Set(collectAllAccountedTiles(state)).size).toBe(136);
  });

  it.each([true, false])('declining a win for chow cannot turn it into self draw (strict=%s)', (strict) => {
    const s = makeControlledState([[1], [0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 27, 27], [], []]);
    s.config.strictFuriten = strict;
    const claim = applyAction(s, { type: 'discard', seat: 0, tile: s.lastDrawnTile! }).state;
    const legal = getLegalActions(claim, 1);
    expect(legal.some((a) => a.type === 'win_discard')).toBe(true);
    const after = applyAction(claim, legal.find((a) => a.type === 'chow')!).state;
    expect(after.players[1].furitenUntilDraw).toBe(strict);
    expect(after.lastDrawnTile).toBeNull();
    expect(getLegalActions(after, 1).some((a) => a.type === 'win_self')).toBe(false);
  });

  it('allows only a win or pass on the last discard, even with chow and pung available', () => {
    const s = makeControlledState([[1], [0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 27, 27], [1, 1], []]);
    s.wallHead = s.wallTail - 15;
    const claim = applyAction(s, { type: 'discard', seat: 0, tile: s.lastDrawnTile! }).state;
    expect(getLegalActions(claim, 1).map((a) => a.type)).toEqual(['win_discard', 'pass']);
    expect(getLegalActions(claim, 2)).toEqual([]);
    const legacy = { ...s, config: { ...s.config, lastDiscardWinOnly: false } };
    const old = applyAction(legacy, { type: 'discard', seat: 0, tile: s.lastDrawnTile! }).state;
    expect(getLegalActions(old, 2).map((a) => a.type)).toEqual(['pung', 'pass']);
    expect(resolveClaimTimeout(claim).state.result?.winType).toBe('exhaustive_draw');
    const won = applyAction(claim, { type: 'win_discard', seat: 1 }).state;
    expect(settleRound(won).winners[0].breakdown.items.map((i) => i.id)).toContain('river_fish');
  });

  it('chains flowers after a concealed kong, respecting the last drawable tile', () => {
    const s = makeControlledState([[27, 27, 27, 27, 0, 1, 2, 3, 4, 5, 9, 10, 11, 18, 19, 20, 28], [], [], []]);
    const kong = getLegalActions(s, 0).find((a) => a.type === 'kong_concealed')!;
    s.wall = [...s.wall.filter((id) => ![113, 136, 137].includes(id)), 113, 136, 137];
    s.wallHead = s.wallTail - 18;
    const after = applyAction(s, kong).state;
    expect(after.players[0].flowers).toEqual([137, 136]);
    expect(after.lastDrawnTile).toBe(113);
    const win = applyAction(after, { type: 'win_self', seat: 0 }).state;
    expect(settleRound(win).winners[0].breakdown.items.map((i) => i.id)).toEqual(
      expect.arrayContaining(['menqing_self_draw', 'kong_bloom', 'sea_moon']),
    );
    s.wallHead++;
    const draw = applyAction(s, kong).state;
    expect(draw.result?.winType).toBe('exhaustive_draw');
    expect(draw.wallTail - draw.wallHead + 1).toBe(16);
  });

  it('wins on the eighth flower at the wall limit before trying another replacement', () => {
    const s = makeControlledState([[27], [], [], []]);
    s.players[1].flowers = [136, 137, 138, 139, 140, 141, 142];
    s.wall = [143, ...s.wall.filter((id) => id < 136).slice(0, 16)];
    s.wallTail = 16;
    const { state, events } = applyAction(s, { type: 'discard', seat: 0, tile: s.lastDrawnTile! });
    expect(state.result).toEqual({ winType: 'eight_flowers', winners: [1], winningTile: 143 });
    expect(events.at(-1)).toMatchObject({ type: 'self_win', seat: 1, isEightFlowers: true });
    expect(drawableRemaining(state)).toBe(0);
    expect(settleRound(state).netDeltas).toEqual([-1200, 3400, -1100, -1100]);
    expect(s.players[1].flowers).toHaveLength(7);
  });

  it('handles five melds and excludes impossible fifth copies from waits and wins', () => {
    expect(calculateShanten([0], 5)).toBe(0);
    expect(calculateShanten([108, 109, 110, 111], 4)).toBe(1);
    expect(calculateShanten([0, 1, 2, 3, 4, 8, 12], 3)).toBe(0);
    expect(calculateShanten([0, 4], 5)).toBe(0);
    expect(calculateShanten([0, 1], 5)).toBe(-1);
    expect(getWaitingTiles([0], 5)).toEqual([0]);
    expect(getWaitingTiles([0], 5, false, [{ tiles: [1, 2, 3] }])).toEqual([]);
    expect(canWinHand([0, 1, 2, 3, 0], 4)).toBe(false);
  });

  it('deals 17 tiles to dealer, 16 to others, replaces all flowers, and conserves all 144 tiles', () => {
    const { state } = createRound({ seed: 'deal-seed-01', dealer: 1 });
    expect(state.phase).toBe('self_action');
    expect(state.turn).toBe(1);
    expect(state.players[1].hand).toHaveLength(17);
    expect(state.players[0].hand).toHaveLength(16);
    expect(state.players[2].hand).toHaveLength(16);
    expect(state.players[3].hand).toHaveLength(16);

    for (const p of state.players) {
      expect(p.hand.some((id) => isFlower(tileKindOf(id)))).toBe(false);
    }

    const accounted = collectAllAccountedTiles(state);
    expect(accounted).toHaveLength(144);
    expect(new Set(accounted).size).toBe(144);
  });

  it('supports chow by next seat and pung/kong claim priority', () => {
    // Seat 0 discards 2m (kind 1).
    // Seat 1 can chow (has 1m, 3m); Seat 2 can pung (has 2m, 2m).
    const base = makeControlledState([
      [1, 5, 5, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 27],
      [0, 2, 4, 4, 4, 9, 9, 9, 18, 19, 20, 21, 22, 23, 27, 28],
      [1, 1, 6, 7, 8, 12, 13, 14, 18, 18, 18, 24, 25, 26, 29, 30],
      [3, 4, 5, 10, 11, 12, 19, 20, 21, 22, 23, 24, 27, 28, 29, 31],
    ]);

    const discardAction = getLegalActions(base, 0).find(
      (a) => a.type === 'discard' && tileKindOf(a.tile) === 1,
    )!;
    const afterDiscard = applyAction(base, discardAction).state;
    expect(afterDiscard.phase).toBe('claim_window');
    expect(afterDiscard.pendingClaim?.eligibleSeats).toEqual([1, 2]);

    const chowAction = getLegalActions(afterDiscard, 1).find((a) => a.type === 'chow')!;
    const pungAction = getLegalActions(afterDiscard, 2).find((a) => a.type === 'pung')!;
    expect(chowAction).toBeDefined();
    expect(pungAction).toBeDefined();

    // Seat 1 chooses chow, Seat 2 chooses pung -> Pung wins priority!
    const s1 = applyAction(afterDiscard, chowAction).state;
    const s2 = applyAction(s1, pungAction).state;
    expect(s2.phase).toBe('self_action');
    expect(s2.turn).toBe(2);
    expect(s2.players[2].melds).toHaveLength(1);
    expect(s2.players[2].melds[0].kind).toBe('pung');
    expect(s2.players[0].discards).toHaveLength(0);
    expect(new Set(collectAllAccountedTiles(s2)).size).toBe(144);
  });

  it.each([0, 1, 2, 3] as const)('resolves wins, kong and chow in seat order from seat %i', (fromSeat) => {
    const [near, mid, far] = [1, 2, 3].map((offset) => (fromSeat + offset) % 4 as Seat);
    const window = {
      kind: 'discard' as const, fromSeat, targetTile: 4,
      eligibleSeats: [far, mid, near], winEligibleSeats: [near, far],
      responses: {
        [far]: { type: 'win_discard', seat: far },
        [mid]: { type: 'kong_exposed', seat: mid, tiles: [5, 6, 7] },
        [near]: { type: 'win_discard', seat: near },
      },
    } satisfies NonNullable<RoundState['pendingClaim']>;
    expect(resolveClaimResponses(window, true)).toEqual({ kind: 'win', winners: [near, far] });
    expect(resolveClaimResponses(window, false)).toEqual({ kind: 'win', winners: [near] });
    expect(resolveClaimResponses({
      ...window, responses: {
        [near]: { type: 'chow', seat: near, tiles: [0, 8] },
        [mid]: window.responses[mid],
      },
    }, true)).toEqual({ kind: 'meld', action: window.responses[mid] });
  });

  it('handles multi-win vs intercept (一炮多響 vs 截胡)', () => {
    // Seat 0 discards 8p (kind 16). Seat 1 and Seat 3 are both waiting on 8p.
    const setup = (allowMultiWin: boolean) => {
      const s = makeControlledState([
        [16, 0, 1, 2, 3, 4, 5, 27, 27, 28, 28, 29, 29, 30, 30, 31, 31],
        [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 15, 17, 32, 32],
        [0, 3, 6, 9, 12, 18, 19, 20, 21, 22, 23, 27, 28, 29, 30, 33],
        [18, 19, 20, 21, 22, 23, 24, 25, 26, 12, 13, 14, 15, 17, 33, 33],
      ]);
      s.config.allowMultiWin = allowMultiWin;
      const discard = getLegalActions(s, 0).find(
        (a) => a.type === 'discard' && tileKindOf(a.tile) === 16,
      )!;
      const cw = applyAction(s, discard).state;
      const w1 = getLegalActions(cw, 1).find((a) => a.type === 'win_discard')!;
      const w3 = getLegalActions(cw, 3).find((a) => a.type === 'win_discard')!;
      return applyAction(applyAction(cw, w1).state, w3).state;
    };

    const multi = setup(true);
    expect(multi.phase).toBe('round_over');
    expect(multi.result?.winType).toBe('discard');
    expect(multi.result?.winners).toEqual([1, 3]);

    const intercept = setup(false);
    expect(intercept.phase).toBe('round_over');
    expect(intercept.result?.winners).toEqual([1]); // Seat 1 is closer CCW to Seat 0
  });

  it('settles a robbed added kong or draws from the tail if all pass', () => {
    const sRob = makeControlledState([
      [0, 1, 2, 9, 10, 11, 18, 19, 20, 27, 27, 28, 28, 5], // has 1 copy of 6m (kind 5)
      [0, 1, 2, 9, 10, 11, 18, 19, 20, 21, 22, 23, 3, 4, 31, 31], // waits on 3m or 6m (kind 5)!
      [6, 7, 8, 12, 13, 14, 24, 25, 26, 28, 29, 29, 30, 30, 32, 32],
      [6, 7, 8, 12, 13, 14, 15, 16, 17, 24, 25, 26, 29, 30, 33, 33],
    ]);
    // Extract 3 copies of 6m (kind 5) from wall to make seat 0's pung meld
    const sixWanIds: TileId[] = [];
    sRob.wall = sRob.wall.filter((id) => {
      if (tileKindOf(id) === 5 && sixWanIds.length < 3) {
        sixWanIds.push(id);
        return false;
      }
      return true;
    });
    sRob.wallTail = sRob.wall.length - 1;
    sRob.players[0].melds = [
      { kind: 'pung', tiles: sixWanIds, fromSeat: 2, claimedTile: sixWanIds[0] },
    ];

    const kongAdded = getLegalActions(sRob, 0).find((a) => a.type === 'kong_added')!;
    expect(kongAdded).toBeDefined();

    const cw = applyAction(sRob, kongAdded).state;
    expect(cw.phase).toBe('claim_window');
    expect(cw.pendingClaim?.kind).toBe('rob_kong');

    const robWin = getLegalActions(cw, 1).find((a) => a.type === 'win_discard')!;
    expect(robWin).toBeDefined();

    const end = applyAction(cw, robWin).state;
    expect(end.phase).toBe('round_over');
    expect(end.result?.winType).toBe('rob_kong');
    expect(settleRound(end).winners[0].breakdown.items.map((i) => i.id)).toContain('rob_kong');
    const passed = resolveClaimTimeout(cw).state;
    expect(passed.players[0].melds[0].kind).toBe('kong_added');
    expect(passed.lastDrawWasKongReplacement).toBe(true);
    expect(passed.turn).toBe(0);
    expect(new Set(collectAllAccountedTiles(passed)).size).toBe(144);
    expect(end.result?.winners).toEqual([1]);
    expect(end.players[0].melds[0].kind).toBe('pung'); // stayed pung because robbed!
    expect(new Set(collectAllAccountedTiles(end)).size).toBe(144);
  });

  it('enforces furiten (過水) until next draw', () => {
    // Seat 1 is waiting on 9p (kind 17).
    const s = makeControlledState([
      [17, 0, 1, 2, 3, 4, 5, 27, 27, 28, 28, 29, 29, 30, 30, 31, 31],
      [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 15, 16, 32, 32],
      [17, 3, 6, 9, 12, 18, 19, 20, 21, 22, 23, 27, 28, 29, 30, 33],
      [18, 19, 20, 21, 22, 23, 24, 25, 26, 12, 13, 14, 24, 25, 33, 33],
    ]);
    // Ensure wallHead draws non-flowers cleanly
    s.wall = s.wall.filter((id) => !isFlower(tileKindOf(id))).concat(s.wall.filter((id) => isFlower(tileKindOf(id))));

    // Seat 0 discards 9p
    const d0 = getLegalActions(s, 0).find((a) => a.type === 'discard' && tileKindOf(a.tile) === 17)!;
    const cw0 = applyAction(s, d0).state;
    // Seat 1 passes on winning -> because Seat 1 is next after Seat 0, Seat 1 draws immediately, clearing furiten
    const afterPass = applyAction(cw0, { type: 'pass', seat: 1 }).state;
    expect(afterPass.players[1].furitenUntilDraw).toBe(false);
    expect(afterPass.turn).toBe(1);

    // Seat 1 discards drawn tile (say first discard)
    const d1 = getLegalActions(afterPass, 1).find((a) => a.type === 'discard')!;
    const s2 = applyAction(afterPass, d1).state;
    const s2Resolved = s2.phase === 'claim_window' ? resolveClaimTimeout(s2).state : s2;
    expect(s2Resolved.players[1].furitenUntilDraw).toBe(false); // cleared because Seat 1 drew!

    // Now test BEFORE seat 1 draws: if Seat 0 passes, and Seat 2 immediately discards 9p?
    // Verify directly on afterPass before drawing:
    const sBeforeDraw = makeControlledState([
      [17, 0, 1, 2, 3, 4, 5, 27, 27, 28, 28, 29, 29, 30, 30, 31, 31],
      [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 15, 16, 32, 32],
      [17, 3, 6, 9, 12, 18, 19, 20, 21, 22, 23, 27, 28, 29, 30, 33],
      [18, 19, 20, 21, 22, 23, 24, 25, 26, 12, 13, 14, 24, 25, 33, 33],
    ]);
    // Seat 3 is waiting; Seat 0 discards 9p, Seat 3 passes -> furitenUntilDraw=true
    const s3Test = makeControlledState([
      [17, 0, 1, 2, 3, 4, 5, 27, 27, 28, 28, 29, 29, 30, 30, 31, 31],
      [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 24, 25, 32, 32],
      [17, 3, 6, 9, 12, 18, 19, 20, 21, 22, 23, 27, 28, 29, 30, 33],
      [18, 19, 20, 21, 22, 23, 24, 25, 26, 12, 13, 14, 15, 16, 33, 33],
    ]);
    s3Test.wall = s3Test.wall.filter((id) => !isFlower(tileKindOf(id))).concat(s3Test.wall.filter((id) => isFlower(tileKindOf(id))));
    const d0b = getLegalActions(s3Test, 0).find((a) => a.type === 'discard' && tileKindOf(a.tile) === 17)!;
    const cw0b = applyAction(s3Test, d0b).state;
    const afterPass3 = applyAction(cw0b, { type: 'pass', seat: 3 }).state;
    expect(afterPass3.players[3].furitenUntilDraw).toBe(true);
    // Seat 1 draws and discards something safe, Seat 2 draws and discards 9p -> Seat 3 CANNOT win_discard!
    const d1b = getLegalActions(afterPass3, 1).find((a) => a.type === 'discard')!;
    let next = applyAction(afterPass3, d1b).state;
    if (next.phase === 'claim_window') next = resolveClaimTimeout(next).state;
    expect(next.turn).toBe(2);
    const d2b = getLegalActions(next, 2).find((a) => a.type === 'discard' && tileKindOf(a.tile) === 17)!;
    next = applyAction(next, d2b).state;
    // Seat 3 should NOT have win_discard because furitenUntilDraw is still true!
    const seat3Opts = getLegalActions(next, 3);
    expect(seat3Opts.some((a) => a.type === 'win_discard')).toBe(false);
  });

  it('triggers exhaustive draw when reserved wall limit (16 tiles) is reached', () => {
    const s = makeControlledState([
      [0, 1, 2, 3, 4, 5, 9, 10, 11, 18, 19, 20, 27, 28, 29, 30, 31],
      [0, 1, 2, 3, 4, 5, 9, 10, 11, 12, 13, 14, 15, 16, 17, 32],
      [6, 6, 8, 12, 13, 14, 18, 19, 20, 21, 22, 23, 24, 25, 26, 33],
      [6, 7, 8, 15, 16, 17, 21, 22, 23, 24, 25, 26, 29, 29, 30, 30],
    ]);
    // Shrink drawable wall to exactly 0 (only reservedWallTiles = 16 remain)
    s.wallHead = s.wallTail - s.config.reservedWallTiles + 1;
    const d = getLegalActions(s, 0).find((a) => a.type === 'discard' && tileKindOf(a.tile) === 31)!;
    let res = applyAction(s, d);
    if (res.state.phase === 'claim_window') {
      res = resolveClaimTimeout(res.state);
    }
    expect(res.state.phase).toBe('round_over');
    expect(res.state.result?.winType).toBe('exhaustive_draw');
  });

  it('projects anti-cheat PlayerView without leaking wall, seed, or concealed opponent tiles', () => {
    const s = makeControlledState([
      [0, 1, 2, 3, 4, 5, 9, 10, 11, 18, 19, 20, 27, 28, 29, 30, 31],
      [0, 1, 2, 3, 4, 5, 9, 10, 11, 12, 13, 14, 15, 16, 17, 32],
      [6, 6, 8, 12, 13, 14, 18, 19, 20, 21, 22, 23, 24, 25, 26, 33],
      [21, 22, 23, 24, 25, 26, 29, 29, 30, 30, 31, 31, 32, 32, 33, 33],
    ]);
    // Give seat 1 a concealed kong of 8m (kind 7, not used in any hand)
    const kongIds = s.wall.filter((id) => tileKindOf(id) === 7).slice(0, 4);
    expect(kongIds).toHaveLength(4);
    s.players[1].melds = [{ kind: 'kong_concealed', tiles: kongIds }];

    const viewFor0 = projectViewForSeat(s, 0);
    const serialized = JSON.stringify(viewFor0);

    expect(serialized).not.toContain('controlled-test');
    expect(serialized).not.toContain('"wall"');
    expect(viewFor0.players[0].hand).toBeDefined();
    expect(viewFor0.players[1].hand).toBeUndefined();
    expect(viewFor0.players[2].hand).toBeUndefined();
    expect(viewFor0.players[3].hand).toBeUndefined();
    expect(viewFor0.players[1].melds[0].tiles).toEqual([null, null, null, null]);

    // Check view for seat 1 sees own concealed kong tiles
    const viewFor1 = projectViewForSeat(s, 1);
    expect(viewFor1.players[1].melds[0].tiles).toEqual(kongIds);

    // On round_over, all hands and concealed kongs are revealed
    const overState: RoundState = {
      ...s,
      phase: 'round_over',
      result: { winType: 'exhaustive_draw', winners: [] },
    };
    const overView = projectViewForSeat(overState, 0);
    expect(overView.players[1].hand).toBeDefined();
    expect(overView.players[1].melds[0].tiles).toEqual(kongIds);
  });
});
