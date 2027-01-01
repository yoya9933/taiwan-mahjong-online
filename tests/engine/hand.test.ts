import { describe, expect, it } from 'vitest';
import {
  canWinStandard,
  countTiles,
  decomposeHand,
  getWaitingTiles,
  getWinDecompositions,
  hasValidDecomposition,
  isEightFlowersWin,
  type TileId,
  type TileKind,
} from '../../src/engine';

function makeTileIds(kinds: TileKind[]): TileId[] {
  const used = new Map<TileKind, number>();
  return kinds.map((k) => {
    const c = used.get(k) ?? 0;
    if (c >= 4) throw new Error(`Too many copies of kind ${k}`);
    used.set(k, c + 1);
    return k * 4 + c;
  });
}

describe('hand decomposition, winCheck, and waits', () => {
  it('recognizes standard 17-tile winning hands (5 melds + 1 pair)', () => {
    // 123m 456m 789m 234p 555s + East-East
    const hand = makeTileIds([
      0, 1, 2,
      3, 4, 5,
      6, 7, 8,
      10, 11, 12,
      22, 22, 22,
      27, 27,
    ]);
    expect(canWinStandard(hand, 0)).toBe(true);
    const decomps = getWinDecompositions(hand, 0);
    expect(decomps.length).toBeGreaterThanOrEqual(1);
    expect(decomps[0].pair).toBe(27);
    expect(decomps[0].melds).toHaveLength(5);
  });

  it('supports 1 to 4 open melds cleanly', () => {
    // 4 open melds -> 1 meld + 1 pair = 5 tiles in hand
    const fiveTiles = makeTileIds([0, 1, 2, 31, 31]);
    expect(canWinStandard(fiveTiles, 4)).toBe(true);
    expect(canWinStandard(fiveTiles, 3)).toBe(false);

    // 2 open melds -> 3 melds + 1 pair = 11 tiles
    const elevenTiles = makeTileIds([0, 0, 0, 9, 10, 11, 18, 19, 20, 32, 32]);
    expect(canWinStandard(elevenTiles, 2)).toBe(true);
  });

  it('finds all distinct decompositions when ambiguous (3 identical chows = 3 pungs)', () => {
    // 111 222 333m + 555p + 789s + 99s
    const hand = makeTileIds([
      0, 0, 0, 1, 1, 1, 2, 2, 2,
      13, 13, 13,
      24, 25, 26,
      26, 26,
    ]);
    const decomps = getWinDecompositions(hand, 0);
    // 1) pair 26: [0p, 1p, 2p, 13p, 24c]
    // 2) pair 26: [0c, 0c, 0c, 13p, 24c]
    // 3) pair 23? No, only 26 has 3 copies -> 24c + 26 pair, OR 26p + ? wait: 24,25,26,26,26 -> only 24c + 26 pair
    expect(decomps).toHaveLength(2);
    expect(hasValidDecomposition(countTiles(hand), 5)).toBe(true);
  });

  it('rejects non-winning 17-tile hands', () => {
    const hand = makeTileIds([
      0, 1, 2,
      3, 4, 5,
      6, 7, 8,
      10, 11, 12,
      22, 23, 25,
      27, 27,
    ]);
    expect(canWinStandard(hand, 0)).toBe(false);
    expect(decomposeHand(countTiles(hand), 5)).toEqual([]);
  });

  it('computes single and multi-wait hands (including 9-wait pure suit)', () => {
    // Pure 16-tile hand waiting on 1..9 萬 (1112345678999m + 123p)
    const sixteen = makeTileIds([
      0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 8, 8,
      9, 10, 11,
    ]);
    const waits = getWaitingTiles(sixteen, 0);
    expect(waits).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);

    // Excludes waits when all 4 copies are already in hand:
    // 1111m 234m 567m 888m 123p -> waits on 3m(2), 4m(3), 6m(5), 7m(6), 9m(8), NOT 1m(0)
    const locked = makeTileIds([
      0, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 7, 7,
      9, 10, 11,
    ]);
    const lockedWaits = getWaitingTiles(locked, 0);
    expect(lockedWaits).not.toContain(0);
    expect(lockedWaits).toEqual([2, 3, 5, 6, 8]);
  });

  it('detects 8-flower win', () => {
    for (const invalid of [135, 136, 142, 143.5, 144]) {
      expect(isEightFlowersWin([136, 137, 138, 139, 140, 141, 142, invalid])).toBe(false);
    }
    expect(isEightFlowersWin([136, 137, 138, 139, 140, 141, 142])).toBe(false);
    expect(isEightFlowersWin([136, 137, 138, 139, 140, 141, 142, 143])).toBe(true);
  });
});
