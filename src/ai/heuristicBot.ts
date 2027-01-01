import {
  calculateShantenFromCounts,
  countTiles,
  isHonor,
  isSuit,
  rankOf,
  REGULAR_KIND_COUNT,
  suitOf,
  tileKindOf,
  type PlayerAction,
  type PlayerView,
  type TileId,
  type TileKind,
} from '../engine';
import type { BotDifficulty, MahjongBot } from './types';

function createRng(seed: number): () => number {
  let state = seed >>> 0 || 1;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967296;
  };
}

function visibleTileCounts(view: PlayerView): number[] {
  const seen = new Array<number>(REGULAR_KIND_COUNT).fill(0);
  for (const id of view.hand) {
    seen[tileKindOf(id)]++;
  }
  for (const p of view.players) {
    for (const d of p.discards) {
      seen[tileKindOf(d)]++;
    }
    for (const m of p.melds) {
      for (const id of m.tiles) {
        if (id !== null) {
          seen[tileKindOf(id)]++;
        }
      }
    }
  }
  return seen;
}

function tileIsolationPenalty(kind: TileKind, handCounts: readonly number[]): number {
  if (isHonor(kind)) {
    return handCounts[kind] >= 2 ? 4 : 0;
  }
  const r = rankOf(kind)!;
  let score = handCounts[kind] >= 2 ? 4 : 0;
  if (r >= 2 && handCounts[kind - 1] > 0) score += 3;
  if (r <= 8 && handCounts[kind + 1] > 0) score += 3;
  if (r >= 3 && handCounts[kind - 2] > 0) score += 1;
  if (r <= 7 && handCounts[kind + 2] > 0) score += 1;
  if (r >= 3 && r <= 7) score += 1;
  return score;
}

function computeUkeire(
  handCountsAfterDiscard: number[],
  openMeldCount: number,
  currentShanten: number,
  seen: readonly number[],
  allowLigu: boolean,
): number {
  let ukeire = 0;
  for (let k = 0; k < REGULAR_KIND_COUNT; k++) {
    const remaining = 4 - seen[k];
    if (remaining <= 0) continue;
    handCountsAfterDiscard[k]++;
    const nextShanten = calculateShantenFromCounts(
      handCountsAfterDiscard,
      openMeldCount,
      allowLigu,
    );
    handCountsAfterDiscard[k]--;
    if (nextShanten < currentShanten) {
      ukeire += remaining;
    }
  }
  return ukeire;
}

function isValueHonor(kind: TileKind, view: PlayerView): boolean {
  if (kind >= 31 && kind <= 33) return true; // Dragons (中發白)
  const seatWindKind = 27 + ((view.viewerSeat - view.dealer + 4) % 4);
  const prevWindKind = 27 + view.prevailingWind;
  return kind === seatWindKind || kind === prevWindKind;
}

/**
 * River-reading defense score for discarding `kind` (positive = safer to discard, negative = dangerous).
 * Uses opponent threat levels, Genbutsu (現物), Suji (筋牌), Kabe (壁牌), and dead honors.
 */
