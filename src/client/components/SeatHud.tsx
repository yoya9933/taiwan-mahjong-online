import type { ReactNode } from 'react';
import { MATCH_FORMATS, type MatchFormat } from '../../engine/match';
import { tileKindOf, type MeldKind, type PlayerView, type Seat } from '../../engine';
import type { CharacterProfile } from '../characters';
import { TileBadge } from './TileBadge';
import { STAMPS, type StampId } from '../../shared/stamps';
import { StampMenu } from './StampMenu';

interface SeatHudProps {
  view: PlayerView;
  scores: [number, number, number, number];
  characters: [CharacterProfile, CharacterProfile, CharacterProfile, CharacterProfile];
  seatNames?: [string, string, string, string];
  roomCode?: string | null;
  roundNumber: number;
  matchFormat?: MatchFormat;
  spectatorCount?: number;
  bgmEnabled: boolean;
  sfxEnabled: boolean;
  voiceEnabled: boolean;
  onToggleBgm: () => void;
  onToggleSfx: () => void;
  onToggleVoice: () => void;
  onLeave: () => void;
  autoPlayMenu?: ReactNode;
  stamps?: Partial<Record<Seat, StampId>>;
  onSendStamp?: (stampId: StampId) => void;
}

const WIND_LABELS = ['東', '南', '西', '北'] as const;

const REL_SEAT_CORNER_CLASSES: Record<Seat, string> = {
  0: 'seat-top-left',
  1: 'seat-mid-right is-mirrored',
  2: 'seat-top-right is-mirrored',
  3: 'seat-mid-left',
};

function meldTagLabel(kind: MeldKind): { text: string; cls: string } {
  switch (kind) {
    case 'chow':
      return { text: '吃', cls: 'tag-chow' };
    case 'pung':
      return { text: '碰', cls: 'tag-pung' };
    case 'kong_concealed':
      return { text: '暗槓', cls: 'tag-kong' };
    default:
      return { text: '槓', cls: 'tag-kong' };
  }
}

