import { describe, expect, it } from 'vitest';
import { scoreWin } from '../../src/engine/scoring/score';
import type { WinContext } from '../../src/engine/scoring/types';
import type { Meld, MeldKind } from '../../src/engine/state';
import { createAllTileIds } from '../../src/engine/tiles';
import { CASUAL_TW16_CONFIG, COMPETITIVE_TW16_CONFIG, STANDARD_TW16_CONFIG } from '../../src/engine/rules/presets';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const suitKinds = (suit: number) => [suit * 9, suit * 9 + 8] as const;

function randomHand(rng: () => number) {
  const physical = createAllTileIds().filter((id) => id < 136);
  for (let i = physical.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [physical[i], physical[j]] = [physical[j], physical[i]];
  }
  const used = new Set<number>();
  const take = (kind: number, count: number): number[] => {
    const result: number[] = [];
    for (let copy = 0; copy < 4 && result.length < count; copy++) {
      const id = kind * 4 + copy;
      if (!used.has(id) && physical.includes(id)) {
        used.add(id);
        result.push(id);
      }
    }
    if (result.length < count) return [];
    return result;
  };
  const openCount = Math.floor(rng() * 6);
  const melds: Meld[] = [];
  const concealed: number[] = [];
  for (let i = 0; i < 5; i++) {
    const isOpen = i < openCount;
    const typeRoll = rng();
    const kind = isOpen && typeRoll < 0.2 ? 'kong_exposed' : typeRoll < 0.6 ? 'pung' : 'chow';
    const suit = Math.floor(rng() * 3);
    let tiles: number[] = [];
    let meldKind: MeldKind = typeRoll < 0.6 ? 'pung' : 'chow';
    if (kind === 'pung' || kind === 'kong_exposed') {
      const tileKind = Math.floor(rng() * 34);
      tiles = take(tileKind, kind === 'kong_exposed' ? 4 : 3);
      meldKind = kind === 'kong_exposed' ? 'kong_exposed' : 'pung';
    } else {
      const start = Math.floor(rng() * 7);
      for (let r = 0; r < 3; r++) {
        const part = take(suit * 9 + start + r, 1);
        if (part.length === 0) { tiles = []; break; }
        tiles.push(part[0]);
      }
      meldKind = 'chow';
    }
    if (tiles.length === 0) return null;
    if (isOpen) melds.push({ kind: meldKind, tiles });
    else if (meldKind !== 'chow' && meldKind !== 'pung') return null;
    else concealed.push(...tiles);
  }
  const pairKind = Math.floor(rng() * 34);
  const pair = take(pairKind, 2);
  if (pair.length < 2) return null;
  concealed.push(...pair);
  const winType = rng() < 0.5 ? 'self_draw' : 'discard';
  const winIndex = Math.floor(rng() * concealed.length);
  const winningTile = concealed[winIndex];
  const hand = winType === 'self_draw'
    ? concealed
    : concealed.filter((_, idx) => idx !== winIndex);
  return { hand, melds, winningTile, winType } as const;
}

describe('randomized scoring invariants', () => {
  it('scores 500 random legal winning hands without throwing and keeps tai totals consistent', () => {
    const rng = mulberry32(0x5c0e);
    const configs = [STANDARD_TW16_CONFIG, CASUAL_TW16_CONFIG, COMPETITIVE_TW16_CONFIG];
    let checked = 0;
    let zeroTaiHands = 0;
    let attempts = 0;
    while (checked < 500 && attempts < 20000) {
      attempts++;
      const random = randomHand(rng);
      if (!random) continue;
      const ctx: WinContext = {
        winnerSeat: ((checked % 3) + 1) as 1 | 2 | 3,
        seatWind: (checked % 4) as 0 | 1 | 2 | 3,
        prevailingWind: ((checked + 1) % 4) as 0 | 1 | 2 | 3,
        dealer: (checked % 4) as 0 | 1 | 2 | 3,
        dealerStreak: checked % 3,
        hand: random.hand,
        melds: random.melds,
        flowers: [],
        winningTile: random.winningTile,
        winType: random.winType,
        loserSeat: random.winType === 'discard' ? (checked % 4) as 0 | 1 | 2 | 3 : undefined,
        config: configs[checked % configs.length],
      };
      const breakdown = scoreWin(ctx);
      expect(breakdown.totalTai).toBeGreaterThanOrEqual(0);
      expect(breakdown.items.reduce((sum, item) => sum + item.tai, 0)).toBe(breakdown.totalTai);
      if (breakdown.totalTai === 0) {
        zeroTaiHands++;
        expect(breakdown.items).toEqual([]);
      }
      checked++;
    }
    expect(checked).toBe(500);
    expect(zeroTaiHands).toBeGreaterThan(0);
  });

  it('accepts a zero-tai (pi hu) winning hand as a valid score', () => {
    const openMelds: Meld[] = [
      { kind: 'chow', tiles: [0, 4, 8] },
      { kind: 'chow', tiles: [12, 16, 20] },
      { kind: 'chow', tiles: [36, 40, 44] },
      { kind: 'chow', tiles: [24, 28, 32] },
    ];
    const ctx: WinContext = {
      winnerSeat: 1,
      seatWind: 1,
      prevailingWind: 2,
      dealer: 0,
      dealerStreak: 0,
      hand: [52, 53, 56, 57],
      melds: openMelds,
      flowers: [],
      winningTile: 54,
      winType: 'discard',
      loserSeat: 0,
      config: STANDARD_TW16_CONFIG,
    };
    const breakdown = scoreWin(ctx);
    expect(breakdown.totalTai).toBe(0);
    expect(breakdown.items).toEqual([]);
  });
});
