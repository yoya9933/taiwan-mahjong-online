import { describe, expect, it } from 'vitest';
import {
  CASUAL_TW16_CONFIG,
  dealerBonusTai,
  scoreWin,
  seatFlowerKinds,
  settleRound,
  STANDARD_TW16_CONFIG,
  type Meld,
  type MeldKind,
  type RoundState,
  type ScoringWinType,
  type Seat,
  type TileId,
  type TileKind,
  type Wind,
  type WinContext,
} from '../../src/engine';
import goldenHands from '../fixtures/scoring/golden_hands.json';

interface GoldenMeldFixture {
  kind: MeldKind;
  tileKinds: TileKind[];
}

interface GoldenHandFixture {
  name: string;
  seatWind: Wind;
  prevailingWind: Wind;
  dealer: Seat;
  dealerStreak: number;
  handKinds: TileKind[];
  melds: GoldenMeldFixture[];
  flowerKinds: TileKind[];
  winKind: TileKind;
  winType: ScoringWinType;
  isKongDraw?: boolean;
  isLastTile?: boolean;
  isHeavenlyWin?: boolean;
  isEarthlyWin?: boolean;
  isHumanWin?: boolean;
  isHeavenlyReady?: boolean;
  isEarthlyReady?: boolean;
  expectedTotalTai: number;
  expectedItemIds: string[];
}

function allocateFixtureTiles(fixture: GoldenHandFixture): {
  hand: TileId[];
  melds: Meld[];
  flowers: TileId[];
  winningTile: TileId;
} {
  const used = new Map<TileKind, number>();
  const alloc = (kind: TileKind): TileId => {
    if (kind >= 34) return 136 + (kind - 34);
    const c = used.get(kind) ?? 0;
    if (c >= 4) throw new Error(`Fixture ${fixture.name}: too many copies of kind ${kind}`);
    used.set(kind, c + 1);
    return kind * 4 + c;
  };

  const melds: Meld[] = fixture.melds.map((m) => ({
    kind: m.kind,
    tiles: m.tileKinds.map(alloc),
  }));
  const hand = fixture.handKinds.map(alloc);
  const flowers = fixture.flowerKinds.map(alloc);

  let winningTile: TileId;
  if (fixture.winType === 'self_draw') {
    const idx = fixture.handKinds.indexOf(fixture.winKind);
    if (idx === -1) {
      throw new Error(`Fixture ${fixture.name}: self_draw winKind ${fixture.winKind} not in hand`);
    }
    winningTile = hand[idx];
  } else {
    winningTile = alloc(fixture.winKind);
  }

  return { hand, melds, flowers, winningTile };
}

