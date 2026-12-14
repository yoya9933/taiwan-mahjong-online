import { describe, expect, it } from 'vitest';
import {
  createAllTileIds,
  isFlower,
  isHonor,
  isSuit,
  rankOf,
  seatFlowerKinds,
  sortTileIds,
  suitOf,
  tileKindOf,
  tileLabel,
  TOTAL_TILE_COUNT,
} from '../../src/engine';

describe('tiles', () => {
  it('creates 144 unique TileIds with exact Taiwan 16-tile distribution', () => {
    const all = createAllTileIds();
    expect(all).toHaveLength(TOTAL_TILE_COUNT);
    expect(new Set(all).size).toBe(144);

    let suits = 0;
    let winds = 0;
    let dragons = 0;
    let flowers = 0;

    for (const id of all) {
      const kind = tileKindOf(id);
      if (isSuit(kind)) suits++;
      else if (isHonor(kind)) {
        if (kind <= 30) winds++;
        else dragons++;
      } else if (isFlower(kind)) {
        flowers++;
      }
    }

    expect(suits).toBe(108);
    expect(winds).toBe(16);
    expect(dragons).toBe(12);
    expect(flowers).toBe(8);
  });

  it('maps suits, ranks, labels, and seat proper flowers accurately', () => {
    expect(suitOf(0)).toBe('wan');
    expect(rankOf(0)).toBe(1);
    expect(tileLabel(0)).toBe('一萬');

    expect(suitOf(17)).toBe('tong');
    expect(rankOf(17)).toBe(9);
    expect(tileLabel(17)).toBe('九筒');

    expect(suitOf(22)).toBe('tiao');
    expect(rankOf(22)).toBe(5);
    expect(tileLabel(22)).toBe('五條');

    expect(tileLabel(27)).toBe('東');
    expect(tileLabel(31)).toBe('中');
    expect(tileLabel(34)).toBe('春');
    expect(tileLabel(41)).toBe('菊');

    expect(seatFlowerKinds(0)).toEqual([34, 38]); // 春, 梅
    expect(seatFlowerKinds(1)).toEqual([35, 39]); // 夏, 蘭
    expect(seatFlowerKinds(2)).toEqual([36, 40]); // 秋, 竹
    expect(seatFlowerKinds(3)).toEqual([37, 41]); // 冬, 菊
  });

  it('sorts TileIds by kind then id', () => {
    const sorted = sortTileIds([140, 27 * 4, 0, 1, 9 * 4]);
    expect(sorted.map(tileKindOf)).toEqual([0, 0, 9, 27, 38]);
  });
});
