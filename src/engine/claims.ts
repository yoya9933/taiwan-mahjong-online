import { canWinHand } from './hand/winCheck';
import {
  nextSeat,
  seatDistanceCCW,
  type ClaimResponseAction,
  type ClaimWindow,
  type PlayerState,
  type RoundState,
  type Seat,
} from './state';
import { isSuit, tileKindOf, type TileId } from './tiles';

export function drawableRemaining(state: RoundState): number {
  const unallocated = state.wallTail - state.wallHead + 1;
  return Math.max(0, unallocated - state.config.reservedWallTiles);
}

export function getChowOptionsForSeat(
  player: PlayerState,
  targetTile: TileId,
): Array<[TileId, TileId]> {
  const targetKind = tileKindOf(targetTile);
  if (!isSuit(targetKind)) return [];

  const rank = targetKind % 9;
  const patterns: Array<[number, number]> = [];
  if (rank >= 2) patterns.push([targetKind - 2, targetKind - 1]);
  if (rank >= 1 && rank <= 7) patterns.push([targetKind - 1, targetKind + 1]);
  if (rank <= 6) patterns.push([targetKind + 1, targetKind + 2]);

  const firstIdByKind = new Map<number, TileId>();
  for (let i = 0; i < player.hand.length; i++) {
    const id = player.hand[i];
    const k = tileKindOf(id);
    if (!firstIdByKind.has(k)) {
      firstIdByKind.set(k, id);
    }
  }

  const options: Array<[TileId, TileId]> = [];
  for (const [k1, k2] of patterns) {
    const id1 = firstIdByKind.get(k1);
    const id2 = firstIdByKind.get(k2);
    if (id1 !== undefined && id2 !== undefined) {
      options.push([id1, id2]);
    }
  }
  return options;
}

export function getClaimOptionsForSeat(
  state: RoundState,
  seat: Seat,
  fromSeat: Seat,
  targetTile: TileId,
  kind: 'discard' | 'rob_kong',
): ClaimResponseAction[] {
  if (seat === fromSeat) return [];

  const player = state.players[seat];
  const targetKind = tileKindOf(targetTile);
  const actions: ClaimResponseAction[] = [];

  if (!player.furitenUntilDraw) {
    const testHand = [...player.hand, targetTile];
    if (canWinHand(testHand, player.melds.length, state.config.allowLigu)) {
      actions.push({ type: 'win_discard', seat });
    }
  }

  // Only a win can interrupt an added kong or the final discard.
  const canDraw = drawableRemaining(state) > 0;
  if (kind === 'rob_kong' || (!canDraw && state.config.lastDiscardWinOnly)) {
    return actions;
  }

  const matchingIds: TileId[] = [];
  for (let i = 0; i < player.hand.length; i++) {
    if (tileKindOf(player.hand[i]) === targetKind) {
      matchingIds.push(player.hand[i]);
    }
  }

  if (matchingIds.length >= 3 && canDraw) {
    actions.push({
      type: 'kong_exposed',
      seat,
      tiles: [matchingIds[0], matchingIds[1], matchingIds[2]],
    });
  }

  if (matchingIds.length >= 2) {
    actions.push({
      type: 'pung',
      seat,
      tiles: [matchingIds[0], matchingIds[1]],
    });
  }

  if (seat === nextSeat(fromSeat, 1)) {
    const chowPairs = getChowOptionsForSeat(player, targetTile);
    for (const pair of chowPairs) {
      actions.push({
        type: 'chow',
        seat,
        tiles: pair,
      });
    }
  }

  return actions;
}

export function buildClaimWindow(
  state: RoundState,
  fromSeat: Seat,
  targetTile: TileId,
  kind: 'discard' | 'rob_kong',
  addedKongMeldIndex?: number,
): ClaimWindow | null {
  const eligibleSeats: Seat[] = [];
  const winEligibleSeats: Seat[] = [];

  for (let offset = 1; offset <= 3; offset++) {
    const seat = nextSeat(fromSeat, offset);
    const options = getClaimOptionsForSeat(state, seat, fromSeat, targetTile, kind);
    if (options.length > 0) {
      eligibleSeats.push(seat);
      if (options.some((opt) => opt.type === 'win_discard')) {
        winEligibleSeats.push(seat);
      }
    }
  }

  if (eligibleSeats.length === 0) {
    return null;
  }

  return {
    kind,
    fromSeat,
    targetTile,
    addedKongMeldIndex,
    eligibleSeats,
    winEligibleSeats,
    responses: {},
  };
}

export type ClaimResolution =
  | { kind: 'win'; winners: Seat[] }
  | { kind: 'meld'; action: Extract<ClaimResponseAction, { type: 'kong_exposed' | 'pung' | 'chow' }> }
  | { kind: 'none' };

export function resolveClaimResponses(window: ClaimWindow, allowMultiWin: boolean): ClaimResolution {
  const winSeats: Seat[] = [];
  let bestPungOrKong: Extract<ClaimResponseAction, { type: 'kong_exposed' | 'pung' }> | null = null;
  let chowAction: Extract<ClaimResponseAction, { type: 'chow' }> | null = null;

  for (const seat of window.eligibleSeats) {
    const resp = window.responses[seat];
    if (!resp || resp.type === 'pass') continue;

    if (resp.type === 'win_discard') {
      winSeats.push(seat);
    } else if (resp.type === 'kong_exposed' || resp.type === 'pung') {
      if (
        !bestPungOrKong ||
        seatDistanceCCW(window.fromSeat, seat) < seatDistanceCCW(window.fromSeat, bestPungOrKong.seat)
      ) {
        bestPungOrKong = resp;
      }
    } else if (resp.type === 'chow') {
      chowAction = resp;
    }
  }

  if (winSeats.length > 0) {
    winSeats.sort((a, b) => seatDistanceCCW(window.fromSeat, a) - seatDistanceCCW(window.fromSeat, b));
    return {
      kind: 'win',
      winners: allowMultiWin ? winSeats : [winSeats[0]],
    };
  }

  if (bestPungOrKong) {
    return { kind: 'meld', action: bestPungOrKong };
  }

  if (chowAction) {
    return { kind: 'meld', action: chowAction };
  }

  return { kind: 'none' };
}
