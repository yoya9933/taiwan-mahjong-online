import {
  sortTileIds,
  tileKindOf,
  type PlayerView,
  type RoundSettlement,
  type Seat,
} from '../../engine';
import type { CharacterProfile } from '../characters';
import { ModalShell } from './ModalShell';
import { TileBadge } from './TileBadge';

interface SettlementModalProps {
  view: PlayerView;
  settlement: RoundSettlement;
  scores: [number, number, number, number];
  characters: [CharacterProfile, CharacterProfile, CharacterProfile, CharacterProfile];
  seatNames?: [string, string, string, string];
  canAdvance?: boolean;
  onOpenReplay?: () => void;
  onNextRound: () => void;
  onLeave: () => void;
}

export function SettlementModal({
  view,
  settlement,
  scores,
  characters,
  seatNames,
  canAdvance = true,
  onOpenReplay,
  onNextRound,
  onLeave,
}: SettlementModalProps) {
  const isDraw = settlement.winType === 'exhaustive_draw';
  const mySeat = view.viewerSeat;

  const displayName = (seat: Seat) => seatNames?.[seat] || characters[seat].name;

  return (
    <ModalShell
      labelledBy="settlement-title"
      className="settlement-modal"
      onClose={onLeave}
    >
        <header className="settlement-header">
          <span className="badge">{isDraw ? '荒牌流局' : '對局結算'}</span>
          <h2 id="settlement-title">
            {isDraw
              ? '流局 · 剩餘 16 張海底保留牌'
              : settlement.winners.map((w) => `${displayName(w.winnerSeat)} 胡牌！`).join(' ／ ')}
          </h2>
        </header>

        {!isDraw && (
          <div className="winners-list">
            {settlement.winners.map((w) => {
              const p = view.players[w.winnerSeat];
              const char = characters[w.winnerSeat];
              const winTileId = view.result?.winningTile;
              const isSelfDraw = view.result?.winType === 'self_draw';
              const rawHand = p.hand ?? [];
              const sortedHand = sortTileIds(
                isSelfDraw && winTileId !== undefined
                  ? rawHand.filter((id) => id !== winTileId)
                  : rawHand,
              );

              return (
                <div key={w.winnerSeat} className="winner-card">
                  <div className="winner-top">
                    <div className="winner-identity">
                      {char.portraitUrl && (
                        <img
                          src={char.portraitUrl}
                          alt={char.name}
                          className="winner-mini-avatar"
                        />
                      )}
                      <div>
                        <strong>
                          {displayName(w.winnerSeat)}
                          {w.winnerSeat === mySeat ? '（你）' : ''}
                        </strong>
                        <small className="winner-quote">
                          「{isSelfDraw ? char.quotes.selfDraw : char.quotes.winDiscard}」
                        </small>
                      </div>
                    </div>
                    <span className="tai-total">{w.breakdown.totalTai} 台</span>
                  </div>

                  <div className="winner-tiles-showcase">
                    {p.melds.map((meld, mi) => (
                      <div key={mi} className="settlement-meld-group">
                        {meld.tiles.map((tid, ti) => (
                          <TileBadge
                            key={ti}
                            kind={tid === null ? null : tileKindOf(tid)}
                            size="sm"
                          />
                        ))}
                      </div>
                    ))}

                    <div className="settlement-hand-group">
                      {sortedHand.map((id) => (
                        <TileBadge key={id} kind={tileKindOf(id)} size="md" />
                      ))}
                    </div>

                    {winTileId !== undefined && (
                      <div className="settlement-win-tile-group">
                        <TileBadge kind={tileKindOf(winTileId)} size="md" highlight />
                      </div>
                    )}

                    {p.flowers.length > 0 && (
                      <div className="settlement-flower-group">
                        {p.flowers.map((fid) => (
                          <TileBadge key={fid} kind={tileKindOf(fid)} size="sm" />
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="tai-items">
                    {w.breakdown.items.length === 0 ? (
                      <span className="tai-chip">
                        屁胡底台 <b>+0</b>
                      </span>
                    ) : (
                      w.breakdown.items.map((item) => (
                        <span key={item.id} className="tai-chip">
                          {item.name} <b>+{item.tai} 台</b>
                        </span>
                      ))
                    )}
                    {w.paymentsFrom.some((pay) => pay.dealerExtraTai > 0) && (
                      <span className="tai-chip is-dealer">
                        莊家／連莊加台{' '}
                        <b>+{Math.max(...w.paymentsFrom.map((pay) => pay.dealerExtraTai))} 台</b>
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="deltas-grid">
          {([0, 1, 2, 3] as Seat[]).map((seat) => {
            const delta = settlement.netDeltas[seat];
            const char = characters[seat];
            return (
              <div key={seat} className="delta-row">
                <div className="delta-player">
                  {char.portraitUrl && <img src={char.portraitUrl} alt={char.name} />}
                  <span>
                    {displayName(seat)}
                    {seat === mySeat ? ' (你)' : ''}
                  </span>
                </div>
                <span className={delta > 0 ? 'pos' : delta < 0 ? 'neg' : 'neutral'}>
                  {delta > 0 ? `+${delta.toLocaleString()}` : delta.toLocaleString()}
                </span>
                <strong>{scores[seat].toLocaleString()}</strong>
              </div>
            );
          })}
        </div>

        <footer className="settlement-footer">
          <button type="button" className="btn-secondary" onClick={onLeave}>
            返回大廳
          </button>
          {onOpenReplay && (
            <button type="button" className="btn-secondary" onClick={onOpenReplay}>
              觀看本局牌譜
            </button>
          )}
          {canAdvance ? (
            <button type="button" className="btn-start" onClick={onNextRound}>
              繼續下一局
            </button>
          ) : (
            <span className="waiting-host-note">等待房主開啟下一局...</span>
          )}
        </footer>
    </ModalShell>
  );
}
