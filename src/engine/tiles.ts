export type Seat = 0 | 1 | 2 | 3;
export type Wind = 0 | 1 | 2 | 3;
export type Suit = 'wan' | 'tong' | 'tiao';

/**
 * TileKind:
 *  0..8   萬 (1-9 萬)
 *  9..17  筒 (1-9 筒)
 * 18..26  條 (1-9 條)
 * 27..30  風 (東南西北)
 * 31..33  三元 (中發白)
 * 34..41  花 (春夏秋冬梅蘭竹菊)
 */
export type TileKind = number;

/**
 * TileId (0..143):
 *   0..135 -> 4 copies per non-flower kind (kind = Math.floor(id / 4))
 * 136..143 -> 1 copy per flower kind (kind = 34 + (id - 136))
 */
export type TileId = number;

export const TOTAL_TILE_COUNT = 144;
export const REGULAR_KIND_COUNT = 34;
export const FLOWER_KIND_START = 34;
export const FLOWER_TILE_COUNT = 8;

const SUIT_NUMERALS = ['一', '二', '三', '四', '五', '六', '七', '八', '九'] as const;
const HONOR_LABELS = ['東', '南', '西', '北', '中', '發', '白'] as const;
const FLOWER_LABELS = ['春', '夏', '秋', '冬', '梅', '蘭', '竹', '菊'] as const;

export function tileKindOf(id: TileId): TileKind {
  if (id < 0 || id >= TOTAL_TILE_COUNT || !Number.isInteger(id)) {
    throw new RangeError(`Invalid TileId: ${id}`);
  }
  if (id < 136) {
    return Math.floor(id / 4);
  }
  return FLOWER_KIND_START + (id - 136);
}

export function isFlower(kind: TileKind): boolean {
  return kind >= FLOWER_KIND_START && kind <= 41;
}

export function isSuit(kind: TileKind): boolean {
  return kind >= 0 && kind <= 26;
}

export function isHonor(kind: TileKind): boolean {
  return kind >= 27 && kind <= 33;
}

export function suitOf(kind: TileKind): Suit | null {
  if (kind >= 0 && kind <= 8) return 'wan';
  if (kind >= 9 && kind <= 17) return 'tong';
  if (kind >= 18 && kind <= 26) return 'tiao';
  return null;
}

export function rankOf(kind: TileKind): number | null {
  if (!isSuit(kind)) return null;
  return (kind % 9) + 1;
}

export function tileLabel(kind: TileKind): string {
  if (kind >= 0 && kind <= 8) return `${SUIT_NUMERALS[kind]}萬`;
  if (kind >= 9 && kind <= 17) return `${SUIT_NUMERALS[kind - 9]}筒`;
  if (kind >= 18 && kind <= 26) return `${SUIT_NUMERALS[kind - 18]}條`;
  if (kind >= 27 && kind <= 33) return HONOR_LABELS[kind - 27];
  if (kind >= 34 && kind <= 41) return FLOWER_LABELS[kind - 34];
  throw new RangeError(`Invalid TileKind: ${kind}`);
}

export function sortTileIds(ids: readonly TileId[]): TileId[] {
  return [...ids].sort((a, b) => {
    const diff = tileKindOf(a) - tileKindOf(b);
    return diff !== 0 ? diff : a - b;
  });
}

export function createAllTileIds(): TileId[] {
  return Array.from({ length: TOTAL_TILE_COUNT }, (_, i) => i);
}

/**
 * Returns the two proper flower TileKinds for a seat (0=東, 1=南, 2=西, 3=北).
 * Seat 0 -> 春(34), 梅(38)
 * Seat 1 -> 夏(35), 蘭(39)
 * Seat 2 -> 秋(36), 竹(40)
 * Seat 3 -> 冬(37), 菊(41)
 */
export function seatFlowerKinds(seat: Seat): [TileKind, TileKind] {
  return [FLOWER_KIND_START + seat, FLOWER_KIND_START + 4 + seat];
}