function computeRiverSafetyBonus(
  kind: TileKind,
  shanten: number,
  view: PlayerView,
  seen: readonly number[],
): number {
  let totalThreat = 0;
  let safetyScore = 0;

  const lateFactor = view.remainingTiles < 20 ? 1.0 : view.remainingTiles < 36 ? 0.55 : 0.15;

  for (const p of view.players) {
    if (p.seat === view.viewerSeat) continue;

    // Estimate how likely this opponent is tenpai / near-tenpai
    let threat = lateFactor * 0.45;
    if (p.melds.length >= 3) threat += 0.75;
    else if (p.melds.length === 2) threat += 0.4;
    else if (p.melds.length === 1 && view.remainingTiles < 32) threat += 0.2;

    if (threat <= 0.12) continue;
    totalThreat += threat;

    const oppDiscardKinds = new Set(p.discards.map(tileKindOf));

    // 1. Genbutsu (現物): already discarded by this opponent
    if (oppDiscardKinds.has(kind)) {
      safetyScore += 70 * threat;
      continue;
    }

    // 2. Suji (筋牌): e.g. opponent discarded 4 -> 1 and 7 are safer
    if (isSuit(kind)) {
      const r = rankOf(kind)!;
      const sujiSafe =
        (r === 1 && oppDiscardKinds.has(kind + 3)) ||
        (r === 2 && oppDiscardKinds.has(kind + 3)) ||
        (r === 3 && oppDiscardKinds.has(kind + 3)) ||
        (r === 7 && oppDiscardKinds.has(kind - 3)) ||
        (r === 8 && oppDiscardKinds.has(kind - 3)) ||
        (r === 9 && oppDiscardKinds.has(kind - 3)) ||
        (r === 4 && oppDiscardKinds.has(kind - 3) && oppDiscardKinds.has(kind + 3)) ||
        (r === 5 && oppDiscardKinds.has(kind - 3) && oppDiscardKinds.has(kind + 3)) ||
        (r === 6 && oppDiscardKinds.has(kind - 3) && oppDiscardKinds.has(kind + 3));
      if (sujiSafe) {
        safetyScore += 22 * threat;
      }
    }
  }

  if (totalThreat <= 0.15) return 0;

  // 3. Kabe / No-Chance (壁牌): 4 visible copies of an adjacent number block sequences
  if (isSuit(kind)) {
    const r = rankOf(kind)!;
    const wallLeft = r >= 2 && seen[kind - 1] >= 4;
    const wallRight = r <= 8 && seen[kind + 1] >= 4;
    if ((r === 1 && wallRight) || (r === 9 && wallLeft)) {
      safetyScore += 32 * totalThreat;
    } else if ((r === 2 && wallRight) || (r === 8 && wallLeft)) {
      safetyScore += 22 * totalThreat;
    }
  } else if (seen[kind] >= 3) {
    // 3rd/4th honor is almost dead
    safetyScore += 28 * totalThreat;
  }

  // 4. Penalize pushing live middle tiles (3..7) when far from tenpai against threats
  if (isSuit(kind)) {
    const r = rankOf(kind)!;
    if (r >= 3 && r <= 7 && seen[kind] <= 1 && shanten >= 2) {
      safetyScore -= 38 * totalThreat;
    }
  }

  // Scale defense aggressiveness by our own distance to tenpai (push at 0-shanten, fold at >=2-shanten)
  const defenseWeight = shanten >= 3 ? 2.4 : shanten === 2 ? 1.6 : shanten === 1 ? 0.55 : 0.2;
  return safetyScore * defenseWeight;
}

/**
 * Expected Yaku / Tai retention penalty for discarding `kind`
 * (negative = strongly keep this tile because it supports a high-tai hand).
 */
function computeYakuDiscardPenalty(
  kind: TileKind,
  handCounts: readonly number[],
  view: PlayerView,
): number {
  let penalty = 0;
  const myMelds = view.players[view.viewerSeat].melds;

  // 1. Value Honors (中/發/白, Seat Wind, Prevailing Wind)
  if (isValueHonor(kind, view)) {
    if (handCounts[kind] >= 2) {
      penalty -= 38;
    } else if (view.remainingTiles > 42) {
      penalty -= 8;
    }
  }

  // 2. Flush (混一色 / 清一色) potential
  const suitTotals = { wan: 0, tong: 0, tiao: 0 };
  let honorTotal = 0;
  for (let k = 0; k < REGULAR_KIND_COUNT; k++) {
    const c = handCounts[k];
    if (c === 0) continue;
    if (isHonor(k)) honorTotal += c;
    else {
      const s = suitOf(k)!;
      suitTotals[s] += c;
    }
  }
  for (const m of myMelds) {
    for (const id of m.tiles) {
      if (id === null) continue;
      const k = tileKindOf(id);
      if (isHonor(k)) honorTotal++;
      else suitTotals[suitOf(k)!]++;
    }
  }

  const dominantSuit = (['wan', 'tong', 'tiao'] as const).reduce((best, cur) =>
    suitTotals[cur] > suitTotals[best] ? cur : best,
  );
  const dominantCount = suitTotals[dominantSuit];
  const flushScore = dominantCount + honorTotal;

  if (dominantCount >= 9 || flushScore >= 12) {
    if (isSuit(kind)) {
      if (suitOf(kind) === dominantSuit) {
        penalty -= dominantCount >= 11 ? 65 : 36;
      } else {
        // Off-suit tile: actively prefer discarding it to pursue flush!
        penalty += 45;
      }
    } else if (dominantCount >= 11 && !isValueHonor(kind, view) && handCounts[kind] === 1) {
      // Pure flush (清一色) push
      penalty += 24;
    }
  }

  // 3. All-Pungs (碰碰胡) potential when no open chows exist
  const hasOpenChow = myMelds.some((m) => m.kind === 'chow');
  if (!hasOpenChow) {
    let pairOrTripletCount = myMelds.length;
    for (let k = 0; k < REGULAR_KIND_COUNT; k++) {
      if (handCounts[k] >= 2) pairOrTripletCount++;
    }
    if (pairOrTripletCount >= 4 && handCounts[kind] >= 2) {
      penalty -= 26;
    }
  }

  return penalty;
}

