import { useState } from 'react';
import { tileKindOf, type PlayerAction, type PlayerView } from '../../engine';
import { TileBadge } from './TileBadge';

interface ActionBarProps {
  view: PlayerView;
  onAction: (action: PlayerAction) => void;
}

export function ActionBar({ view, onAction }: ActionBarProps) {
  const [showChowPicker, setShowChowPicker] = useState(false);

  const legal = view.legalActions;
  const mySeat = view.viewerSeat;
  const isHumanSelfTurn = view.phase === 'self_action' && view.turn === mySeat;
  const isHumanClaimTurn =
    view.phase === 'claim_window' &&
    view.pendingClaim !== null &&
    view.pendingClaim.eligibleSeats.includes(mySeat) &&
    !view.pendingClaim.respondedSeats.includes(mySeat);

  if (!isHumanSelfTurn && !isHumanClaimTurn) {
    return null;
  }

  const winAction = legal.find((a) => a.type === 'win_self' || a.type === 'win_discard');
  const kongAction = legal.find(
    (a) => a.type === 'kong_concealed' || a.type === 'kong_added' || a.type === 'kong_exposed',
  );
  const pungAction = legal.find((a) => a.type === 'pung');
  const chowActions = legal.filter(
    (a): a is Extract<PlayerAction, { type: 'chow' }> => a.type === 'chow',
  );
  const passAction = legal.find((a) => a.type === 'pass');

  if (!winAction && !kongAction && !pungAction && chowActions.length === 0 && !passAction) {
    return null;
  }

  const targetKind = view.pendingClaim ? tileKindOf(view.pendingClaim.targetTile) : null;

  return (
    <div className="action-bar-wrap">
      {showChowPicker && chowActions.length > 1 && targetKind !== null && (
        <div className="chow-picker">
          <span className="chow-picker-label">選擇吃牌組合</span>
          <div className="chow-groups">
            {chowActions.map((c, idx) => {
              const kinds = [...c.tiles.map(tileKindOf), targetKind].sort((a, b) => a - b);
              return (
                <button
                  key={idx}
                  type="button"
                  className="chow-choice-btn"
                  onClick={() => {
                    setShowChowPicker(false);
                    onAction(c);
                  }}
                >
                  {kinds.map((k, ki) => (
                    <TileBadge key={ki} kind={k} size="sm" highlight={k === targetKind} />
                  ))}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="action-bar">
        {chowActions.length === 1 && (
          <div className="oct-wrap oct-glow-coral">
            <button
              type="button"
              className="oct-btn oct-coral"
              onClick={() => onAction(chowActions[0])}
            >
              吃
            </button>
          </div>
        )}

        {chowActions.length > 1 && (
          <div className="oct-wrap oct-glow-coral">
            <button
              type="button"
              className="oct-btn oct-coral"
              onClick={() => setShowChowPicker((v) => !v)}
            >
              吃
            </button>
          </div>
        )}

        {pungAction && (
          <div className="oct-wrap oct-glow-gold">
            <button
              type="button"
              className="oct-btn oct-gold"
              onClick={() => onAction(pungAction)}
            >
              碰
            </button>
          </div>
        )}

        {kongAction && (
          <div className="oct-wrap oct-glow-cyan">
            <button
              type="button"
              className="oct-btn oct-cyan"
              onClick={() => onAction(kongAction)}
            >
              槓
            </button>
          </div>
        )}

        {winAction && (
          <div className="oct-wrap oct-glow-win">
            <button
              type="button"
              className="oct-btn oct-win"
              onClick={() => onAction(winAction)}
            >
              {winAction.type === 'win_self' ? '自摸' : '胡'}
            </button>
          </div>
        )}

        {passAction && (
          <button
            type="button"
            className="act-btn act-pass"
            onClick={() => {
              setShowChowPicker(false);
              onAction(passAction);
            }}
          >
            過
          </button>
        )}
      </div>
    </div>
  );
}
