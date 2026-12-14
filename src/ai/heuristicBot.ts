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
  if (r >= 3 && r <= 7) score += 1; // middle tiles slightly preferred to keep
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

function discardPriorityScore(
  kind: TileKind,
  shanten: number,
  ukeire: number,
  view: PlayerView,
  handCounts: readonly number[],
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
    // Defense: if late in wall and still >= 2-shanten, prefer safe tiles already discarded by others
    if (view.remainingTiles < 24 && shanten >= 2) {
      let safeHits = 0;
      for (const p of view.players) {
        if (p.seat === view.viewerSeat) continue;
        if (p.discards.some((d) => tileKindOf(d) === kind)) {
          safeHits++;
        }
      }
      score += safeHits * 45;
    }

    // Suit concentration bonus (nudge away from breaking dominant suit when tied)
    if (isSuit(kind)) {
      const s = suitOf(kind)!;
      const start = s === 'wan' ? 0 : s === 'tong' ? 9 : 18;
      let suitTotal = 0;
      for (let i = start; i < start + 9; i++) {
        suitTotal += handCounts[i];
      }
      if (suitTotal >= 8) {
        score -= 20;
      }
    }
  }

  return score;
}

function chooseBestDiscard(
  view: PlayerView,
  discardActions: Array<Extract<PlayerAction, { type: 'discard' }>>,
  seen: readonly number[],
  difficulty: BotDifficulty,
): Extract<PlayerAction, { type: 'discard' }> {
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
      score = discardPriorityScore(kind, shanten, ukeire, view, handCounts, difficulty);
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
): { shanten: number; ukeire: number } {
  const remaining = handIds.filter((id) => !removedTiles.includes(id));
  const counts = countTiles(remaining);

  if (newOpenMeldCount === 5) {
    // 1 tile left -> must discard 1? No, after pung/chow you have 1 tile + wait, wait: 16 tiles total!
    // After 5th meld, remaining hand has 2 tiles -> discard 1 leaves 1 tile waiting for pair!
  }

  let bestShanten = 99;
  let bestUkeire = -1;
  const seenKinds = new Set<TileKind>();

  for (const id of remaining) {
    const k = tileKindOf(id);
    if (seenKinds.has(k)) continue;
    seenKinds.add(k);

    counts[k]--;
    const sh = calculateShantenFromCounts(counts, newOpenMeldCount, false);
    if (sh < bestShanten || (sh === bestShanten && sh <= 1)) {
      const uk = computeUkeire(counts, newOpenMeldCount, sh, seen, false);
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
          const melds = legal.filter((a) => a.type === 'pung' || a.type === 'chow');
          if (melds.length > 0 && rng() < 0.25) {
            return melds[Math.floor(rng() * melds.length)];
          }
          return legal.find((a) => a.type === 'pass') ?? legal[0];
        }

        const discards = legal.filter(
          (a): a is Extract<PlayerAction, { type: 'discard' }> => a.type === 'discard',
        );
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
          const nextShanten = calculateShantenFromCounts(
            countTiles(remaining),
            openMeldCount + 1,
            false,
          );
          if (nextShanten <= currentShanten) {
            return kong;
          }
        }

        const discards = legal.filter(
          (a): a is Extract<PlayerAction, { type: 'discard' }> => a.type === 'discard',
        );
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
          const sh = calculateShantenFromCounts(countTiles(remaining), openMeldCount + 1);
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
          );
          const strictlyBetter = res.shanten < bestShanten;
          const sameTenpaiBetterWaits =
            res.shanten === 0 && bestShanten === 0 && res.ukeire > bestUkeire + 2;

          if (strictlyBetter || sameTenpaiBetterWaits) {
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
