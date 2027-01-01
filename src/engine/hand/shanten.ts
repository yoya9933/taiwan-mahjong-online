import { REGULAR_KIND_COUNT, type TileId } from '../tiles';
import { countTiles, hasValidDecomposition } from './decompose';
import { TOTAL_MELDS_TW16 } from './winCheck';

function solveSuit(
  suitCounts: number[],
  idx: number,
  melds: number,
  tatsu: number,
  bestTatsu: number[],
): void {
  while (idx < 9 && suitCounts[idx] === 0) {
    idx++;
  }
  if (idx >= 9) {
    if (tatsu > bestTatsu[melds]) {
      bestTatsu[melds] = tatsu;
    }
    return;
  }

  // 1. Extract pung meld
  if (suitCounts[idx] >= 3) {
    suitCounts[idx] -= 3;
    solveSuit(suitCounts, idx, melds + 1, tatsu, bestTatsu);
    suitCounts[idx] += 3;
  }

  // 2. Extract chow meld
  if (idx <= 6 && suitCounts[idx + 1] > 0 && suitCounts[idx + 2] > 0) {
    suitCounts[idx]--;
    suitCounts[idx + 1]--;
    suitCounts[idx + 2]--;
    solveSuit(suitCounts, idx, melds + 1, tatsu, bestTatsu);
    suitCounts[idx]++;
    suitCounts[idx + 1]++;
    suitCounts[idx + 2]++;
  }

  // 3. Extract pair tatsu
  if (suitCounts[idx] >= 2) {
    suitCounts[idx] -= 2;
    solveSuit(suitCounts, idx, melds, tatsu + 1, bestTatsu);
    suitCounts[idx] += 2;
  }

  // 4. Extract two-sided / edge tatsu (i, i+1)
  if (idx <= 7 && suitCounts[idx + 1] > 0) {
    suitCounts[idx]--;
    suitCounts[idx + 1]--;
    solveSuit(suitCounts, idx, melds, tatsu + 1, bestTatsu);
    suitCounts[idx]++;
    suitCounts[idx + 1]++;
  }

  // 5. Extract closed / kanchan tatsu (i, i+2)
  if (idx <= 6 && suitCounts[idx + 2] > 0) {
    suitCounts[idx]--;
    suitCounts[idx + 2]--;
    solveSuit(suitCounts, idx, melds, tatsu + 1, bestTatsu);
    suitCounts[idx]++;
    suitCounts[idx + 2]++;
  }

  // 6. Skip this isolated tile
  const saved = suitCounts[idx];
  suitCounts[idx] = 0;
  solveSuit(suitCounts, idx + 1, melds, tatsu, bestTatsu);
  suitCounts[idx] = saved;
}

function getSuitBestTatsu(counts: readonly number[], offset: number): number[] {
  const best = [-1, -1, -1, -1, -1, -1];
  const slice = [
    counts[offset],
    counts[offset + 1],
    counts[offset + 2],
    counts[offset + 3],
    counts[offset + 4],
    counts[offset + 5],
    counts[offset + 6],
    counts[offset + 7],
    counts[offset + 8],
  ];
  solveSuit(slice, 0, 0, 0, best);
  return best;
}

function getHonorMeldsAndTatsu(counts: readonly number[]): { melds: number; tatsu: number } {
  let melds = 0;
  let tatsu = 0;
  for (let i = 27; i < REGULAR_KIND_COUNT; i++) {
    if (counts[i] >= 3) melds++;
    else if (counts[i] === 2) tatsu++;
  }
  return { melds, tatsu };
}

function bestValueWithoutPair(counts: readonly number[], requiredMelds: number): number {
  const s0 = getSuitBestTatsu(counts, 0);
  const s1 = getSuitBestTatsu(counts, 9);
  const s2 = getSuitBestTatsu(counts, 18);
  const honor = getHonorMeldsAndTatsu(counts);

  let maxVal = 0;
  for (let m0 = 0; m0 <= 5; m0++) {
    if (s0[m0] < 0) continue;
    for (let m1 = 0; m0 + m1 <= 5; m1++) {
      if (s1[m1] < 0) continue;
      for (let m2 = 0; m0 + m1 + m2 <= 5; m2++) {
        if (s2[m2] < 0) continue;
        const totalMelds = Math.min(requiredMelds, m0 + m1 + m2 + honor.melds);
        const rawTatsu = s0[m0] + s1[m1] + s2[m2] + honor.tatsu;
        const usableTatsu = Math.min(rawTatsu, requiredMelds - totalMelds);
        const val = 2 * totalMelds + usableTatsu;
        if (val > maxVal) maxVal = val;
      }
    }
  }
  return maxVal;
}

/**
 * Computes Ligu Ligu (嚦咕嚦咕: 7 pairs + 1 triplet, 8 distinct kinds, concealed) shanten.
 * Returns -1 for a complete Ligu hand, 0 for tenpai, etc.
 */
export function calculateLiguShantenFromCounts(
  counts: readonly number[],
  openMeldCount: number,
): number {
  if (openMeldCount !== 0) return 99;
  let pairOrMore = 0;
  let hasTriplet = 0;
  let distinct = 0;
  for (let k = 0; k < REGULAR_KIND_COUNT; k++) {
    const c = counts[k];
    if (c >= 1) distinct++;
    if (c >= 2) pairOrMore++;
    if (c >= 3) hasTriplet = 1;
  }
  return 8 - Math.min(8, pairOrMore) - hasTriplet + Math.max(0, 8 - distinct);
}

/**
 * Computes shanten from a 34-slot tile count array.
 * Returns -1 for a complete winning hand, 0 for tenpai, 1 for 1-shanten, etc.
 */
export function calculateShantenFromCounts(
  countsInput: readonly number[],
  openMeldCount: number,
  allowLigu = false,
): number {
  const requiredMelds = TOTAL_MELDS_TW16 - openMeldCount;
  if (requiredMelds === 0) {
    if (countsInput.some((count) => count >= 2)) return -1;
    return countsInput.some((count) => count === 1) ? 0 : 1;
  }

  const counts = countsInput.slice();
  let best = bestValueWithoutPair(counts, requiredMelds);

  for (let p = 0; p < REGULAR_KIND_COUNT; p++) {
    if (counts[p] < 2) continue;
    counts[p] -= 2;
    const val = 1 + bestValueWithoutPair(counts, requiredMelds);
    counts[p] += 2;
    if (val > best) best = val;
  }

  let standardShanten = 2 * requiredMelds - best;
  // A quad can be split into a pung and an isolated tile by the shape
  // search. An impossible fifth copy must not make that hand tenpai.
  if (standardShanten === 0 && counts.includes(4) &&
      counts.reduce((n, c) => n + c, 0) === requiredMelds * 3 + 1) {
    const hasWait = counts.some((count, kind) => {
      if (count === 4) return false;
      counts[kind]++;
      const wins = hasValidDecomposition(counts, requiredMelds);
      counts[kind]--;
      return wins;
    });
    if (!hasWait) standardShanten = 1;
  }
  if (allowLigu && openMeldCount === 0) {
    return Math.min(standardShanten, calculateLiguShantenFromCounts(countsInput, openMeldCount));
  }
  return standardShanten;
}

export function calculateShanten(
  handTileIds: readonly TileId[],
  openMeldCount: number,
  allowLigu = false,
): number {
  const counts = countTiles(handTileIds);
  return calculateShantenFromCounts(counts, openMeldCount, allowLigu);
}