function discardPriorityScore(
  kind: TileKind,
  shanten: number,
  ukeire: number,
  view: PlayerView,
  handCounts: readonly number[],
  seen: readonly number[],
  difficulty: BotDifficulty,
): number {
  // Lower shanten is overwhelmingly best; higher ukeire is second
  let score = -shanten * 10000 + ukeire * 100;

  // Slightly prefer discarding honors / terminals on ties
  if (isHonor(kind)) {
    score += 18;
  } else {
    const r = rankOf(kind)!;
    if (r === 1 || r === 9) score += 12;
    else if (r === 2 || r === 8) score += 6;
  }

  if (difficulty === 'hard') {
    score += computeRiverSafetyBonus(kind, shanten, view, seen);
    score += computeYakuDiscardPenalty(kind, handCounts, view);
  }

  return score;
}

function chooseBestDiscard(
  view: PlayerView,
  discardActions: Array<Extract<PlayerAction, { type: 'discard' }>>,
  seen: readonly number[],
  difficulty: BotDifficulty,
): Extract<PlayerAction, { type: 'discard' }> {
  if (discardActions.length === 0) {
    throw new Error('chooseBestDiscard requires at least one discard action');
  }
  const openMeldCount = view.players[view.viewerSeat].melds.length;
  const handCounts = countTiles(view.hand);

  const testedKinds = new Map<TileKind, number>();
  let bestAction = discardActions[0];
  let bestScore = -Infinity;

  for (const action of discardActions) {
    const kind = tileKindOf(action.tile);
    let score = testedKinds.get(kind);
    if (score === undefined) {
      handCounts[kind]--;
      const allowLigu = view.config.allowLigu;
      const shanten = calculateShantenFromCounts(handCounts, openMeldCount, allowLigu);
      const ukeire = computeUkeire(handCounts, openMeldCount, shanten, seen, allowLigu);
      handCounts[kind]++;
      score = discardPriorityScore(kind, shanten, ukeire, view, handCounts, seen, difficulty);
      testedKinds.set(kind, score);
    }
    if (score > bestScore) {
      bestScore = score;
      bestAction = action;
    }
  }

  return bestAction;
}

function evaluatePostClaimBestShanten(
  handIds: readonly TileId[],
  removedTiles: readonly TileId[],
  newOpenMeldCount: number,
  seen: readonly number[],
  allowLigu: boolean,
): { shanten: number; ukeire: number } {
  const remaining = handIds.filter((id) => !removedTiles.includes(id));
  const counts = countTiles(remaining);

  let bestShanten = 99;
  let bestUkeire = -1;
  const seenKinds = new Set<TileKind>();

  for (const id of remaining) {
    const k = tileKindOf(id);
    if (seenKinds.has(k)) continue;
    seenKinds.add(k);

    counts[k]--;
    const sh = calculateShantenFromCounts(counts, newOpenMeldCount, allowLigu);
    if (sh <= bestShanten) {
      const uk = computeUkeire(counts, newOpenMeldCount, sh, seen, allowLigu);
      if (sh < bestShanten || uk > bestUkeire) {
        bestShanten = sh;
        bestUkeire = uk;
      }
    }
    counts[k]++;
  }

  return { shanten: bestShanten, ukeire: bestUkeire };
}

