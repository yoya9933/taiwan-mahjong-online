import { tileLabel, type TileKind } from '../../engine';
import { getTileDataUrl } from '../table/tileArt';

interface TileBadgeProps {
  /** Pass `null` to render a concealed emerald tile-back (e.g. opponent 暗槓). */
  kind: TileKind | null;
  size?: 'sm' | 'md';
  highlight?: boolean;
}

export function TileBadge({ kind, size = 'md', highlight = false }: TileBadgeProps) {
  if (kind === null) {
    return (
      <span
        className={`ui-tile-badge ui-tile-${size} is-tile-back`}
        title="暗槓"
        aria-label="暗槓牌背"
      />
    );
  }

  const src = getTileDataUrl(kind);
  const label = tileLabel(kind);

  return (
    <span
      className={`ui-tile-badge ui-tile-${size} ${highlight ? 'is-win-highlight' : ''}`}
      title={label}
    >
      {src ? <img src={src} alt={label} draggable={false} /> : <span>{label}</span>}
    </span>
  );
}
