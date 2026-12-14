import { tileKindOf, type TileId } from '../../engine';
import type { WaitHint } from '../useSinglePlayerGame';
import { TileBadge } from './TileBadge';

interface TenpaiHintBarProps {
  selectedTileId: TileId | null;
  tenpaiHints: Map<TileId, WaitHint[]>;
}

export function TenpaiHintBar({ selectedTileId, tenpaiHints }: TenpaiHintBarProps) {
  if (selectedTileId === null) return null;
  const waits = tenpaiHints.get(selectedTileId);
  if (!waits || waits.length === 0) return null;

  const totalRemaining = waits.reduce((sum, w) => sum + w.remaining, 0);

  return (
    <div className="tenpai-hint-bar">
      <div className="tenpai-header">
        <span>打出</span>
        <TileBadge kind={tileKindOf(selectedTileId)} size="sm" />
        <span>聽牌</span>
        <b className="tenpai-sum">共餘 {totalRemaining} 張</b>
      </div>
      <div className="tenpai-waits">
        {waits.map((w) => (
          <div key={w.kind} className={`wait-card ${w.remaining === 0 ? 'is-empty' : ''}`}>
            <TileBadge kind={w.kind} size="md" />
            <span className="wait-count">{w.remaining} 張</span>
          </div>
        ))}
      </div>
    </div>
  );
}
