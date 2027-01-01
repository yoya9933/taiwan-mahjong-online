import {
  getWaitingTiles,
  REGULAR_KIND_COUNT,
  tileKindOf,
  type PlayerView,
  type TileId,
  type TileKind,
} from '../engine';

export interface WaitHint {
  kind: TileKind;
  remaining: number;
}

function computeVisibleCounts(view: PlayerView): number[] {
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
        if (id !== null) seen[tileKindOf(id)]++;
      }
    }
  }
  return seen;
}

export function computeTenpaiHints(playerView: PlayerView | null): Map<TileId, WaitHint[]> {
  const hints = new Map<TileId, WaitHint[]>();
  if (
    !playerView ||
    playerView.phase !== 'self_action' ||
    playerView.turn !== playerView.viewerSeat
  ) {
    return hints;
  }
  const melds = playerView.players[playerView.viewerSeat].melds;
  const seen = computeVisibleCounts(playerView);
  const cacheByKind = new Map<TileKind, WaitHint[]>();

  for (let i = 0; i < playerView.hand.length; i++) {
    const tileId = playerView.hand[i];
    const kind = tileKindOf(tileId);
    let cached = cacheByKind.get(kind);
    if (cached === undefined) {
      const remainingHand = [...playerView.hand.slice(0, i), ...playerView.hand.slice(i + 1)];
      const waits = getWaitingTiles(remainingHand, melds.length, playerView.config.allowLigu, melds);
      cached = waits.map((w) => ({
        kind: w,
        remaining: Math.max(0, 4 - seen[w]),
      }));
      cacheByKind.set(kind, cached);
    }
    if (cached.length > 0) {
      hints.set(tileId, cached);
    }
  }
  return hints;
}
