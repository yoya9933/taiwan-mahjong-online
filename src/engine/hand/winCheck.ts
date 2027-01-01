import { FLOWER_TILE_COUNT, REGULAR_KIND_COUNT, TOTAL_TILE_COUNT, type TileId } from '../tiles';
import { countTiles, decomposeHand, hasValidDecomposition, type HandDecomposition } from './decompose';

export const TOTAL_MELDS_TW16 = 5;

export function getWinDecompositions(
  handTileIds: readonly TileId[],
  openMeldCount: number,
): HandDecomposition[] {
  const requiredMelds = TOTAL_MELDS_TW16 - openMeldCount;
  if (handTileIds.length !== requiredMelds * 3 + 2) return [];
  const counts = countTiles(handTileIds);
  return decomposeHand(counts, requiredMelds);
}

export function canWinStandard(handTileIds: readonly TileId[], openMeldCount: number): boolean {
  const requiredMelds = TOTAL_MELDS_TW16 - openMeldCount;
  if (handTileIds.length !== requiredMelds * 3 + 2) return false;
  const counts = countTiles(handTileIds);
  return hasValidDecomposition(counts, requiredMelds);
}

/**
 * Checks Taiwan 16-tile Ligu Ligu (嚦咕嚦咕):
 * Concealed 17 tiles forming 7 distinct pairs + 1 distinct triplet (8 distinct tile kinds total).
 */
export function isLiguFromCounts(counts: readonly number[], openMeldCount: number): boolean {
  if (openMeldCount !== 0) return false;
  let pairs = 0;
  let triplets = 0;
  let total = 0;
  for (let k = 0; k < REGULAR_KIND_COUNT; k++) {
    const c = counts[k];
    if (c === 0) continue;
    total += c;
    if (c === 2) pairs++;
    else if (c === 3) triplets++;
    else return false;
  }
  return total === 17 && pairs === 7 && triplets === 1;
}

export function canWinLigu(handTileIds: readonly TileId[], openMeldCount: number): boolean {
  if (openMeldCount !== 0 || handTileIds.length !== 17) return false;
  const counts = countTiles(handTileIds);
  return isLiguFromCounts(counts, openMeldCount);
}

export function canWinHand(
  handTileIds: readonly TileId[],
  openMeldCount: number,
  allowLigu = false,
): boolean {
  if (canWinStandard(handTileIds, openMeldCount)) return true;
  if (allowLigu && canWinLigu(handTileIds, openMeldCount)) return true;
  return false;
}

export function isEightFlowersWin(flowers: readonly TileId[]): boolean {
  return flowers.length === FLOWER_TILE_COUNT && new Set(flowers).size === FLOWER_TILE_COUNT &&
    flowers.every((id) => Number.isInteger(id) && id >= TOTAL_TILE_COUNT - FLOWER_TILE_COUNT && id < TOTAL_TILE_COUNT);
}
