import type { PlayerAction, PlayerView } from '../engine';

export interface AutoPlayOptions {
  drawDiscard: boolean;
  win: boolean;
  pass: boolean;
}

export const DEFAULT_AUTO_PLAY: AutoPlayOptions = {
  drawDiscard: false,
  win: false,
  pass: false,
};

// Only use actions supplied by the authoritative engine; never turn a win into a pass.
export function getAutoAction(view: PlayerView, options: AutoPlayOptions): PlayerAction | undefined {
  if (view.phase === 'round_over') return;
  const legal = view.legalActions;
  const win = legal.find(action => action.type === 'win_self' || action.type === 'win_discard');
  if (win) return options.win ? win : undefined;

  if (view.phase === 'claim_window') {
    return options.pass ? legal.find(action => action.type === 'pass') : undefined;
  }

  if (!options.drawDiscard || view.turn !== view.viewerSeat || view.lastDrawnTile === null) return;
  // Let the player decide whether to kong; after chow/pung there may be no drawn tile.
  if (legal.some(action => action.type === 'kong_added' || action.type === 'kong_concealed' || action.type === 'declare_ready')) return;
  return legal.find(action => action.type === 'discard' && action.tile === view.lastDrawnTile);
}
