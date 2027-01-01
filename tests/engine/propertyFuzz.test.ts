import { describe, expect, it } from 'vitest';
import {
  applyAction,
  CASUAL_TW16_CONFIG,
  canWinHand,
  COMPETITIVE_TW16_CONFIG,
  createRound,
  drawableRemaining,
  getLegalActions,
  getWaitingTiles,
  isFlower,
  projectViewForSeat,
  resolveClaimTimeout,
  settleRound,
  STANDARD_TW16_CONFIG,
  tileKindOf,
  TOTAL_TILE_COUNT,
  type CreateRoundParams,
  type PlayerAction,
  type RoundState,
  type RuleConfig,
  type Seat,
  type TileId,
} from '../../src/engine';

function nextXorShift(x: number): number {
  let v = x | 0;
  v ^= v << 13;
  v ^= v >>> 17;
  v ^= v << 5;
  return v >>> 0;
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) {
      deepFreeze(child);
    }
  }
  return value;
}

function expectedTileCount(state: RoundState): number {
  return state.config.flowersEnabled ? TOTAL_TILE_COUNT : 136;
}

function assertConservation(state: RoundState, context: string): void {
  const ids: TileId[] = [];
  expect(state.wallHead).toBeGreaterThanOrEqual(0);
  expect(state.wallTail).toBeLessThan(state.wall.length);
  expect(state.wallHead).toBeLessThanOrEqual(state.wallTail + 1);

  for (let i = state.wallHead; i <= state.wallTail; i++) {
    ids.push(state.wall[i]);
  }
  for (const p of state.players) {
    ids.push(...p.hand, ...p.flowers, ...p.discards);
    for (const m of p.melds) ids.push(...m.tiles);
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

  const expected = expectedTileCount(state);
  expect(ids.length, `${context}: tile count`).toBe(expected);
  expect(new Set(ids).size, `${context}: duplicate tiles`).toBe(expected);
  expect(ids.every((id) => Number.isInteger(id) && id >= 0 && id < TOTAL_TILE_COUNT)).toBe(true);
  if (!state.config.flowersEnabled) {
    expect(ids.some((id) => isFlower(tileKindOf(id)))).toBe(false);
  }
}

function assertHandShape(state: RoundState, context: string): void {
  if (state.phase === 'round_over') return;
  for (const p of state.players) {
    const m = p.melds.length;
    const expected =
      state.phase === 'self_action' && state.turn === p.seat ? 17 - 3 * m : 16 - 3 * m;
    expect(p.hand.length, `${context}: hand length seat ${p.seat}`).toBe(expected);
    expect(p.hand.some((id) => isFlower(tileKindOf(id))), `${context}: flower in hand`).toBe(false);
    for (const meld of p.melds) {
      const kinds = meld.tiles.map(tileKindOf);
      if (meld.kind === 'chow') {
        expect(meld.tiles).toHaveLength(3);
        expect(kinds[0]).toBeLessThanOrEqual(27);
        expect(kinds[1]).toBe(kinds[0] + 1);
        expect(kinds[2]).toBe(kinds[0] + 2);
        expect(Math.floor(kinds[0] / 9)).toBe(Math.floor(kinds[2] / 9));
      } else if (meld.kind === 'pung') {
        expect(meld.tiles).toHaveLength(3);
        expect(new Set(kinds).size).toBe(1);
      } else {
        expect(meld.tiles).toHaveLength(4);
        expect(new Set(kinds).size).toBe(1);
      }
    }
  }
}

function representativeTile(kind: number): TileId {
  return kind * 4;
}

function assertWaitConsistency(state: RoundState, context: string, full: boolean): void {
  if (state.phase === 'round_over') return;
  const allowLigu = state.config.allowLigu;

  if (state.phase === 'self_action') {
    const player = state.players[state.turn];
    const legal = getLegalActions(state, state.turn);
    const winSelf = legal.some((a) => a.type === 'win_self');

    if (state.lastDrawnTile !== null) {
      const winCheck = canWinHand(player.hand, player.melds.length, allowLigu);
      expect(winSelf, `${context}: win_self legality`).toBe(winCheck);

      const drawn = state.lastDrawnTile;
      const idx = player.hand.indexOf(drawn);
      expect(idx, `${context}: drawn tile in hand`).toBeGreaterThanOrEqual(0);
      const handBefore = [...player.hand.slice(0, idx), ...player.hand.slice(idx + 1)];
      if (full) {
        const waits = getWaitingTiles(handBefore, player.melds.length, allowLigu, player.melds);
        const owned = new Array<number>(34).fill(0);
        for (const id of handBefore) owned[tileKindOf(id)]++;
        for (const m of player.melds) for (const id of m.tiles) owned[tileKindOf(id)]++;
        const expected: number[] = [];
        for (let k = 0; k < 34; k++) {
          if (owned[k] >= 4) continue;
          if (canWinHand([...handBefore, representativeTile(k)], player.melds.length, allowLigu)) {
            expected.push(k);
          }
        }
        expect(waits, `${context}: waits`).toEqual(expected);
      expect(winCheck, `${context}: win matches waits`).toBe(waits.includes(tileKindOf(drawn)));
        if (winSelf) {
          expect(waits).toContain(tileKindOf(drawn));
        }
      }
    } else {
      expect(winSelf, `${context}: claimed turn cannot win_self`).toBe(false);
    }

    const discards = legal.filter(
      (a): a is Extract<PlayerAction, { type: 'discard' }> => a.type === 'discard',
    );
    expect(discards).toHaveLength(player.hand.length);
    expect(new Set(discards.map((a) => a.tile)).size).toBe(player.hand.length);
    for (const tile of player.hand) {
      expect(discards.some((a) => a.tile === tile), `${context}: discard available`).toBe(true);
    }
  } else if (state.phase === 'claim_window' && state.pendingClaim) {
    const window = state.pendingClaim;
    for (let seat = 0; seat < 4; seat++) {
      const s = seat as Seat;
      const player = state.players[s];
      const legal = getLegalActions(state, s);
      const eligible =
        window.eligibleSeats.includes(s) && window.responses[s] === undefined;
      const canWin =
        eligible &&
        s !== window.fromSeat &&
        !player.furitenUntilDraw &&
        canWinHand([...player.hand, window.targetTile], player.melds.length, allowLigu);
      expect(
        legal.some((a) => a.type === 'win_discard'),
        `${context}: win_discard seat ${s}`,
      ).toBe(canWin);
      if (canWin) {
        const waits = getWaitingTiles(
          player.hand,
          player.melds.length,
          allowLigu,
          player.melds,
        );
        expect(waits, `${context}: discard wait visible`).toContain(tileKindOf(window.targetTile));
      }
      if (eligible) {
        expect(legal.some((a) => a.type === 'pass')).toBe(true);
      } else {
        expect(legal).toEqual([]);
      }
    }
  }
}

function assertSettlement(state: RoundState, context: string): void {
  expect(state.phase, `${context}: round over`).toBe('round_over');
  expect(state.result, `${context}: result`).not.toBeNull();
  const result = state.result!;
  const settlement = settleRound(state);
  expect(settlement.winType).toBe(result.winType);
  expect(settlement.netDeltas.reduce((a, b) => a + b, 0), `${context}: zero sum`).toBe(0);
  expect(settlement.netDeltas.every((v) => Number.isSafeInteger(v))).toBe(true);

  if (result.winType === 'exhaustive_draw') {
    expect(result.winners).toEqual([]);
    expect(settlement.netDeltas).toEqual([0, 0, 0, 0]);
    expect(settlement.winners).toEqual([]);
    return;
  }

  expect(result.winners.length).toBeGreaterThan(0);
  expect(new Set(result.winners).size).toBe(result.winners.length);
  expect(result.winningTile).toBeDefined();
  expect(settlement.winners.map((w) => w.winnerSeat)).toEqual(result.winners);

  for (const w of settlement.winners) {
    expect(w.breakdown.totalTai).toBeGreaterThanOrEqual(0);
    expect(w.breakdown.items.reduce((sum, item) => sum + item.tai, 0)).toBe(
      w.breakdown.totalTai,
    );
    expect(w.paymentsFrom.length).toBeGreaterThan(0);
    const paid = w.paymentsFrom.reduce((sum, p) => sum + p.amount, 0);
    expect(paid).toBeGreaterThan(0);
    const received = settlement.netDeltas[w.winnerSeat];
    expect(received).toBeGreaterThan(0);
    if (result.winType === 'self_draw' || result.winType === 'eight_flowers') {
      expect(w.paymentsFrom.map((p) => p.fromSeat).sort()).toEqual(
        [0, 1, 2, 3].filter((s) => s !== w.winnerSeat),
      );
    } else {
      expect(w.paymentsFrom.map((p) => p.fromSeat)).toEqual([result.loser!]);
    }
    if (result.winType === 'self_draw' || result.winType === 'discard' || result.winType === 'rob_kong') {
      const p = state.players[w.winnerSeat];
      const fullHand =
        result.winType === 'self_draw' ? p.hand : [...p.hand, result.winningTile!];
      expect(
        canWinHand(fullHand, p.melds.length, state.config.allowLigu),
        `${context}: winner hand actually wins`,
      ).toBe(true);
    }
    if (result.winType === 'eight_flowers') {
      expect(state.players[w.winnerSeat].flowers).toHaveLength(8);
    }
  }

  const settleAgain = settleRound(state);
  expect(settleAgain).toEqual(settlement);
}

interface FuzzPreset {
  name: string;
  config: Partial<RuleConfig>;
  seedPrefix: string;
}

const PRESETS: FuzzPreset[] = [
  { name: 'standard', config: {}, seedPrefix: 'fuzz-standard' },
  { name: 'casual', config: CASUAL_TW16_CONFIG, seedPrefix: 'fuzz-casual' },
  { name: 'competitive', config: COMPETITIVE_TW16_CONFIG, seedPrefix: 'fuzz-competitive' },
  {
    name: 'no-flowers',
    config: { flowersEnabled: false },
    seedPrefix: 'fuzz-no-flowers',
  },
  {
    name: 'no-ligu-no-multiwin',
    config: { allowLigu: false, allowMultiWin: false },
    seedPrefix: 'fuzz-no-ligu',
  },
  {
    name: 'loose-furiten',
    config: { strictFuriten: false, allFlowersCount: true },
    seedPrefix: 'fuzz-loose-furiten',
  },
  {
    name: 'small-wall',
    config: { reservedWallTiles: 8 },
    seedPrefix: 'fuzz-small-wall',
  },
  {
    name: 'legacy-last-discard',
    config: { lastDiscardWinOnly: false, reservedWallTiles: 4 },
    seedPrefix: 'fuzz-legacy-last-discard',
  },
];

function pickAction(
  state: RoundState,
  seat: Seat,
  rngState: { value: number },
  aggressive: boolean,
): PlayerAction {
  const legal = getLegalActions(state, seat);
  expect(legal.length).toBeGreaterThan(0);
  const win = legal.find((a) => a.type === 'win_self' || a.type === 'win_discard');
  if (win) return win;

  const kongs = legal.filter(
    (a) => a.type === 'kong_concealed' || a.type === 'kong_added' || a.type === 'kong_exposed',
  );
  if (aggressive && kongs.length > 0) {
    rngState.value = nextXorShift(rngState.value);
    if (rngState.value % 3 === 0) {
      return kongs[rngState.value % kongs.length];
    }
  }

  if (aggressive && state.phase === 'claim_window') {
    const melds = legal.filter((a) => a.type === 'pung' || a.type === 'chow');
    if (melds.length > 0) {
      rngState.value = nextXorShift(rngState.value);
      if (rngState.value % 2 === 0) {
        return melds[rngState.value % melds.length];
      }
    }
  }

  rngState.value = nextXorShift(rngState.value);
  return legal[rngState.value % legal.length];
}

function runFuzzRound(
  params: CreateRoundParams,
  rngValue: number,
  aggressive: boolean,
  context: string,
): RoundState {
  const rngState = { value: rngValue };
  let { state } = createRound(params);
  let steps = 0;
  let selfActions = 0;

  assertConservation(state, `${context} initial`);
  assertHandShape(state, `${context} initial`);

  while (state.phase !== 'round_over') {
    steps++;
    if (steps > 900) {
      throw new Error(`${context}: exceeded action limit`);
    }

    if (steps % 2 === 0) {
      assertConservation(state, `${context} step ${steps}`);
      if (state.phase === 'self_action') selfActions++;
      assertWaitConsistency(state, `${context} step ${steps}`, selfActions % 8 === 0);
    }
    if (steps % 4 === 0) assertHandShape(state, `${context} step ${steps}`);

    const actionSeat =
      state.phase === 'self_action'
        ? state.turn
        : state.pendingClaim!.eligibleSeats.find(
            (s) => state.pendingClaim!.responses[s] === undefined,
          )!;
    const chosen = pickAction(state, actionSeat, rngState, aggressive);

    if (steps % 4 === 0) {
      const beforeJson = JSON.stringify(state);
      const frozen = deepFreeze(state);
      const applied = applyAction(frozen, chosen);
      expect(JSON.stringify(frozen)).toBe(beforeJson);
      state = applied.state;
    } else {
      state = applyAction(state, chosen).state;
    }
  }

  expect(steps, `${context}: non-trivial round`).toBeGreaterThan(0);
  assertConservation(state, `${context} final`);
  assertSettlement(state, `${context} final`);
  return state;
}

function buildConfig(base: Partial<RuleConfig>): Partial<RuleConfig> {
  if (base === CASUAL_TW16_CONFIG) return CASUAL_TW16_CONFIG;
  if (base === COMPETITIVE_TW16_CONFIG) return COMPETITIVE_TW16_CONFIG;
  return base;
}

describe('property-based fuzzing across rule presets', () => {
  it('validates 500 deterministic rounds of invariants, waits, wins and zero-sum settlements', () => {
    const outcomeCounts: Record<string, number> = {
      self_draw: 0,
      discard: 0,
      rob_kong: 0,
      eight_flowers: 0,
      exhaustive_draw: 0,
    };
    const presetCounts = new Map<string, number>();

    for (let i = 0; i < 500; i++) {
      const preset = PRESETS[i % PRESETS.length];
      const aggressive = i % 3 === 0;
      const seed = `${preset.seedPrefix}-${i}`;
      const state = runFuzzRound(
        {
          seed,
          dealer: ((i * 7 + preset.name.length) % 4) as Seat,
          dealerStreak: i % 5,
          prevailingWind: (i % 4) as 0 | 1 | 2 | 3,
          config: buildConfig(preset.config),
        },
        i * 2654435761 + 17,
        aggressive,
        `${preset.name} round ${i} seed ${seed}`,
      );
      outcomeCounts[state.result!.winType]++;
      presetCounts.set(preset.name, (presetCounts.get(preset.name) ?? 0) + 1);
      expect(presetCounts.get(preset.name)).toBeGreaterThan(0);
    }

    expect(
      outcomeCounts.self_draw +
        outcomeCounts.discard +
        outcomeCounts.rob_kong +
        outcomeCounts.eight_flowers +
        outcomeCounts.exhaustive_draw,
    ).toBe(500);
    expect(outcomeCounts.discard + outcomeCounts.self_draw).toBeGreaterThan(0);
    expect(outcomeCounts.exhaustive_draw).toBeGreaterThan(0);
    // eslint-disable-next-line no-console
    console.log('property fuzz outcome counts:', outcomeCounts);
  }, 120_000);

  it('deterministic replay reproduces state and settlement from seed plus actionLog', () => {
    const seeds = ['replay-fuzz-1', 'replay-fuzz-2', 'replay-fuzz-3'];
    for (let i = 0; i < seeds.length; i++) {
      const params: CreateRoundParams = {
        seed: seeds[i],
        dealer: (i % 4) as Seat,
        dealerStreak: i,
        prevailingWind: (i % 4) as 0 | 1 | 2 | 3,
        config: i === 2 ? { allowMultiWin: false, allowLigu: false } : {},
      };
      const finalState = runFuzzRound(params, 991 + i * 7919, true, `replay ${i}`);
      let replayed = createRound(params).state;
      for (const action of finalState.actionLog) {
        replayed = applyAction(replayed, action).state;
      }
      expect(replayed.result).toEqual(finalState.result);
      expect(replayed.players).toEqual(finalState.players);
      expect(settleRound(replayed)).toEqual(settleRound(finalState));
    }
  }, 60_000);

  it('keeps projected views legal and anti-cheat for every seat at random checkpoints', () => {
    for (let i = 0; i < 120; i++) {
      let { state } = createRound({
        seed: `projection-fuzz-${i}`,
        dealer: (i % 4) as Seat,
      });
      let rngValue = i * 2654435761 + 33;
      let steps = 0;
      while (state.phase !== 'round_over' && steps < 500) {
        steps++;
        if (steps % 5 === 0) {
          for (let seat = 0; seat < 4; seat++) {
            const view = projectViewForSeat(state, seat as Seat);
            expect(view.viewerSeat).toBe(seat);
            expect(view.legalActions).toEqual(getLegalActions(state, seat as Seat));
            const serialized = JSON.stringify(view);
            expect(serialized).not.toContain(state.rngSeed);
            expect(serialized).not.toContain('"wall"');
            for (let other = 0; other < 4; other++) {
              if (other === seat) continue;
              expect(view.players[other].hand).toBeUndefined();
              const ownHandSet = new Set(state.players[other].hand);
              for (const opponentView of view.players) {
                for (const id of opponentView.flowers ?? []) {
                  expect(ownHandSet.has(id)).toBe(false);
                }
              }
              for (const meld of view.players[other].melds) {
                if (meld.kind === 'kong_concealed') {
                  expect(meld.tiles).toEqual([null, null, null, null]);
                }
              }
            }
            expect(view.remainingTiles).toBe(drawableRemaining(state));
          }
        }
        const seat =
          state.phase === 'self_action'
            ? state.turn
            : state.pendingClaim!.eligibleSeats.find(
                (s) => state.pendingClaim!.responses[s] === undefined,
              )!;
        const rng = { value: rngValue };
        const chosen = pickAction(state, seat, rng, true);
        rngValue = rng.value;
        state = applyAction(state, chosen).state;
      }
      if (state.phase === 'claim_window') {
        state = resolveClaimTimeout(state).state;
      }
    }
  }, 60_000);
});




