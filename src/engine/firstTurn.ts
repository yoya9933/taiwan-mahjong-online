import type { RoundState, Seat } from './state';

// Derive from authoritative melds and the existing deterministic action log.
// Do not use river length alone: claimed discards are removed from the river.
export function firstTurnIntact(state: RoundState): boolean {
  return state.pendingClaim?.kind !== 'rob_kong' &&
    state.players.every(player => player.melds.length === 0);
}
export function hasDiscarded(state: RoundState, seat: Seat): boolean {
  return state.players[seat].discards.length > 0 ||
    state.actionLog.some(action => action.seat === seat &&
      (action.type === 'discard' || action.type === 'declare_ready'));
}
export function canDeclareFirstTurn(state: RoundState, seat: Seat): boolean {
  return state.lastDrawnTile !== null && !state.players[seat].readyDeclaration &&
    !hasDiscarded(state, seat) && firstTurnIntact(state);
}
