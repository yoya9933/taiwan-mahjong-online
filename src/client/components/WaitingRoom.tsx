import { useState } from 'react';
import type { BotDifficulty } from '../../ai';
import type { Seat } from '../../engine';
import { MATCH_FORMATS, type MatchFormat } from '../../engine/match';
import type { RoomSnapshot, RulePresetKey } from '../../shared/protocol';
import { getCharacterById } from '../characters';

interface WaitingRoomProps {
  room: RoomSnapshot;
  mySeat: Seat | null;
  error: string | null;
  onSit: (seat: Seat) => void;
  onToggleReady: (ready: boolean) => void;
  onUpdateConfig: (rulePreset: RulePresetKey, botDifficulty: BotDifficulty, matchFormat?: MatchFormat) => void;
  onStartMatch: () => void;
  onLeave: () => void;
}

const WIND_LABELS = ['東位', '南位', '西位', '北位'] as const;

export function WaitingRoom({
  room,
  mySeat,
  error,
  onSit,
  onToggleReady,
  onUpdateConfig,
  onStartMatch,
  onLeave,
}: WaitingRoomProps) {
  const [copied, setCopied] = useState(false);
  const isHost = mySeat === room.hostSeat;
  const myInfo = mySeat !== null ? room.seats[mySeat] : null;
  const humanCount = room.seats.filter((s) => s.kind === 'human').length;

  const copyInviteLink = async () => {
    const url = `${window.location.origin}${window.location.pathname}?room=${room.roomCode}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <main className="lobby-shell">
      <section className="waiting-room-panel">
        <header className="waiting-header">
          <div>
            <span className="badge">線上對戰等待室 · {humanCount} / 4 人 · 觀戰 {room.spectatorCount ?? 0} 人</span>
            <h1>房號：{room.roomCode}</h1>
          </div>
          <div className="waiting-header-actions">
            <button type="button" className="btn-secondary" onClick={copyInviteLink}>
              {copied ? '✓ 已複製邀請連結' : '複製邀請連結'}
            </button>
            <button type="button" className="btn-secondary" onClick={onLeave}>
              離開房間
            </button>
          </div>
        </header>

        {error && <div className="error-banner">{error}</div>}

        <div className="waiting-seats-grid">
          {room.seats.map((s) => {
            const char = getCharacterById(s.characterId);
            const isMe = s.seat === mySeat;
            const isSeatHost = s.seat === room.hostSeat && s.kind === 'human';

            return (
              <div
                key={s.seat}
                className={`waiting-seat-card ${s.kind === 'empty' ? 'is-empty' : ''} ${isMe ? 'is-me' : ''}`}
              >
                <div className="waiting-seat-top">
                  <span className="wind-medallion">{WIND_LABELS[s.seat][0]}</span>
                  <span className="waiting-seat-label">{WIND_LABELS[s.seat]}</span>
                  {isSeatHost && <span className="dealer-chip">房主</span>}
                </div>

                {s.kind === 'empty' ? (
                  <div className="waiting-empty-body">
                    <p>空位（開局自動補 AI）</p>
                    <button
                      type="button"
                      className="btn-sit"
                      disabled={mySeat === null}
                      onClick={() => onSit(s.seat)}
                    >
                      切換至此座位
                    </button>
                  </div>
                ) : (
                  <div className="waiting-occupant">
                    <div
                      className="char-avatar"
                      style={{
                        borderColor: char.secondaryColor,
                        background: `linear-gradient(145deg, ${char.accentColor}, #0d1b26)`,
                      }}
                    >
                      {char.portraitUrl ? (
                        <img src={char.portraitUrl} alt={char.name} />
                      ) : (
                        <span>{char.monogram}</span>
                      )}
                    </div>
                    <div className="waiting-occupant-meta">
                      <strong>
                        {s.name}
                        {isMe ? ' (你)' : ''}
                      </strong>
                      <small>{char.name}</small>
                      <span className={`ready-pill ${s.ready ? 'is-ready' : ''}`}>
                        {!s.connected ? '斷線中' : s.ready ? '✓ 已準備' : '等待準備'}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="waiting-config-bar">
          <label>
            <span>對局賽制</span>
            <select disabled={!isHost} value={room.matchFormat ?? 'free'}
              onChange={e => onUpdateConfig(room.rulePreset, room.botDifficulty, e.target.value as MatchFormat)}>
              {Object.entries(MATCH_FORMATS).map(([id,label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          </label>
          <label>
            <span>規則模板</span>
            <select
              disabled={!isHost}
              value={room.rulePreset}
              onChange={(e) =>
                onUpdateConfig(e.target.value as RulePresetKey, room.botDifficulty, room.matchFormat)
              }
            >
              <option value="standard">標準台灣 16 張</option>
              <option value="casual">輕鬆歡樂場</option>
              <option value="competitive">競技嚴格場</option>
            </select>
          </label>
          <label>
            <span>補位 AI 難度</span>
            <select
              disabled={!isHost}
              value={room.botDifficulty}
              onChange={(e) =>
                onUpdateConfig(room.rulePreset, e.target.value as BotDifficulty, room.matchFormat)
              }
            >
              <option value="easy">簡單</option>
              <option value="normal">普通</option>
              <option value="hard">困難</option>
            </select>
          </label>
        </div>

        <footer className="waiting-footer">
          {mySeat === null ? <span className="waiting-host-note">觀戰席 · 等待房主開始對局</span> : isHost ? (
            <button type="button" className="btn-start" onClick={onStartMatch}>
              開始對局（空位補 AI）
            </button>
          ) : (
            <button
              type="button"
              className="btn-start"
              onClick={() => onToggleReady(!(myInfo?.ready ?? false))}
            >
              {myInfo?.ready ? '取消準備' : '準備完成'}
            </button>
          )}
        </footer>
      </section>
    </main>
  );
}
