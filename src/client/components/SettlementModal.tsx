import { useState } from 'react';
import {
  sortTileIds,
  tileKindOf,
  type PlayerView,
  type RoundSettlement,
  type Seat,
} from '../../engine';
import type { CharacterProfile } from '../characters';
import { rankMatch, type MatchStats } from '../../engine/match';
import { TileBadge } from './TileBadge';

interface SettlementModalProps {
  view: PlayerView;
  settlement: RoundSettlement;
  scores: [number, number, number, number];
  characters: [CharacterProfile, CharacterProfile, CharacterProfile, CharacterProfile];
  seatNames?: [string, string, string, string];
  canAdvance?: boolean;
  matchStats?: MatchStats;
  onOpenReplay?: () => void;
  onShareReplay?: () => Promise<string>;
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
  matchStats,
  onOpenReplay,
  onShareReplay,
  onNextRound,
  onLeave,
}: SettlementModalProps) {
  const isDraw = settlement.winType === 'exhaustive_draw';
  const mySeat = view.viewerSeat;

  const displayName = (seat: Seat) => seatNames?.[seat] || characters[seat].name;

  return (
    <div className="modal-backdrop">
      <section className="settlement-modal">
        <header className="settlement-header">
          <span className="badge">{isDraw ? '荒牌流局' : '對局結算'}</span>
          <h2>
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
                          {!view.spectator && w.winnerSeat === mySeat ? '（你）' : ''}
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
                    {!view.spectator && seat === mySeat ? ' (你)' : ''}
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

        {matchStats && (
          <section className="match-awards" aria-label="最終排名">
            <h2>對局完賽 · 最終排名</h2>
            <div className="match-podium">
              {rankMatch(scores, matchStats).map(row => (
                <article key={row.seat} className={`match-rank rank-${row.rank}`}>
                  <span className="match-rank-number">第 {row.rank} 名</span>
                  {characters[row.seat].portraitUrl && <img src={characters[row.seat].portraitUrl} alt="" />}
                  <strong>{displayName(row.seat)}</strong>
                  <b>{row.score.toLocaleString()}</b>
                  <small>胡牌率 {row.rounds ? Math.round(row.wins / row.rounds * 100) : 0}%</small>
                  <small>自摸 {row.selfDraws} · 放槍 {row.dealIns}</small>
                  <small>最高 {row.maxTai} 台</small>
                </article>
              ))}
            </div>
          </section>
        )}
        {onShareReplay && <ReplayShare onShare={onShareReplay} />}
        <footer className="settlement-footer">
          <button type="button" className="btn-secondary" onClick={onLeave}>
            返回大廳
          </button>
          {onOpenReplay && (
            <button type="button" className="btn-secondary" onClick={onOpenReplay}>
              觀看本局牌譜
            </button>
          )}
          {!matchStats && (canAdvance ? (
            <button type="button" className="btn-start" onClick={onNextRound}>
              繼續下一局
            </button>
          ) : (
            <span className="waiting-host-note">等待房主開啟下一局...</span>
          ))}
        </footer>
      </section>
    </div>
  );
}

function ReplayShare({ onShare }: { onShare: () => Promise<string> }) {
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  async function copyLink() {
    if (busy) return;
    setBusy(true);
    try {
      const link = url || await onShare();
      setUrl(link);
      try {
        await navigator.clipboard.writeText(link);
        setMessage('已複製分享連結');
      } catch {
        setMessage('請複製下方連結');
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '無法分享牌譜');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="replay-share">
      <button type="button" className="btn-secondary" disabled={busy} onClick={() => void copyLink()}>
        {busy ? '建立連結中…' : url ? '複製分享連結' : '分享公開牌譜'}
      </button>
      <small>只有已結算的本局會公開；玩家暱稱及房號不會包含於分享內容。</small>
      {url && <input aria-label="牌譜分享網址" readOnly value={url} onFocus={e => e.currentTarget.select()} />}
      {message && <small role="status">{message}</small>}
    </div>
  );
}