describe('Taiwan 16-tile scoring engine', () => {
  it('excludes a fifth copy across melds from scoring and from the single wait count', () => {
    const ctx: Omit<WinContext, 'winningTile'> = {
      winnerSeat: 0, seatWind: 0, prevailingWind: 0, dealer: 0, dealerStreak: 0,
      hand: [4, 8, 104, 105],
      melds: [
        { kind: 'kong_concealed', tiles: [0, 1, 2, 3] },
        { kind: 'chow', tiles: [36, 40, 44] },
        { kind: 'chow', tiles: [48, 52, 56] },
        { kind: 'chow', tiles: [60, 64, 68] },
      ],
      flowers: [], winType: 'discard', config: STANDARD_TW16_CONFIG,
    };
    const valid = scoreWin({ ...ctx, winningTile: 12 });
    expect(valid.items.map((item) => item.id)).toEqual(['single_wait']);
    expect(() => scoreWin({ ...ctx, winningTile: 0 })).toThrow();
  });

  it('passes all curated golden hand fixtures', () => {
    for (const fixture of goldenHands as GoldenHandFixture[]) {
      const { hand, melds, flowers, winningTile } = allocateFixtureTiles(fixture);
      const breakdown = scoreWin({
        winnerSeat: fixture.seatWind as Seat,
        seatWind: fixture.seatWind,
        prevailingWind: fixture.prevailingWind,
        dealer: fixture.dealer,
        dealerStreak: fixture.dealerStreak,
        hand,
        melds,
        flowers,
        winningTile,
        winType: fixture.winType,
        isKongDraw: fixture.isKongDraw,
        isLastTile: fixture.isLastTile,
        isHeavenlyWin: fixture.isHeavenlyWin,
        isEarthlyWin: fixture.isEarthlyWin,
        isHumanWin: fixture.isHumanWin,
        isHeavenlyReady: fixture.isHeavenlyReady,
        isEarthlyReady: fixture.isEarthlyReady,
        config: STANDARD_TW16_CONFIG,
      });

      expect(breakdown.totalTai, fixture.name).toBe(fixture.expectedTotalTai);
      expect(
        breakdown.items.map((item) => item.id).sort(),
        fixture.name,
      ).toEqual([...fixture.expectedItemIds].sort());
    }
  });

  it('passes 200+ parametric scoring matrix combinations (winds, flowers, dragons, dealer streaks)', () => {
    let caseCount = 0;

    // 1. 4 seatWinds x 4 prevailingWinds x 4 wind triplets = 64 cases
    for (const seatWind of [0, 1, 2, 3] as Wind[]) {
      for (const prevailingWind of [0, 1, 2, 3] as Wind[]) {
        for (const windTriplet of [0, 1, 2, 3] as Wind[]) {
          const windKind = 27 + windTriplet;
          const expectedTai =
            (windTriplet === seatWind ? 1 : 0) + (windTriplet === prevailingWind ? 1 : 0);

          const breakdown = scoreWin({
            winnerSeat: seatWind as Seat,
            seatWind,
            prevailingWind,
            dealer: 0,
            dealerStreak: 0,
            hand: [10 * 4, 11 * 4, 18 * 4, 19 * 4, 20 * 4, 21 * 4, 22 * 4, 23 * 4, 26 * 4, 26 * 4 + 1],
            melds: [
              { kind: 'pung', tiles: [windKind * 4, windKind * 4 + 1, windKind * 4 + 2] },
              { kind: 'chow', tiles: [0, 4, 8] },
            ],
            flowers: [],
            winningTile: 9 * 4,
            winType: 'discard',
            config: STANDARD_TW16_CONFIG,
          });
          expect(breakdown.totalTai).toBe(expectedTai);
          caseCount++;
        }
      }
    }

    // 2. 4 seatWinds x 8 single flowers x 2 presets (STANDARD vs CASUAL allFlowersCount) = 64 cases
    for (const seatWind of [0, 1, 2, 3] as Wind[]) {
      const proper = seatFlowerKinds(seatWind);
      for (let flowerKind = 34; flowerKind <= 41; flowerKind++) {
        const flowerId = 136 + (flowerKind - 34);
        for (const isCasual of [false, true]) {
          const config = isCasual ? CASUAL_TW16_CONFIG : STANDARD_TW16_CONFIG;
          const expectedTai = isCasual || proper.includes(flowerKind) ? 1 : 0;

          const breakdown = scoreWin({
            winnerSeat: seatWind as Seat,
            seatWind,
            prevailingWind: 0,
            dealer: 0,
            dealerStreak: 0,
            hand: [0, 4, 8, 12, 16, 20, 13 * 4, 14 * 4, 15 * 4, 19 * 4, 20 * 4, 26 * 4, 26 * 4 + 1],
            melds: [{ kind: 'chow', tiles: [9 * 4, 10 * 4, 11 * 4] }],
            flowers: [flowerId],
            winningTile: 18 * 4,
            winType: 'discard',
            config,
          });
          expect(breakdown.totalTai).toBe(expectedTai);
          caseCount++;
        }
      }
    }

    // 3. 8 non-empty subsets of dragons (1..3 dragons) x 2 winTypes (discard vs self_draw) x 2 open/closed = 32 cases
    for (let mask = 0; mask < 8; mask++) {
      const openMelds: Meld[] = [{ kind: 'chow', tiles: [9 * 4, 10 * 4, 11 * 4] }];
      let expectedDragonTai = 0;
      if (mask & 1) {
        openMelds.push({ kind: 'pung', tiles: [31 * 4, 31 * 4 + 1, 31 * 4 + 2] });
        expectedDragonTai++;
      }
      if (mask & 2) {
        openMelds.push({ kind: 'pung', tiles: [32 * 4, 32 * 4 + 1, 32 * 4 + 2] });
        expectedDragonTai++;
      }
      if (mask & 4) {
        openMelds.push({ kind: 'pung', tiles: [33 * 4, 33 * 4 + 1, 33 * 4 + 2] });
        expectedDragonTai++;
      }
      if (mask === 7) expectedDragonTai = 8; // 大三元

      // Fill remaining melds up to 4 open melds using suit chows (won't trigger 平胡 since dragons or selfDraw)
      const fillerChows: Meld[] = [
        { kind: 'chow', tiles: [0, 4, 8] },
        { kind: 'chow', tiles: [12, 16, 20] },
        { kind: 'chow', tiles: [24, 28, 32] },
      ];
      while (openMelds.length < 4) {
        openMelds.push(fillerChows.shift()!);
      }

      for (const winType of ['discard', 'self_draw'] as const) {
        for (const isSingleWait of [false, true]) {
          const baseHand = isSingleWait
            ? [18 * 4, 19 * 4, 20 * 4, 26 * 4]
            : [19 * 4, 20 * 4, 26 * 4, 26 * 4 + 1];
          const winTile = isSingleWait ? 26 * 4 + 1 : 18 * 4;
          const hand = winType === 'self_draw' ? [...baseHand, winTile] : baseHand;
          const extra =
            (winType === 'self_draw' ? 1 : 0) +
            (isSingleWait ? 1 : 0) +
            (mask === 0 && !isSingleWait && winType === 'discard' ? 2 : 0); // 平胡 when no dragons, 2-sided wait, discard!

          const breakdown = scoreWin({
            winnerSeat: 1,
            seatWind: 1,
            prevailingWind: 0,
            dealer: 0,
            dealerStreak: 0,
            hand,
            melds: openMelds,
            flowers: [],
            winningTile: winTile,
            winType,
            config: STANDARD_TW16_CONFIG,
          });
          expect(breakdown.totalTai).toBe(expectedDragonTai + extra);
          caseCount++;
        }
      }
    }

    // 4. Dealer streak bonus matrix: 4 dealers x 4 winners x 4 payers x streaks 0..2 = 192 cases
    for (const dealer of [0, 1, 2, 3] as Seat[]) {
      for (const winner of [0, 1, 2, 3] as Seat[]) {
        for (const payer of [0, 1, 2, 3] as Seat[]) {
          if (winner === payer) continue;
          for (const streak of [0, 1, 2]) {
            const bonus = dealerBonusTai(dealer, streak, winner, payer, STANDARD_TW16_CONFIG);
            const expected = winner === dealer || payer === dealer ? 1 + 2 * streak : 0;
            expect(bonus).toBe(expected);
            caseCount++;
          }
        }
      }
    }

    expect(caseCount).toBeGreaterThanOrEqual(250);
  });

  it('settles dealer self-draw, non-dealer self-draw, multi-win, and exhaustive draw with zero-sum netDeltas', () => {
    // 1. Non-dealer (seat 1) self-draws 門清自摸 (3 tai), dealer is seat 0 with streak=2 (1 + 2*2 = 5 dealer tai)
    const nonDealerSelfState: RoundState = {
      wall: [],
      wallHead: 0,
      wallTail: -1,
      dealer: 0,
      dealerStreak: 2,
      prevailingWind: 0,
      turn: 1,
      phase: 'round_over',
      players: [
        { seat: 0, hand: [], melds: [], flowers: [], discards: [], furitenUntilDraw: false },
        {
          seat: 1,
          hand: [0, 4, 8, 12, 16, 20, 9 * 4, 10 * 4, 11 * 4, 13 * 4, 14 * 4, 15 * 4, 18 * 4, 19 * 4, 20 * 4, 26 * 4, 26 * 4 + 1],
          melds: [],
          flowers: [],
          discards: [],
          furitenUntilDraw: false,
        },
        { seat: 2, hand: [], melds: [], flowers: [], discards: [], furitenUntilDraw: false },
        { seat: 3, hand: [], melds: [], flowers: [], discards: [], furitenUntilDraw: false },
      ],
      pendingClaim: null,
      lastDrawnTile: 18 * 4,
      lastDrawWasKongReplacement: false,
      result: {
        winType: 'self_draw',
        winners: [1],
        winningTile: 18 * 4,
      },
      config: STANDARD_TW16_CONFIG,
      rngSeed: 's1',
      actionLog: [],
    };

    const s1 = settleRound(nonDealerSelfState);
    // Base 300, taiScore 100, handTai = 3
    // Seat 0 (dealer): 300 + (3 + 5) * 100 = 1100
    // Seat 2 & 3: 300 + 3 * 100 = 600 each
    expect(s1.netDeltas).toEqual([-1100, 2300, -600, -600]);
    expect(s1.netDeltas.reduce((a, b) => a + b, 0)).toBe(0);

    // 2. Multi-win (一炮多響): seat 0 (dealer, streak 1 -> 3 extra tai) discards 1s; seats 1 and 2 both win 平胡+門清 (3 tai)
    const multiWinState: RoundState = {
      ...nonDealerSelfState,
      dealerStreak: 1,
      players: [
        { seat: 0, hand: [], melds: [], flowers: [], discards: [], furitenUntilDraw: false },
        {
          seat: 1,
          hand: [0, 4, 8, 12, 16, 20, 9 * 4, 10 * 4, 11 * 4, 13 * 4, 14 * 4, 15 * 4, 19 * 4, 20 * 4, 26 * 4, 26 * 4 + 1],
          melds: [],
          flowers: [],
          discards: [],
          furitenUntilDraw: false,
        },
        {
          seat: 2,
          hand: [1, 5, 9, 13, 17, 21, 9 * 4 + 1, 10 * 4 + 1, 11 * 4 + 1, 13 * 4 + 1, 14 * 4 + 1, 15 * 4 + 1, 19 * 4 + 1, 20 * 4 + 1, 26 * 4 + 2, 26 * 4 + 3],
          melds: [],
          flowers: [],
          discards: [],
          furitenUntilDraw: false,
        },
        { seat: 3, hand: [], melds: [], flowers: [], discards: [], furitenUntilDraw: false },
      ],
      result: {
        winType: 'discard',
        winners: [1, 2],
        loser: 0,
        winningTile: 18 * 4,
      },
    };

    const s2 = settleRound(multiWinState);
    // Each winner gets 300 + (3 + 3) * 100 = 900 from dealer seat 0
    expect(s2.netDeltas).toEqual([-1800, 900, 900, 0]);
    expect(s2.netDeltas.reduce((a, b) => a + b, 0)).toBe(0);

    // 3. Exhaustive draw
    const drawState: RoundState = {
      ...nonDealerSelfState,
      result: { winType: 'exhaustive_draw', winners: [] },
    };
    const s3 = settleRound(drawState);
    expect(s3.netDeltas).toEqual([0, 0, 0, 0]);
  });
});
