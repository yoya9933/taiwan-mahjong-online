import {
  calculateLiguShantenFromCounts,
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
  type PublicPlayerView,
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

/**
 * Aggregate shape connectivity of the tiles kept in hand. Higher is better:
 * pairs/triplets and connected suit tiles are worth retaining when shanten and
 * ukeire are otherwise tied.
 */
function handShapeValue(handCounts: readonly number[]): number {
  let value = 0;
  for (let k = 0; k < REGULAR_KIND_COUNT; k++) {
    const c = handCounts[k];
    if (c <= 0) continue;
    if (isHonor(k)) {
      if (c >= 3) value += 8;
      else if (c === 2) value += 4;
      continue;
    }
    const r = rankOf(k)!;
    if (c >= 3) value += 8;
    else if (c === 2) value += 4;
    if (r >= 2 && handCounts[k - 1] > 0) value += 3;
    if (r <= 8 && handCounts[k + 1] > 0) value += 3;
    if (r >= 3 && handCounts[k - 2] > 0) value += 1;
    if (r <= 7 && handCounts[k + 2] > 0) value += 1;
  }
  return value;
}

interface UkeireInfo {
  copies: number;
  kinds: number;
}

function computeUkeireInfo(
  handCountsAfterDiscard: number[],
  openMeldCount: number,
  currentShanten: number,
  seen: readonly number[],
  allowLigu: boolean,
): UkeireInfo {
  let copies = 0;
  let kinds = 0;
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
      copies += remaining;
      kinds++;
    }
  }
  return { copies, kinds };
}

function computeUkeire(
  handCountsAfterDiscard: number[],
  openMeldCount: number,
  currentShanten: number,
  seen: readonly number[],
  allowLigu: boolean,
): number {
  return computeUkeireInfo(
    handCountsAfterDiscard,
    openMeldCount,
    currentShanten,
    seen,
    allowLigu,
  ).copies;
}

function isValueHonor(kind: TileKind, view: PlayerView): boolean {
  if (kind >= 31 && kind <= 33) return true; // Dragons (red, green, white)
  const seatWindKind = 27 + ((view.viewerSeat - view.dealer + 4) % 4);
  const prevWindKind = 27 + view.prevailingWind;
  return kind === seatWindKind || kind === prevWindKind;
}

interface OpponentSafetyInfo {
  meldCount: number;
  discards: Set<TileKind>;
  baseThreat: number;
  suitCounts: Record<string, number>;
  meldTileCount: number;
  maxMeldSuitCount: number;
  pungLikeMelds: number;
}

interface SafetyContext {
  opponents: OpponentSafetyInfo[];
}

/**
 * Precomputes per-opponent river/meld data once per discard decision so that
 * safety scoring does not rebuild sets for every candidate tile.
 */
function buildSafetyContext(view: PlayerView): SafetyContext {
  const lateFactor =
    view.remainingTiles < 20
      ? 1.0
      : view.remainingTiles < 36
        ? 0.62
        : view.remainingTiles < 52
          ? 0.3
          : 0.12;

  const opponents: OpponentSafetyInfo[] = [];
  for (const p of view.players) {
    if (p.seat === view.viewerSeat) continue;

    const suitCounts: Record<string, number> = { wan: 0, tong: 0, tiao: 0 };
    let meldTileCount = 0;
    let pungLikeMelds = 0;
    for (const m of p.melds) {
      if (m.kind !== 'chow') pungLikeMelds++;
      for (const id of m.tiles) {
        if (id === null) continue;
        const suit = suitOf(tileKindOf(id));
        if (suit) {
          suitCounts[suit]++;
          meldTileCount++;
        }
      }
    }

    let baseThreat = lateFactor * 0.42;
    if (p.melds.length >= 4) baseThreat += 1.05;
    else if (p.melds.length === 3) baseThreat += 0.82;
    else if (p.melds.length === 2) baseThreat += 0.48;
    else if (p.melds.length === 1 && view.remainingTiles < 36) baseThreat += 0.22;
    if (p.discards.length >= 12) baseThreat += 0.12;

    opponents.push({
      meldCount: p.melds.length,
      discards: new Set(p.discards.map(tileKindOf)),
      baseThreat,
      suitCounts,
      meldTileCount,
      maxMeldSuitCount: Math.max(suitCounts.wan, suitCounts.tong, suitCounts.tiao),
      pungLikeMelds,
    });
  }
  return { opponents };
}

/**
 * Adjusts an opponent's threat level for discarding `kind` based on their open
 * melds. A player with multiple melds in one suit is likely chasing a flush,
 * while pungs signal an all-pungs or honor-heavy route.
 */
