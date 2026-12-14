import { drawableRemaining, getClaimOptionsForSeat } from './claims';
import { canWinHand } from './hand/winCheck';
import { getWaitingTiles } from './hand/waits';
import { calculateShanten } from './hand/shanten';
import { canDeclareFirstTurn } from './firstTurn';
import type { PlayerAction, RoundState, Seat } from './state';
import { tileKindOf, type TileId } from './tiles';

export function getLegalActions(state: RoundState, seat: Seat): PlayerAction[] {
  if (state.phase === 'round_over') return [];

  if (state.phase === 'claim_window') {
    const window = state.pendingClaim;
    if (!window) return [];
    if (!window.eligibleSeats.includes(seat)) return [];
    if (window.responses[seat] !== undefined) return [];

    const options = getClaimOptionsForSeat(
      state,
      seat,
      window.fromSeat,
      window.targetTile,
      window.kind,
    );
    return [...options, { type: 'pass', seat }];
  }

  // self_action
  if (state.turn !== seat) return [];

  const player = state.players[seat];
  const actions: PlayerAction[] = [];

  if (canWinHand(player.hand, player.melds.length, state.config.allowLigu)) {
    actions.push({ type: 'win_self', seat });
  }

  // Once declared, the concealed hand is locked. This table rule does not
  // allow even wait-preserving kongs after declaration.
  if (player.readyDeclaration) {
    if (state.lastDrawnTile !== null && player.hand.includes(state.lastDrawnTile)) {
      actions.push({ type: 'discard', seat, tile: state.lastDrawnTile });
    }
    return actions;
  }

  if (drawableRemaining(state) > 0) {
    const byKind = new Map<number, TileId[]>();
    for (let i = 0; i < player.hand.length; i++) {
      const id = player.hand[i];
      const kind = tileKindOf(id);
      let list = byKind.get(kind);
      if (!list) {
        list = [];
        byKind.set(kind, list);
      }
      list.push(id);
    }

    for (const [, ids] of byKind) {
      if (ids.length === 4) {
        actions.push({
          type: 'kong_concealed',
          seat,
          tiles: [ids[0], ids[1], ids[2], ids[3]],
        });
      }
    }

    const pungKinds = new Set<number>();
    for (const meld of player.melds) {
      if (meld.kind === 'pung') {
        pungKinds.add(tileKindOf(meld.tiles[0]));
      }
    }
    for (const kind of pungKinds) {
      const ids = byKind.get(kind);
      if (ids && ids.length > 0) {
        actions.push({ type: 'kong_added', seat, tile: ids[0] });
      }
    }
  }

  const mayDeclare = drawableRemaining(state) > 0 && canDeclareFirstTurn(state, seat) &&
    calculateShanten(player.hand, 0, state.config.allowLigu) <= 0;
  const readyByKind = new Map<number, boolean>();
  for (let i = 0; i < player.hand.length; i++) {
    const tile = player.hand[i];
    actions.push({ type: 'discard', seat, tile });
    if (!mayDeclare) continue;
    const kind = tileKindOf(tile);
    let ready = readyByKind.get(kind);
    if (ready === undefined) {
      ready = getWaitingTiles(player.hand.filter(id => id !== tile), 0, state.config.allowLigu).length > 0;
      readyByKind.set(kind, ready);
    }
    if (ready) actions.push({ type: 'declare_ready', seat, tile });
  }

  return actions;
}

function sameTiles(a: readonly TileId[], b: readonly TileId[]): boolean {
  if (a.length !== b.length) return false;
  const sa = [...a].sort((x, y) => x - y);
  const sb = [...b].sort((x, y) => x - y);
  for (let i = 0; i < sa.length; i++) {
    if (sa[i] !== sb[i]) return false;
  }
  return true;
}

export function isSameAction(a: PlayerAction, b: PlayerAction): boolean {
  if (a.type !== b.type || a.seat !== b.seat) return false;
  switch (a.type) {
    case 'discard':
      return b.type === 'discard' && a.tile === b.tile;
    case 'declare_ready':
      return b.type === 'declare_ready' && a.tile === b.tile;
    case 'kong_added':
      return b.type === 'kong_added' && a.tile === b.tile;
    case 'kong_concealed':
      return b.type === 'kong_concealed' && sameTiles(a.tiles, b.tiles);
    case 'kong_exposed':
      return b.type === 'kong_exposed' && sameTiles(a.tiles, b.tiles);
    case 'pung':
      return b.type === 'pung' && sameTiles(a.tiles, b.tiles);
    case 'chow':
      return b.type === 'chow' && sameTiles(a.tiles, b.tiles);
    case 'win_self':
    case 'win_discard':
    case 'pass':
      return true;
  }
}