export function SeatHud({
  view,
  scores,
  characters,
  seatNames,
  roomCode,
  roundNumber,
  matchFormat,
  spectatorCount,
  bgmEnabled,
  sfxEnabled,
  voiceEnabled,
  onToggleBgm,
  onToggleSfx,
  onToggleVoice,
  autoPlayMenu,
  stamps,
  onSendStamp,
  onLeave,
}: SeatHudProps) {
  const mySeat = view.viewerSeat;

  return (
    <>
      <div className="top-bar-hud">
        <div className="round-plaque">
          {roomCode && (
            <>
              <span className="room-code-chip">房 {roomCode}</span>
              <span className="divider">|</span>
            </>
          )}
          {view.spectator && <span className="match-format-chip">觀戰</span>}
          {!!spectatorCount && <span className="match-format-chip" title="觀戰人數">觀 {spectatorCount}</span>}
          {matchFormat && matchFormat !== 'free' && <span className="match-format-chip">{MATCH_FORMATS[matchFormat].split('（')[0]}</span>}
          <span className="plaque-wind">
            {WIND_LABELS[view.prevailingWind]}風第 {roundNumber} 局
          </span>
          <span className="divider">|</span>
          <span className="tile-mini-icon" aria-hidden="true" />
          <span className="plaque-count">{view.remainingTiles}</span>
          {view.dealerStreak > 0 && (
            <>
              <span className="divider">|</span>
              <span className="streak-tag">
                連 {view.dealerStreak} 拉 {view.dealerStreak}
              </span>
            </>
          )}
        </div>

        <div className="top-bar-controls">
          <button
            type="button"
            className={`btn-audio ${bgmEnabled ? '' : 'is-muted'}`}
            onClick={onToggleBgm}
            title={bgmEnabled ? '關閉背景音樂 (B)' : '開啟背景音樂 (B)'}
          >
            {bgmEnabled ? '🎵 音樂' : '🎵 關'}
          </button>
          <button
            type="button"
            className={`btn-audio ${sfxEnabled ? '' : 'is-muted'}`}
            onClick={onToggleSfx}
            title={sfxEnabled ? '關閉音效 (M)' : '開啟音效 (M)'}
          >
            {sfxEnabled ? '🔊 音效' : '🔇 靜音'}
          </button>
          <button
            type="button"
            className={`btn-audio ${voiceEnabled ? '' : 'is-muted'}`}
            onClick={onToggleVoice}
            title={voiceEnabled ? '關閉喊牌語音' : '開啟喊牌語音'}
          >
            {voiceEnabled ? '🗣️ 語音' : '🗣️ 關'}
          </button>
          {autoPlayMenu}
          {onSendStamp && <StampMenu onSend={onSendStamp} />}
          <button type="button" className="btn-exit" onClick={onLeave}>
            大廳
          </button>
        </div>
      </div>

      {([0, 1, 2, 3] as Seat[]).map((seat) => {
        const relSeat = ((seat - mySeat + 4) % 4) as Seat;
        const char = characters[seat];
        const p = view.players[seat];
        const seatWind = ((seat - view.dealer + 4) % 4) as 0 | 1 | 2 | 3;
        const isTurn = view.turn === seat && view.phase !== 'round_over';
        const isDealer = view.dealer === seat;
        const displayName = seatNames?.[seat] || char.name;
        const stamp = stamps?.[seat];
        const showHudMeldDock = seat !== mySeat && (p.melds.length > 0 || p.flowers.length > 0);

        return (
          <div key={seat} className={`seat-anchor ${REL_SEAT_CORNER_CLASSES[relSeat]}`}>
            <div className={`seat-badge ${isTurn ? 'is-active-turn' : ''}`}>
              <div
                className="seat-avatar"
                style={{
                  borderColor: isTurn ? '#fde047' : char.secondaryColor,
                  background: `linear-gradient(145deg, ${char.accentColor}, #0d1b26)`,
                }}
              >
                {char.portraitUrl ? (
                  <img src={char.portraitUrl} alt={char.name} />
                ) : (
                  <span>{char.monogram}</span>
                )}
              </div>

              <div className="seat-info">
                <div className="seat-name-row">
                  <strong>{!view.spectator && seat === mySeat ? `${displayName} (你)` : displayName}</strong>
                  {isDealer && <span className="dealer-chip">莊</span>}
                  {p.readyDeclaration && <span className="dealer-chip">{p.readyDeclaration === 'heavenly' ? '天聽' : '地聽'}</span>}
                </div>
                <div className="seat-score-row">
                  <span className="coin-dot" aria-hidden="true" />
                  <span className="seat-score">{scores[seat].toLocaleString()}</span>
                </div>
              </div>

              <span className={`wind-medallion ${isDealer ? 'is-east' : ''}`}>
                {WIND_LABELS[seatWind]}
              </span>
            </div>

            {stamp && (
              <div className="seat-stamp-bubble" role="status" style={{ borderColor: char.secondaryColor }}>
                {char.portraitUrl && <img src={char.portraitUrl} alt="" />}
                <span><span className="stamp-sr-only">{displayName}：</span>{STAMPS[stamp]}</span>
              </div>
            )}
            {showHudMeldDock && (
              <div className="seat-melds-dock" aria-label={`${displayName} 副露與花牌`}>
                {p.melds.map((meld, mi) => {
                  const tag = meldTagLabel(meld.kind);
                  return (
                    <div key={mi} className="hud-meld-group">
                      <span className={`hud-meld-tag ${tag.cls}`}>{tag.text}</span>
                      <div className="hud-meld-tiles">
                        {meld.tiles.map((tid, ti) => (
                          <TileBadge
                            key={ti}
                            kind={tid === null ? null : tileKindOf(tid)}
                            size="md"
                            highlight={tid !== null && tid === meld.claimedTile}
                          />
                        ))}
                      </div>
                    </div>
                  );
                })}

                {p.flowers.length > 0 && (
                  <div className="hud-flower-group">
                    <span className="hud-meld-tag tag-flower">花</span>
                    <div className="hud-meld-tiles">
                      {p.flowers.map((fid) => (
                        <TileBadge key={fid} kind={tileKindOf(fid)} size="sm" />
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
    </>
  );
}
