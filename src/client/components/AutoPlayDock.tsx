interface AutoPlayDockProps {
  autoTsumogiri: boolean;
  autoWin: boolean;
  autoPass: boolean;
  onToggleTsumogiri: () => void;
  onToggleWin: () => void;
  onTogglePass: () => void;
}

export function AutoPlayDock({
  autoTsumogiri,
  autoWin,
  autoPass,
  onToggleTsumogiri,
  onToggleWin,
  onTogglePass,
}: AutoPlayDockProps) {
  return (
    <div className="autoplay-dock" role="group" aria-label="輔助出牌開關">
      <button
        type="button"
        className={`autoplay-pill ${autoPass ? 'is-on' : ''}`}
        onClick={onTogglePass}
        title="自動跳過吃／碰／明槓（不會跳過胡牌）"
      >
        <span className="autoplay-dot" />
        不鳴牌
      </button>
      <button
        type="button"
        className={`autoplay-pill ${autoTsumogiri ? 'is-on' : ''}`}
        onClick={onToggleTsumogiri}
        title="輪到自己時自動打出剛摸到的牌（若可自摸會暫停）"
      >
        <span className="autoplay-dot" />
        自動摸切
      </button>
      <button
        type="button"
        className={`autoplay-pill is-win-pill ${autoWin ? 'is-on' : ''}`}
        onClick={onToggleWin}
        title="可自摸或胡牌時立即自動胡牌"
      >
        <span className="autoplay-dot" />
        自動胡牌
      </button>
    </div>
  );
}
