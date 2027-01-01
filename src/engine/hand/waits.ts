import { REGULAR_KIND_COUNT, tileKindOf, type TileId, type TileKind } from '../tiles';
import { countTiles, hasValidDecomposition } from './decompose';
import { isLiguFromCounts, TOTAL_MELDS_TW16 } from './winCheck';

/**
 * Returns all TileKinds (0..33) that complete a winning hand (standard 5-meld+pair, and optionally Ligu).
 */
export function getWaitingTiles(
  handTileIds: readonly TileId[],
  openMeldCount: number,
  allowLigu = false,
  ownMelds: readonly { tiles: readonly (TileId | null)[] }[] = [],
): TileKind[] {
  const requiredMelds = TOTAL_MELDS_TW16 - openMeldCount;
  if (handTileIds.length !== requiredMelds * 3 + 1) return [];

  const counts = countTiles(handTileIds);
  const owned = counts.slice();
  for (const meld of ownMelds) {
    for (const id of meld.tiles) if (id !== null) owned[tileKindOf(id)]++;
  }
  const waits: TileKind[] = [];

  for (let k = 0; k < REGULAR_KIND_COUNT; k++) {
    if (owned[k] >= 4) continue;
    counts[k]++;
    const wins =
      hasValidDecomposition(counts, requiredMelds) ||
      (allowLigu && isLiguFromCounts(counts, openMeldCount));
    if (wins) {
      waits.push(k);
    }
    counts[k]--;
  }

  return waits;
}
