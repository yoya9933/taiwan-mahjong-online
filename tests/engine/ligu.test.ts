import { describe, expect, it } from 'vitest';
import {
  calculateLiguShantenFromCounts,
  calculateShanten,
  canWinHand,
  canWinLigu,
  COMPETITIVE_TW16_CONFIG,
  countTiles,
  getWaitingTiles,
  scoreWin,
  STANDARD_TW16_CONFIG,
  type TileId,
  type TileKind,
} from '../../src/engine';

function makeHand(kinds: TileKind[]): TileId[] {
  const used = new Map<TileKind, number>();
  return kinds.map((k) => {
    const copy = used.get(k) ?? 0;
    used.set(k, copy + 1);
    return k * 4 + copy;
  });
}

describe('嚦咕嚦咕 (Ligu Ligu) rules, shanten, waits, and scoring', () => {
  it('recognizes valid 7-pair + 1-triplet concealed hands and rejects 4-of-a-kind splits', () => {
    // 1w x3, 3w x2, 5w x2, 7w x2, 9w x2, 2t x2, 4t x2, 東 x2 (17 tiles, 8 distinct kinds)
    const validLigu = makeHand([0, 0, 0, 2, 2, 4, 4, 6, 6, 8, 8, 10, 10, 12, 12, 27, 27]);
    expect(canWinLigu(validLigu, 0)).toBe(true);
    expect(canWinHand(validLigu, 0, true)).toBe(true);
    expect(canWinHand(validLigu, 0, false)).toBe(false);
    expect(canWinLigu(validLigu, 1)).toBe(false);

    // 4-of-a-kind (1w x4, 3w x3, 5w x2, 7w x2, 9w x2, 2t x2, 4t x2) -> only 7 distinct kinds -> invalid
    const fourOfKindSplit = makeHand([0, 0, 0, 0, 2, 2, 2, 4, 4, 6, 6, 8, 8, 10, 10, 12, 12]);
    expect(canWinLigu(fourOfKindSplit, 0)).toBe(false);
  });

  it.each([0, 2, 4, 6, 8, 10, 12, 27])('checks every pair and single wait for triplet %i', (triplet) => {
    const kinds = [0, 2, 4, 6, 8, 10, 12, 27];
    const complete = makeHand([...kinds, ...kinds, triplet]);
    for (const missing of kinds) {
      const tile = missing * 4;
      const hand = complete.filter((id) => id !== tile);
      expect(getWaitingTiles(hand, 0, true)).toEqual(missing === triplet ? kinds : [missing]);
      expect(getWaitingTiles(hand, 0, false)).toEqual([]);
      expect(calculateShanten(hand, 0, true)).toBe(0);
      expect(canWinHand(hand, 0, true)).toBe(false);
      for (const winType of ['self_draw', 'discard'] as const) {
        const result = scoreWin({
          winnerSeat: 0, seatWind: 0, prevailingWind: 0, dealer: 1, dealerStreak: 3,
          hand: winType === 'self_draw' ? complete : hand, melds: [], flowers: [],
          winningTile: tile, winType, isLastTile: true, config: STANDARD_TW16_CONFIG,
        });
        expect(result.items.map((item) => item.id)).toEqual(winType === 'self_draw'
          ? ['ligu_ligu', 'self_draw', 'sea_moon']
          : ['ligu_ligu', 'river_fish']);
        expect(result.totalTai).toBe(winType === 'self_draw' ? 10 : 9);
      }
    }
  });

  it('computes accurate Ligu shanten and waiting tiles', () => {
    // 8 distinct pairs (16 tiles) -> 0-shanten, waiting on all 8 kinds!
    const eightPairs = makeHand([0, 0, 2, 2, 4, 4, 6, 6, 8, 8, 10, 10, 12, 12, 27, 27]);
    expect(calculateLiguShantenFromCounts(countTiles(eightPairs), 0)).toBe(0);
    expect(calculateShanten(eightPairs, 0, true)).toBe(0);
    expect(getWaitingTiles(eightPairs, 0, true)).toEqual([0, 2, 4, 6, 8, 10, 12, 27]);
    expect(getWaitingTiles(eightPairs, 0, false)).toEqual([]);

    // 6 pairs + 1 triplet + 1 single (16 tiles) -> 0-shanten, waiting on the single (31 = 中)
    const singleWait = makeHand([0, 0, 0, 2, 2, 4, 4, 6, 6, 8, 8, 10, 10, 12, 12, 31]);
    expect(calculateLiguShantenFromCounts(countTiles(singleWait), 0)).toBe(0);
    expect(getWaitingTiles(singleWait, 0, true)).toEqual([31]);

    // 4-of-a-kind + 6 pairs (16 tiles, only 7 distinct kinds) -> 1-shanten
    const needsEighthKind = makeHand([0, 0, 0, 0, 2, 2, 4, 4, 6, 6, 8, 8, 10, 10, 12, 12]);
    expect(calculateLiguShantenFromCounts(countTiles(needsEighthKind), 0)).toBe(1);
  });

  it('scores Ligu Ligu as 8 tai plus applicable bonuses (self-draw, flush)', () => {
    // Pure Wan Ligu (清一色 + 嚦咕嚦咕 + 自摸 = 8 + 8 + 1 = 17 tai)
    const pureWanLigu = makeHand([0, 0, 0, 1, 1, 2, 2, 3, 3, 5, 5, 6, 6, 7, 7, 8, 8]);
    const breakdown = scoreWin({
      winnerSeat: 0,
      seatWind: 0,
      prevailingWind: 0,
      dealer: 0,
      dealerStreak: 0,
      hand: pureWanLigu,
      melds: [],
      flowers: [],
      winningTile: pureWanLigu[0],
      winType: 'self_draw',
      isKongDraw: false,
      isLastTile: false,
      config: STANDARD_TW16_CONFIG,
    });

    expect(breakdown.items.some((i) => i.id === 'ligu_ligu' && i.tai === 8)).toBe(true);
    expect(breakdown.items.some((i) => i.id === 'qing_yi_se' && i.tai === 8)).toBe(true);
    expect(breakdown.items.some((i) => i.id === 'self_draw' && i.tai === 1)).toBe(true);
    expect(breakdown.totalTai).toBe(17);

    // Rejects scoring non-standard Ligu when allowLigu is false (competitive preset)
    const mixedLigu = makeHand([0, 0, 0, 2, 2, 4, 4, 6, 6, 8, 8, 10, 10, 12, 12, 27, 27]);
    expect(() =>
      scoreWin({
        winnerSeat: 0,
        seatWind: 0,
        prevailingWind: 0,
        dealer: 0,
        dealerStreak: 0,
        hand: mixedLigu,
        melds: [],
        flowers: [],
        winningTile: mixedLigu[0],
        winType: 'self_draw',
        isKongDraw: false,
        isLastTile: false,
        config: COMPETITIVE_TW16_CONFIG,
      }),
    ).toThrow();
  });
});