function openMeldThreatBias(opp: OpponentSafetyInfo, kind: TileKind): number {
  if (opp.meldCount === 0) return 1;

  let bias = 1;
  if (opp.meldTileCount >= 3) {
    if (opp.maxMeldSuitCount / opp.meldTileCount >= 0.65 && opp.meldCount >= 2) {
      if (isSuit(kind)) {
        const suit = suitOf(kind)!;
        bias *= opp.suitCounts[suit] === opp.maxMeldSuitCount ? 1.18 : 0.86;
      } else if (isHonor(kind)) {
        bias *= 1.06;
      }
    }
  }

  if (opp.pungLikeMelds === opp.meldCount && opp.meldCount >= 2) {
    if (isSuit(kind)) {
      const r = rankOf(kind)!;
      if (r >= 2 && r <= 8) bias *= 0.9;
    } else if (isHonor(kind)) {
      bias *= 1.12;
    }
  }

  return bias;
}

/**
 * River-reading defense score for discarding `kind` (positive = safer to discard, negative = dangerous).
 * Uses opponent threat estimation, open meld reads, genbutsu, suji, kabe, and live-tile danger weighting.
 */
function computeRiverSafetyBonus(
  kind: TileKind,
  shanten: number,
  safety: SafetyContext,
  seen: readonly number[],
): number {
  let totalThreat = 0;
  let safetyScore = 0;

  for (const opp of safety.opponents) {
    const threat = opp.baseThreat * openMeldThreatBias(opp, kind);
    if (threat <= 0.1) continue;
    totalThreat += threat;

    // 1. Genbutsu: already discarded by this opponent
    if (opp.discards.has(kind)) {
      safetyScore += 78 * threat;
      continue;
    }

    // 2. Suji: e.g. opponent discarded 4 -> 1 and 7 are safer
    if (isSuit(kind)) {
      const r = rankOf(kind)!;
      const sujiSafe =
        (r <= 3 && opp.discards.has(kind + 3)) ||
        (r >= 7 && opp.discards.has(kind - 3)) ||
        (r >= 4 &&
          r <= 6 &&
          opp.discards.has(kind - 3) &&
          opp.discards.has(kind + 3));
      if (sujiSafe) {
        safetyScore += 24 * threat;
      }
    } else if (seen[kind] >= 3) {
      // 3rd/4th honor is almost dead
      safetyScore += 32 * threat;
      continue;
    } else if (seen[kind] === 2) {
      safetyScore += 12 * threat;
    }
  }

  if (totalThreat <= 0.15) return 0;

  // 3. Kabe / No-Chance: 4 visible copies of an adjacent number block sequences
  if (isSuit(kind)) {
    const r = rankOf(kind)!;
    const wallLeft = r >= 2 && seen[kind - 1] >= 4;
    const wallRight = r <= 8 && seen[kind + 1] >= 4;
    if ((r === 1 && wallRight) || (r === 9 && wallLeft)) {
      safetyScore += 34 * totalThreat;
    } else if ((r === 2 && wallRight) || (r === 8 && wallLeft)) {
      safetyScore += 24 * totalThreat;
    } else if (
      (r >= 2 && r <= 8 && seen[kind - 1] >= 3) ||
      (r >= 1 && r <= 7 && seen[kind + 1] >= 3)
    ) {
      // One-chance: only a single copy remains to complete an adjacent sequence
      safetyScore += 10 * totalThreat;
    }
  }

  // 4. Penalize pushing live tiles when opponents may already be tenpai
  if (isSuit(kind)) {
    const r = rankOf(kind)!;
    if (r >= 3 && r <= 7) {
      if (seen[kind] <= 1) safetyScore -= 36 * totalThreat;
      else if (seen[kind] === 2) safetyScore -= 18 * totalThreat;
    } else if (r === 2 || r === 8) {
      if (seen[kind] <= 1) safetyScore -= 14 * totalThreat;
    } else if (seen[kind] <= 1) {
      safetyScore -= 6 * totalThreat;
    }
  } else if (seen[kind] <= 1) {
    // Live honors are dangerous pair/triplet waits once the river is deep
    safetyScore -= 20 * totalThreat;
  }

  // Scale defense aggressiveness by our own distance to tenpai (push at 0-shanten, fold at >=2-shanten)
  const defenseWeight = shanten >= 3 ? 1.5 : shanten === 2 ? 1.0 : shanten === 1 ? 0.35 : 0.15;
  return safetyScore * defenseWeight;
}

function isLiguRouteCompetitive(
  counts: readonly number[],
  openMeldCount: number,
  allowLigu: boolean,
  shanten: number,
): boolean {
  if (!allowLigu || openMeldCount !== 0) return false;
  const liguShanten = calculateLiguShantenFromCounts(counts, openMeldCount);
  return liguShanten <= 2 && liguShanten <= shanten;
}

