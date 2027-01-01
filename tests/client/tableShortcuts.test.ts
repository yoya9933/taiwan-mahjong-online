import { describe, expect, it, vi } from 'vitest';
import {
  handleTableShortcutKey,
  shouldIgnoreTableShortcut,
  type ShortcutTargetLike,
  type TableShortcutHandlerOptions,
} from '../../src/client/tableShortcuts';

function baseOptions(overrides: Partial<TableShortcutHandlerOptions> = {}): TableShortcutHandlerOptions {
  return {
    anyModalOpen: false,
    view: {
      viewerSeat: 0,
      phase: 'self_action',
      turn: 0,
      hand: [1, 2, 3],
      legalActions: [],
    },
    selectedTileId: 2,
    toggleSfx: vi.fn(),
    toggleBgm: vi.fn(),
    dispatch: vi.fn(),
    setSelectedTileId: vi.fn(),
    setHoveredTileId: vi.fn(),
    ...overrides,
  };
}

const modalButton: ShortcutTargetLike = {
  tagName: 'BUTTON',
  closest: () => ({}),
};

describe('live table keyboard shortcut guard', () => {
  it.each(['Enter', ' '])(
    'does not prevent default or discard when %s activates a reconnect alertdialog button',
    (key) => {
      const preventDefault = vi.fn();
      const options = baseOptions({ anyModalOpen: true });

      handleTableShortcutKey({ key, target: modalButton, preventDefault }, options);

      expect(preventDefault).not.toHaveBeenCalled();
      expect(options.dispatch).not.toHaveBeenCalled();
      expect(options.setHoveredTileId).not.toHaveBeenCalled();
      expect(options.setSelectedTileId).not.toHaveBeenCalled();
      expect(options.toggleSfx).not.toHaveBeenCalled();
      expect(options.toggleBgm).not.toHaveBeenCalled();
    },
  );

  it.each(['Enter', ' '])(
    'ignores %s on a focused button inside a modal even before the modal stack registers',
    (key) => {
      const preventDefault = vi.fn();
      const options = baseOptions({ anyModalOpen: false });

      handleTableShortcutKey({ key, target: modalButton, preventDefault }, options);

      expect(preventDefault).not.toHaveBeenCalled();
      expect(options.dispatch).not.toHaveBeenCalled();
    },
  );

  it('pauses arrow selection, escape, mute and bgm shortcuts while any modal is open', () => {
    const options = baseOptions({ anyModalOpen: true });

    for (const key of ['ArrowLeft', 'ArrowRight', 'Escape', 'm', 'M', 'b', 'B']) {
      const preventDefault = vi.fn();
      handleTableShortcutKey({ key, target: { tagName: 'BODY' }, preventDefault }, options);
      expect(preventDefault).not.toHaveBeenCalled();
    }

    expect(options.dispatch).not.toHaveBeenCalled();
    expect(options.setSelectedTileId).not.toHaveBeenCalled();
    expect(options.setHoveredTileId).not.toHaveBeenCalled();
    expect(options.toggleSfx).not.toHaveBeenCalled();
    expect(options.toggleBgm).not.toHaveBeenCalled();
  });

  it.each(['Enter', ' '])(
    'still discards the selected tile with %s when no modal is open',
    (key) => {
      const preventDefault = vi.fn();
      const options = baseOptions();

      handleTableShortcutKey({ key, target: { tagName: 'BODY' }, preventDefault }, options);

      expect(preventDefault).toHaveBeenCalledTimes(1);
      expect(options.setHoveredTileId).toHaveBeenCalledWith(null);
      expect(options.dispatch).toHaveBeenCalledWith({ type: 'discard', seat: 0, tile: 2 });
    },
  );

  it('still dispatches pass with Space outside modals during a claim window', () => {
    const preventDefault = vi.fn();
    const passAction = { type: 'pass' as const, seat: 0 as const };
    const options = baseOptions({
      view: {
        viewerSeat: 0,
        phase: 'claim_window',
        turn: 0,
        hand: [1, 2, 3],
        legalActions: [passAction],
      },
      selectedTileId: null,
    });

    handleTableShortcutKey({ key: ' ', target: { tagName: 'BODY' }, preventDefault }, options);

    expect(preventDefault).toHaveBeenCalledTimes(1);
    expect(options.dispatch).toHaveBeenCalledWith(passAction);
  });

  it('ignores shortcuts from editable controls even without a modal', () => {
    for (const tagName of ['INPUT', 'TEXTAREA', 'SELECT']) {
      expect(shouldIgnoreTableShortcut({ target: { tagName }, anyModalOpen: false })).toBe(true);
    }
    expect(shouldIgnoreTableShortcut({ target: { tagName: 'BODY' }, anyModalOpen: false })).toBe(false);
    expect(shouldIgnoreTableShortcut({ target: null, anyModalOpen: false })).toBe(false);
  });
});
