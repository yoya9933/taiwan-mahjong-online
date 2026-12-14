import { useEffect, useState } from 'react';
import type { PlayerView } from '../../engine';

interface TurnPromptProps {
  view: PlayerView;
  isDealing?: boolean;
  turnDeadline?: number | null;
}

export function TurnPrompt({ view, isDealing = false, turnDeadline = null }: TurnPromptProps) {
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);

  useEffect(() => {
    if (!turnDeadline) {
      setSecondsLeft(null);
      return;
    }
    const update = () => {
      setSecondsLeft(Math.max(0, Math.ceil((turnDeadline - Date.now()) / 1000)));
    };
    update();
    const timer = window.setInterval(update, 250);
    return () => window.clearInterval(timer);
  }, [turnDeadline]);

  if (isDealing) {
    return (
      <div className="turn-prompt is-dealing" role="status" aria-live="polite">
        <span className="turn-spark" aria-hidden="true">❖</span>
        <span>開門發牌・理牌中...</span>
      </div>
    );
  }

  if (view.spectator) {
    if (view.phase === 'round_over') return null;
    return <div className="turn-prompt" role="status">
      <span>觀戰中 · {['東','南','西','北'][view.turn]}位行動</span>
      {secondsLeft !== null && <span className="turn-timer">{secondsLeft}s</span>}
    </div>;
  }

  const mySeat = view.viewerSeat;
  const isHumanSelfTurn = view.phase === 'self_action' && view.turn === mySeat;
  const isHumanClaimTurn =
    view.phase === 'claim_window' &&
    view.pendingClaim !== null &&
    view.pendingClaim.eligibleSeats.includes(mySeat) &&
    !view.pendingClaim.respondedSeats.includes(mySeat);

  if (isHumanSelfTurn) {
    return (
      <div className="turn-prompt is-self" role="status" aria-live="polite">
        <span className="turn-spark" aria-hidden="true">✦</span>
        <span>輪到你出牌</span>
        <small>點兩下或往上拖曳打出</small>
        {secondsLeft !== null && <span className="turn-timer">{secondsLeft}s</span>}
      </div>
    );
  }

  if (isHumanClaimTurn) {
    return (
      <div className="turn-prompt is-claim" role="status" aria-live="polite">
        <span className="turn-spark" aria-hidden="true">✦</span>
        <span>可宣告動作</span>
        <small>請選擇右下角按鈕或「過」</small>
        {secondsLeft !== null && <span className="turn-timer">{secondsLeft}s</span>}
      </div>
    );
  }

  return null;
}