/**
 * Expected Yaku / Tai retention penalty for discarding `kind`
 * (negative = strongly keep this tile because it supports a high-tai hand).
 * `postCounts` is the hand after removing the candidate discard tile.
 */
function computeYakuDiscardPenalty(
  kind: TileKind,
  postCounts: readonly number[],
  preCountOfKind: number,
  view: PlayerView,
  openMeldCount: number,
  chosenShanten: number,
  allowLigu: boolean,
): number {
  let penalty = 0;
  const myMelds = view.players[view.viewerSeat].melds;

  // 1. Value Honors (dragons, seat wind, prevailing wind)
  if (isValueHonor(kind, view)) {
    if (preCountOfKind >= 2 && postCounts[kind] < 2) {
      penalty -= 42;
    } else if (preCountOfKind === 1 && view.remainingTiles > 42) {
      penalty -= 8;
    }
  }

  // 2. Flush potential + 3. All-pungs potential share one pass over the kept hand.
  const suitTotals = { wan: 0, tong: 0, tiao: 0 };
  let honorTotal = 0;
  let pairOrTripletCount = myMelds.length;
  for (let k = 0; k < REGULAR_KIND_COUNT; k++) {
    const c = postCounts[k];
    if (c === 0) continue;
    if (c >= 2) pairOrTripletCount++;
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
  const offSuitCount = suitTotals.wan + suitTotals.tong + suitTotals.tiao - dominantCount;

  const pureFlushChase = offSuitCount === 0 && honorTotal <= 1 && dominantCount >= 12;
  const mixedFlushChase =
    !pureFlushChase && dominantCount + honorTotal >= 13 && offSuitCount <= 3;

  if (pureFlushChase && isSuit(kind)) {
    if (suitOf(kind) === dominantSuit) {
      penalty -= 52;
    } else {
      penalty += 72;
    }
  } else if (mixedFlushChase) {
    if (isSuit(kind)) {
      if (suitOf(kind) === dominantSuit) {
        penalty -= dominantCount >= 13 ? 46 : 30;
      } else {
        penalty += 56;
      }
    }
  }

  const hasOpenChow = myMelds.some((m) => m.kind === 'chow');
  if (!hasOpenChow && pairOrTripletCount >= 4) {
    if (preCountOfKind >= 2 && postCounts[kind] < 2) {
      penalty -= 26;
    } else if (preCountOfKind === 1) {
      penalty += 16;
    }
  }

  // 4. Ligu Ligu retention: never break pairs/triplets on a competitive ligu route
  if (isLiguRouteCompetitive(postCounts, openMeldCount, allowLigu, chosenShanten)) {
    if (preCountOfKind >= 2 && postCounts[kind] < 2) {
      penalty -= 48;
    }
    if (preCountOfKind === 1) {
      penalty += 14;
    }
  }

  return penalty;
}

function discardPriorityScore(
  kind: TileKind,
  preCount: number,
  postCounts: readonly number[],
  shanten: number,
  ukeire: UkeireInfo,
  view: PlayerView,
  seen: readonly number[],
  safety: SafetyContext,
  difficulty: BotDifficulty,
  openMeldCount: number,
  allowLigu: boolean,
): number {
  // Lower shanten is overwhelmingly best; higher ukeire is second
  let score = -shanten * 10000 + ukeire.copies * 100;

  // Slightly prefer discarding honors / terminals on ties
  if (isHonor(kind)) {
    score += 18;
  } else {
    const r = rankOf(kind)!;
    if (r === 1 || r === 9) score += 12;
    else if (r === 2 || r === 8) score += 6;
  }

  if (difficulty === 'hard') {
    // Tie-breakers (kept well below one ukeire copy so they never override real waits)
    score += Math.min(3, ukeire.kinds) * 2;
    score += Math.min(30, handShapeValue(postCounts)) * 0.2;
    if (preCount >= 2 && postCounts[kind] < 2) {
      score -= 4;
    }
    score += computeRiverSafetyBonus(kind, shanten, safety, seen);
    score += computeYakuDiscardPenalty(
      kind,
      postCounts,
      preCount,
      view,
      openMeldCount,
      shanten,
      allowLigu,
    );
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
  const allowLigu = view.config.allowLigu;
  const safety = difficulty === 'hard' ? buildSafetyContext(view) : { opponents: [] };

  const testedKinds = new Map<TileKind, number>();
  let bestAction = discardActions[0];
  let bestScore = -Infinity;

  for (const action of discardActions) {
    const kind = tileKindOf(action.tile);
    let score = testedKinds.get(kind);
    if (score === undefined) {
      const preCount = handCounts[kind];
      handCounts[kind]--;
      const shanten = calculateShantenFromCounts(handCounts, openMeldCount, allowLigu);
      const ukeire = computeUkeireInfo(handCounts, openMeldCount, shanten, seen, allowLigu);
      score = discardPriorityScore(
        kind,
        preCount,
        handCounts,
        shanten,
        ukeire,
        view,
        seen,
        safety,
        difficulty,
        openMeldCount,
        allowLigu,
      );
      handCounts[kind]++;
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

function opponentLikelyTenpai(view: PlayerView): boolean {
  for (const p of view.players) {
    if (p.seat === view.viewerSeat) continue;
    if (p.melds.length >= 2) return true;
    if (view.remainingTiles < 28 && p.melds.length >= 1) return true;
  }
  return false;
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
      const allowLigu = view.config.allowLigu;

      if (view.phase === 'self_action') {
        const handCounts = countTiles(view.hand);
        const currentShanten = calculateShantenFromCounts(handCounts, openMeldCount, allowLigu);

        // Check concealed/added kongs: pick the one that best preserves shanten and waits
        const kongs = legal.filter(
          (a): a is Extract<PlayerAction, { type: 'kong_concealed' | 'kong_added' }> =>
            a.type === 'kong_concealed' || a.type === 'kong_added',
        );
        let bestKong: Extract<PlayerAction, { type: 'kong_concealed' | 'kong_added' }> | null =
          null;
        let bestKongShanten = Infinity;
        let bestKongUkeire = -1;
        for (const kong of kongs) {
          if (difficulty === 'hard' && kong.type === 'kong_added' && opponentLikelyTenpai(view)) {
            // Avoid offering an added kong that a tenpai opponent can rob
            continue;
          }
          const removeSet = kong.type === 'kong_concealed' ? kong.tiles : [kong.tile];
          const remaining = view.hand.filter((id) => !removeSet.includes(id));
          const nextOpenMeldCount =
            kong.type === 'kong_added' ? openMeldCount : openMeldCount + 1;
          const nextCounts = countTiles(remaining);
          const nextShanten = calculateShantenFromCounts(
            nextCounts,
            nextOpenMeldCount,
            allowLigu,
          );
          if (nextShanten > currentShanten) continue;
          const nextUkeire = computeUkeire(
            nextCounts,
            nextOpenMeldCount,
            nextShanten,
            seen,
            allowLigu,
          );
          if (
            nextShanten < bestKongShanten ||
            (nextShanten === bestKongShanten && nextUkeire > bestKongUkeire)
          ) {
            bestKong = kong;
            bestKongShanten = nextShanten;
            bestKongUkeire = nextUkeire;
          }
        }
        if (bestKong) return bestKong;

        const discards = legal.filter(
          (a): a is Extract<PlayerAction, { type: 'discard' }> => a.type === 'discard',
        );
        if (discards.length === 0) return legal[0];
        return chooseBestDiscard(view, discards, seen, difficulty);
      }

      // claim_window (normal / hard)
      const passAction = legal.find((a) => a.type === 'pass') ?? legal[0];
      const baseCounts = countTiles(view.hand);
      const standardBaseShanten = calculateShantenFromCounts(baseCounts, openMeldCount, false);
      const baseShanten = calculateShantenFromCounts(baseCounts, openMeldCount, allowLigu);
      const baseUkeire = computeUkeire(baseCounts, openMeldCount, baseShanten, seen, allowLigu);

      // Opening a meld kills Ligu Ligu; preserve a competitive concealed ligu route.
      const liguShanten =
        allowLigu && openMeldCount === 0
          ? calculateLiguShantenFromCounts(baseCounts, openMeldCount)
          : 99;
      const preserveLigu =
        difficulty === 'hard' &&
        openMeldCount === 0 &&
        liguShanten <= 2 &&
        liguShanten <= standardBaseShanten;
      if (preserveLigu) {
        return passAction;
      }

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
          const sameShantenBigUkeireGain =
            difficulty === 'hard' &&
            res.shanten === bestShanten &&
            res.shanten <= 1 &&
            res.ukeire >= bestUkeire + 6;
          // Hard AI: pung value honors (dragons/seat wind/prevailing wind) even at equal shanten to secure +1/+2 tai
          const valueHonorPung =
            difficulty === 'hard' &&
            action.type === 'pung' &&
            isValueHonor(tileKindOf(action.tiles[0]), view) &&
            res.shanten <= bestShanten &&
            res.ukeire >= bestUkeire - 2;

          if (
            strictlyBetter ||
            sameTenpaiBetterWaits ||
            sameShantenBigUkeireGain ||
            valueHonorPung
          ) {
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
