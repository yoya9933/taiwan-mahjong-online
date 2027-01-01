import type { PlayerAction, PlayerView, TileId } from '../engine';

export const MODAL_SHORTCUT_SELECTOR = '[aria-modal="true"], [role="dialog"], [role="alertdialog"]';

export interface ShortcutTargetLike {
  tagName?: string;
  closest?: (selector: string) => unknown;
}

export interface TableShortcutGuardInput {
  target: ShortcutTargetLike | null;
  anyModalOpen: boolean;
}

export interface TableShortcutKeyEvent {
  key: string;
  target: ShortcutTargetLike | null;
  preventDefault(): void;
}

export interface TableShortcutHandlerOptions {
  anyModalOpen: boolean;
  view: Pick<PlayerView, 'viewerSeat' | 'phase' | 'turn' | 'hand' | 'legalActions'>;
  selectedTileId: TileId | null;
  toggleSfx: () => void;
  toggleBgm: () => void;
  dispatch: (action: PlayerAction) => void;
  setSelectedTileId: (tile: TileId | null) => void;
  setHoveredTileId: (tile: TileId | null) => void;
}

export function shouldIgnoreTableShortcut({ target, anyModalOpen }: TableShortcutGuardInput): boolean {
  if (anyModalOpen) return true;
  if (!target) return false;

  const tagName = target.tagName?.toUpperCase();
  if (tagName === 'INPUT' || tagName === 'TEXTAREA' || tagName === 'SELECT') {
    return true;
  }

  return Boolean(target.closest?.(MODAL_SHORTCUT_SELECTOR));
}

export function handleTableShortcutKey(
  event: TableShortcutKeyEvent,
  options: TableShortcutHandlerOptions,
): void {
  if (shouldIgnoreTableShortcut({ target: event.target, anyModalOpen: options.anyModalOpen })) {
    return;
  }

  if (event.key === 'm' || event.key === 'M') {
    options.toggleSfx();
    return;
  }
  if (event.key === 'b' || event.key === 'B') {
    options.toggleBgm();
    return;
  }

  const { view } = options;
  const mySeat = view.viewerSeat;

  if (view.phase === 'claim_window') {
    if (event.key === 'Escape' || event.key === ' ') {
      const passAction = view.legalActions.find((action) => action.type === 'pass');
      if (passAction) {
        event.preventDefault();
        options.dispatch(passAction);
      }
    }
    return;
  }

  if (view.phase === 'self_action' && view.turn === mySeat) {
    const hand = view.hand;
    if (hand.length === 0) return;

    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      const currentIndex =
        options.selectedTileId !== null ? hand.indexOf(options.selectedTileId) : -1;
      const nextIndex =
        currentIndex === -1
          ? event.key === 'ArrowLeft'
            ? hand.length - 1
            : 0
          : (currentIndex + (event.key === 'ArrowRight' ? 1 : -1) + hand.length) % hand.length;
      options.setSelectedTileId(hand[nextIndex]);
    } else if (event.key === 'Enter' || event.key === ' ') {
      if (options.selectedTileId !== null && hand.includes(options.selectedTileId)) {
        event.preventDefault();
        options.setHoveredTileId(null);
        options.dispatch({ type: 'discard', seat: mySeat, tile: options.selectedTileId });
      }
    } else if (event.key === 'Escape') {
      options.setSelectedTileId(null);
    }
  }
}
