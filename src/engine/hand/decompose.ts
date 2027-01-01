import { isFlower, isSuit, REGULAR_KIND_COUNT, tileKindOf, type TileId, type TileKind } from '../tiles';

export interface HandMeld {
  kind: 'chow' | 'pung';
  /** For pung: the tile kind; for chow: the lowest tile kind in the sequence. */
  tile: TileKind;
}

export interface HandDecomposition {
  pair: TileKind;
  melds: HandMeld[];
}

export function countTiles(tileIds: readonly TileId[]): number[] {
  const counts = new Array<number>(REGULAR_KIND_COUNT).fill(0);
  for (let i = 0; i < tileIds.length; i++) {
    const kind = tileKindOf(tileIds[i]);
    if (isFlower(kind)) {
      throw new Error(`Flower tile ${tileIds[i]} cannot be in hand counts`);
    }
    counts[kind]++;
  }
  return counts;
}

function canExtractMelds(counts: number[], remainingMelds: number): boolean {
  if (remainingMelds === 0) return true;

  let first = -1;
  for (let i = 0; i < REGULAR_KIND_COUNT; i++) {
    if (counts[i] > 0) {
      first = i;
      break;
    }
  }
  if (first === -1) return false;

  if (counts[first] >= 3) {
    counts[first] -= 3;
    const ok = canExtractMelds(counts, remainingMelds - 1);
    counts[first] += 3;
    if (ok) return true;
  }

  if (isSuit(first) && first % 9 <= 6 && counts[first + 1] > 0 && counts[first + 2] > 0) {
    counts[first]--;
    counts[first + 1]--;
    counts[first + 2]--;
    const ok = canExtractMelds(counts, remainingMelds - 1);
    counts[first]++;
    counts[first + 1]++;
    counts[first + 2]++;
    if (ok) return true;
  }

  return false;
}

/**
 * Fast boolean check whether `counts` forms `requiredMelds` + 1 pair.
 */
export function hasValidDecomposition(counts: readonly number[], requiredMelds: number): boolean {
  if (requiredMelds < 0 || requiredMelds > 5) return false;
  let total = 0;
  for (let i = 0; i < REGULAR_KIND_COUNT; i++) {
    if (counts[i] > 4) return false;
    total += counts[i];
  }
  if (total !== requiredMelds * 3 + 2) return false;

  const working = counts.slice();
  for (let p = 0; p < REGULAR_KIND_COUNT; p++) {
    if (working[p] < 2) continue;
    working[p] -= 2;
    const ok = canExtractMelds(working, requiredMelds);
    working[p] += 2;
    if (ok) return true;
  }
  return false;
}

function collectMelds(
  counts: number[],
  remainingMelds: number,
  current: HandMeld[],
  pair: TileKind,
  seenKeys: Set<string>,
  results: HandDecomposition[],
): void {
  if (remainingMelds === 0) {
    const sorted = [...current].sort((a, b) => {
      if (a.kind !== b.kind) return a.kind < b.kind ? -1 : 1;
      return a.tile - b.tile;
    });
    const key = `${pair}|${sorted.map((m) => `${m.kind[0]}${m.tile}`).join(',')}`;
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      results.push({ pair, melds: sorted });
    }
    return;
  }

  let first = -1;
  for (let i = 0; i < REGULAR_KIND_COUNT; i++) {
    if (counts[i] > 0) {
      first = i;
      break;
    }
  }
  if (first === -1) return;

  if (counts[first] >= 3) {
    counts[first] -= 3;
    current.push({ kind: 'pung', tile: first });
    collectMelds(counts, remainingMelds - 1, current, pair, seenKeys, results);
    current.pop();
    counts[first] += 3;
  }

  if (isSuit(first) && first % 9 <= 6 && counts[first + 1] > 0 && counts[first + 2] > 0) {
    counts[first]--;
    counts[first + 1]--;
    counts[first + 2]--;
    current.push({ kind: 'chow', tile: first });
    collectMelds(counts, remainingMelds - 1, current, pair, seenKeys, results);
    current.pop();
    counts[first]++;
    counts[first + 1]++;
    counts[first + 2]++;
  }
}

/**
 * Enumerates all unique standard decompositions (1 pair + `requiredMelds` melds).
 */
export function decomposeHand(counts: readonly number[], requiredMelds: number): HandDecomposition[] {
  if (requiredMelds < 0 || requiredMelds > 5) return [];
  let total = 0;
  for (let i = 0; i < REGULAR_KIND_COUNT; i++) {
    if (counts[i] > 4) return [];
    total += counts[i];
  }
  if (total !== requiredMelds * 3 + 2) return [];

  const working = counts.slice();
  const seenKeys = new Set<string>();
  const results: HandDecomposition[] = [];
  const current: HandMeld[] = [];

  for (let p = 0; p < REGULAR_KIND_COUNT; p++) {
    if (working[p] < 2) continue;
    working[p] -= 2;
    collectMelds(working, requiredMelds, current, p, seenKeys, results);
    working[p] += 2;
  }

  return results;
}
