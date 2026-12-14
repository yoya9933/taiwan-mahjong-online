import { getLegalActions } from './actions';
import { drawableRemaining } from './claims';
import type { GameEvent, PlayerView, PublicMeld, PublicPlayerView, RoundState, Seat } from './state';
import { sortTileIds } from './tiles';

function projectMelds(
  state: RoundState,
  ownerSeat: Seat,
  viewerSeat: Seat | null,
): PublicMeld[] {
  const revealAll = state.phase === 'round_over' || ownerSeat === viewerSeat;
  return state.players[ownerSeat].melds.map((m) => {
    if (m.kind === 'kong_concealed' && !revealAll) {
      return {
        kind: m.kind,
        tiles: m.tiles.map(() => null),
        fromSeat: m.fromSeat,
        // No private tile identifiers in an opponent's concealed meld.
      };
    }
    return {
      kind: m.kind,
      tiles: [...m.tiles],
      fromSeat: m.fromSeat,
      claimedTile: m.claimedTile,
    };
  });
}

export function projectViewForSeat(state: RoundState, viewerSeat: Seat): PlayerView {
  return projectView(state, viewerSeat, false);
}

export function projectSpectatorView(state: RoundState): PlayerView {
  return projectView(state, 0, true);
}

function projectView(state: RoundState, viewerSeat: Seat, spectator: boolean): PlayerView {
  const revealAll = state.phase === 'round_over';

  const players = state.players.map((p): PublicPlayerView => {
    const showHand = revealAll || (!spectator && p.seat === viewerSeat);
    return {
      seat: p.seat,
      handCount: p.hand.length,
      ...(showHand ? { hand: sortTileIds(p.hand) } : {}),
      melds: projectMelds(state, p.seat, spectator ? null : viewerSeat),
      flowers: [...p.flowers],
      discards: [...p.discards],
      furitenUntilDraw: (showHand && p.furitenUntilDraw),
      readyDeclaration: p.readyDeclaration,
    };
  }) as [PublicPlayerView, PublicPlayerView, PublicPlayerView, PublicPlayerView];

  const pendingClaim = state.pendingClaim
    ? {
        kind: state.pendingClaim.kind,
        fromSeat: state.pendingClaim.fromSeat,
        targetTile: state.pendingClaim.targetTile,
        eligibleSeats: state.pendingClaim.eligibleSeats.filter((s) => !spectator && s === viewerSeat),
        respondedSeats: state.pendingClaim.eligibleSeats.filter(
          (s) => !spectator && s === viewerSeat && state.pendingClaim!.responses[s] !== undefined,
        ),
      }
    : null;

  return {
    viewerSeat,
    ...(spectator ? { spectator: true } : {}),
    dealer: state.dealer,
    dealerStreak: state.dealerStreak,
    prevailingWind: state.prevailingWind,
    turn: state.turn,
    phase: state.phase,
    remainingTiles: drawableRemaining(state),
    hand: spectator ? [] : sortTileIds(state.players[viewerSeat].hand),
    lastDrawnTile:
      !spectator && state.phase === 'self_action' && state.turn === viewerSeat ? state.lastDrawnTile : null,
    players,
    pendingClaim,
    legalActions: spectator ? [] : getLegalActions(state, viewerSeat),
    result: state.result ? { ...state.result, winners: [...state.result.winners] } : null,
    config: { ...state.config },
  };
}

// Public events are projected independently of the state snapshot. Keep the
// concealed-kong announcement (for audio/UI), never its tile identifiers.
export function projectEventsForSeat(
  events: readonly GameEvent[],
  viewerSeat: Seat | null,
  revealAll = false,
): GameEvent[] {
  if (revealAll) return [...events];
  return events
    .filter((event) => event.type !== 'player_passed' || event.seat === viewerSeat)
    .map((event) =>
      event.type === 'meld_declared' && event.kind === 'kong_concealed' && event.seat !== viewerSeat
        ? { type: 'meld_declared', kind: 'kong_concealed', seat: event.seat, tiles: [] }
        : event,
    );
}