export function createHeuristicBot(difficulty: BotDifficulty, seed = 42): MahjongBot {
  const rng = createRng(seed);

  return {
    difficulty,
    chooseAction(view: PlayerView): PlayerAction {
      const legal = view.legalActions;
      if (legal.length === 0) {
        throw new Error(`No legal actions for seat ${view.viewerSeat}`);
      }

      // Always win immediately
      const winAction = legal.find((a) => a.type === 'win_self' || a.type === 'win_discard');
      if (winAction) return winAction;

      if (difficulty === 'easy') {
        if (view.phase === 'claim_window') {
          const melds = legal.filter(
            (a) => a.type === 'pung' || a.type === 'chow' || a.type === 'kong_exposed',
          );
          if (melds.length > 0 && rng() < 0.25) {
            return melds[Math.floor(rng() * melds.length)];
          }
          return legal.find((a) => a.type === 'pass') ?? legal[0];
        }

        const discards = legal.filter(
          (a): a is Extract<PlayerAction, { type: 'discard' }> => a.type === 'discard',
        );
        if (discards.length === 0) return legal[0];
        const handCounts = countTiles(view.hand);
        let best = discards[0];
        let lowestKeep = Infinity;
        for (const d of discards) {
          const keep = tileIsolationPenalty(tileKindOf(d.tile), handCounts) + rng() * 3.5;
          if (keep < lowestKeep) {
            lowestKeep = keep;
            best = d;
          }
        }
        return best;
      }

      const seen = visibleTileCounts(view);
      const openMeldCount = view.players[view.viewerSeat].melds.length;

      if (view.phase === 'self_action') {
        const handCounts = countTiles(view.hand);
        const allowLigu = view.config.allowLigu;
        const currentShanten = calculateShantenFromCounts(handCounts, openMeldCount, allowLigu);

        // Check concealed/added kongs if they don't worsen shanten
        const kongs = legal.filter(
          (a): a is Extract<PlayerAction, { type: 'kong_concealed' | 'kong_added' }> =>
            a.type === 'kong_concealed' || a.type === 'kong_added',
        );
        for (const kong of kongs) {
          const removeSet = kong.type === 'kong_concealed' ? kong.tiles : [kong.tile];
          const remaining = view.hand.filter((id) => !removeSet.includes(id));
          const nextOpenMeldCount =
            kong.type === 'kong_added' ? openMeldCount : openMeldCount + 1;
          const nextShanten = calculateShantenFromCounts(
            countTiles(remaining),
            nextOpenMeldCount,
            allowLigu,
          );
          if (nextShanten <= currentShanten) {
            return kong;
          }
        }

        const discards = legal.filter(
          (a): a is Extract<PlayerAction, { type: 'discard' }> => a.type === 'discard',
        );
        if (discards.length === 0) return legal[0];
        return chooseBestDiscard(view, discards, seen, difficulty);
      }

      // claim_window (normal / hard)
      const passAction = legal.find((a) => a.type === 'pass') ?? legal[0];
      const baseCounts = countTiles(view.hand);
      const allowLigu = view.config.allowLigu;
      const baseShanten = calculateShantenFromCounts(baseCounts, openMeldCount, allowLigu);
      const baseUkeire = computeUkeire(baseCounts, openMeldCount, baseShanten, seen, allowLigu);

      let bestClaim: PlayerAction | null = null;
      let bestShanten = baseShanten;
      let bestUkeire = baseUkeire;

      for (const action of legal) {
        if (action.type === 'kong_exposed') {
          const remaining = view.hand.filter((id) => !action.tiles.includes(id));
          const sh = calculateShantenFromCounts(
            countTiles(remaining),
            openMeldCount + 1,
            allowLigu,
          );
          if (sh < bestShanten) {
            bestShanten = sh;
            bestClaim = action;
          }
        } else if (action.type === 'pung' || action.type === 'chow') {
          const res = evaluatePostClaimBestShanten(
            view.hand,
            action.tiles,
            openMeldCount + 1,
            seen,
            allowLigu,
          );
          const strictlyBetter = res.shanten < bestShanten;
          const sameTenpaiBetterWaits =
            res.shanten === 0 && bestShanten === 0 && res.ukeire > bestUkeire + 2;
          // Hard AI: pung value honors (三元牌/門風/圈風) even at equal shanten to secure +1/+2 tai
          const valueHonorPung =
            difficulty === 'hard' &&
            action.type === 'pung' &&
            isValueHonor(tileKindOf(action.tiles[0]), view) &&
            res.shanten <= bestShanten;

          if (strictlyBetter || sameTenpaiBetterWaits || valueHonorPung) {
            bestShanten = res.shanten;
            bestUkeire = res.ukeire;
            bestClaim = action;
          }
        }
      }

      return bestClaim ?? passAction;
    },
  };
}
