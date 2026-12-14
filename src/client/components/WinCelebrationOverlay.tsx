import { useEffect } from 'react';
import { tileKindOf, type PlayerView, type RoundSettlement } from '../../engine';
import type { CharacterProfile } from '../characters';
import { TileBadge } from './TileBadge';

interface WinCelebrationOverlayProps {
  view: PlayerView;
  settlement: RoundSettlement;
  characters: [CharacterProfile, CharacterProfile, CharacterProfile, CharacterProfile];
  seatNames?: [string, string, string, string];
  onComplete: () => void;
}

const SPARK_INDICES = Array.from({ length: 18 }, (_, i) => i);

export function WinCelebrationOverlay({
  view,
  settlement,
  characters,
  seatNames,
  onComplete,
}: WinCelebrationOverlayProps) {
  const isDraw = settlement.winType === 'exhaustive_draw';
  const durationMs = isDraw ? 1150 : 2050;

  useEffect(() => {
    const timer = window.setTimeout(onComplete, durationMs);
    return () => window.clearTimeout(timer);
  }, [durationMs, onComplete]);

  if (isDraw) {
    return (
      <div className="win-celebration-backdrop is-draw" onClick={onComplete} role="presentation">
        <div className="win-draw-ribbon">
          <span className="win-draw-sub">牌山耗盡</span>
          <h2 className="win-draw-title">荒牌流局</h2>
          <small className="win-skip-hint">點擊任意處繼續</small>
        </div>
      </div>
    );
  }

  const primary = settlement.winners[0];
  const winnerSeat = primary.winnerSeat;
  const char = characters[winnerSeat];
  const winnerName = seatNames?.[winnerSeat] || char.name;
  const winTileId = view.result?.winningTile;
  const isSelfDraw = settlement.winType === 'self_draw';
  const isEightFlowers = settlement.winType === 'eight_flowers';
  const isRobKong = settlement.winType === 'rob_kong';
  const isKongDraw = Boolean(view.result?.isKongDraw);

  const headline = isEightFlowers
    ? '八仙過海！'
    : isKongDraw
      ? '槓上開花！'
      : isRobKong
        ? '搶槓胡！'
        : settlement.winners.length > 1
          ? '一炮多響！'
          : isSelfDraw
            ? '自摸！'
            : '胡！';

  const topPatterns = primary.breakdown.items
    .slice()
    .sort((a, b) => b.tai - a.tai)
    .slice(0, 3);

  const quote = isSelfDraw || isEightFlowers ? char.quotes.selfDraw : char.quotes.winDiscard;

  return (
    <div className="win-celebration-backdrop" onClick={onComplete} role="presentation">
      <div className="win-sunburst" aria-hidden="true" />
      <div className="win-flash-veil" aria-hidden="true" />

      <div className="win-sparks-layer" aria-hidden="true">
        {SPARK_INDICES.map((i) => {
          const angle = (i * 360) / SPARK_INDICES.length;
          const dist = 160 + (i % 3) * 75;
          const delay = (i % 5) * 0.05;
          return (
            <span
              key={i}
              className={`win-spark ${i % 2 === 0 ? 'is-petal' : 'is-gold'}`}
              style={
                {
                  '--spark-angle': `${angle}deg`,
                  '--spark-dist': `${dist}px`,
                  '--spark-delay': `${delay}s`,
                } as React.CSSProperties
              }
            />
          );
        })}
      </div>

      <div className="win-stage">
        <div
          className="win-character-cutin"
          style={{
            borderColor: char.secondaryColor,
            background: `radial-gradient(circle at 50% 30%, ${char.accentColor}dd 0%, rgba(12, 22, 34, 0.96) 78%)`,
          }}
        >
          {char.portraitUrl ? (
            <img src={char.portraitUrl} alt={char.name} />
          ) : (
            <span className="win-char-monogram">{char.monogram}</span>
          )}
        </div>

        <div className="win-banner-core">
          <div className="win-speedlines" aria-hidden="true" />
          <div className="win-headline-row">
            <h1 className="win-headline">{headline}</h1>
            <div className="win-tai-badge">
              <strong>{primary.breakdown.totalTai}</strong>
              <span>台</span>
            </div>
          </div>

          <div className="win-winner-meta">
            <span className="win-winner-name">{winnerName}</span>
            <span className="win-winner-quote">「{quote}」</span>
          </div>

          <div className="win-showcase-strip">
            {winTileId !== undefined && (
              <div className="win-tile-spotlight">
                <TileBadge kind={tileKindOf(winTileId)} size="md" highlight />
              </div>
            )}
            <div className="win-pattern-chips">
              {topPatterns.length === 0 ? (
                <span className="win-pattern-chip">屁胡底台</span>
              ) : (
                topPatterns.map((p) => (
                  <span key={p.id} className="win-pattern-chip">
                    {p.name} <b>+{p.tai}</b>
                  </span>
                ))
              )}
            </div>
          </div>

          <small className="win-skip-hint">點擊任意處跳過演出</small>
        </div>
      </div>
    </div>
  );
}
