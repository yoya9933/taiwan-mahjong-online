import { useEffect, useState } from 'react';
import type { BotDifficulty } from '../../ai';
import { MATCH_FORMATS, type MatchFormat } from '../../engine/match';
import { soundEngine } from '../audio/soundEngine';
import { CHARACTERS, getCharacterById } from '../characters';
import type { MatchSettings, RulePresetKey } from '../useSinglePlayerGame';

interface LobbyScreenProps {
  initialSettings: MatchSettings;
  onlineError?: string | null;
  replayNotice?: string | null;
  onlineStatus?: 'idle' | 'connecting' | 'connected' | 'reconnecting';
  onStartMatch: (settings: MatchSettings) => void;
  onCreateOnlineRoom: (name: string, characterId: string) => void;
  onJoinOnlineRoom: (roomCode: string, name: string, characterId: string) => void;
  onOpenReplayList?: () => void;
}

const DIFFICULTIES: Array<{ key: BotDifficulty; label: string; desc: string }> = [
  { key: 'easy', label: '簡單', desc: '輕鬆休閒 · 熟悉牌型' },
  { key: 'normal', label: '普通', desc: '向聽＋有效進張最佳化' },
  { key: 'hard', label: '困難', desc: '後期風險與牌型偏好' },
];

const PRESETS: Array<{ key: RulePresetKey; label: string; desc: string }> = [
  { key: 'standard', label: '標準台灣 16 張', desc: '正花算台 · 連 N 拉 N · 嚦咕 8 台 · 可多響' },
  { key: 'casual', label: '輕鬆歡樂場', desc: '見花算台 · 嚦咕 8 台 · 免過水限制' },
  { key: 'competitive', label: '競技嚴格場', desc: '正花算台 · 嚴格過水 · 截胡制 · 無嚦咕' },
];

export function LobbyScreen({
  initialSettings,
  onlineError,
  replayNotice,
  onlineStatus = 'idle',
  onStartMatch,
  onCreateOnlineRoom,
  onJoinOnlineRoom,
  onOpenReplayList,
}: LobbyScreenProps) {
  const [mode, setMode] = useState<'single' | 'online'>('single');
  const isPages = window.location.hostname.endsWith('.github.io');
  const onlineUrl = 'https://taiwan-mahjong-online.sean8411.workers.dev/';
  const [playerCharacterId, setPlayerCharacterId] = useState(initialSettings.playerCharacterId);
  const [difficulty, setDifficulty] = useState<BotDifficulty>(initialSettings.difficulty);
  const [rulePreset, setRulePreset] = useState<RulePresetKey>(initialSettings.rulePreset);
  const [matchFormat, setMatchFormat] = useState<MatchFormat>(initialSettings.matchFormat ?? 'free');
  const [nickname, setNickname] = useState('玩家');
  const [roomCodeInput, setRoomCodeInput] = useState('');

  // Auto-detect ?room=XXXXXX invite link
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('room');
    if (code && /^[A-Za-z0-9]{6}$/.test(code.trim())) {
      if (isPages) {
        window.location.replace(onlineUrl + '?room=' + encodeURIComponent(code.trim().toUpperCase()));
        return;
      }
      setRoomCodeInput(code.trim().toUpperCase());
      setMode('online');
    }
  }, [isPages, onlineUrl]);

  const activeChar = getCharacterById(playerCharacterId);
  const isBusy = onlineStatus === 'connecting' || onlineStatus === 'reconnecting';

  return (
    <main className="lobby-shell">
      {replayNotice && <div className="shared-replay-notice" role="status">{replayNotice}</div>}
      <div className="lobby-ambient-glow" aria-hidden="true" />
      <section className="lobby-showcase-layout">
        {/* Left: Anime Character Hero Stage */}
        <aside
          className="lobby-hero-stage"
          style={{
            background: `radial-gradient(circle at 50% 35%, ${activeChar.accentColor}cc 0%, rgba(11, 24, 34, 0.94) 76%)`,
            borderColor: `${activeChar.secondaryColor}88`,
          }}
        >
          <div className="hero-ornament-top" aria-hidden="true">
            <span>❖ 出戰雀士 ❖</span>
          </div>

          <div className="hero-portrait-frame">
            {activeChar.portraitUrl ? (
              <img
                key={activeChar.id}
                src={activeChar.portraitUrl}
                alt={activeChar.name}
                className="hero-portrait-img"
              />
            ) : (
              <div className="hero-monogram">{activeChar.monogram}</div>
            )}
          </div>

          <div className="hero-caption">
            <span
              className="hero-title-tag"
              style={{
                borderColor: activeChar.secondaryColor,
                color: activeChar.secondaryColor,
              }}
            >
              {activeChar.title}
            </span>
            <h2 className="hero-char-name">{activeChar.name}</h2>
            <p className="hero-quote">「{activeChar.quotes.selfDraw}」</p>
          </div>
        </aside>

        {/* Right: Lacquer & Gold Frosted Match Setup */}
        <div className="lobby-panel">
          <header className="lobby-header">
            <span className="badge">144 張含花牌 · 台灣十六張正統規則</span>
            <h1>雀華 · 台灣十六張麻將</h1>
            <p className="subtitle">2.5D 日系動漫牌桌 · 立體方位音效 · 單機 AI 與多人連線開房</p>

            <div className="mode-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'single'}
                className={`mode-tab ${mode === 'single' ? 'is-active' : ''}`}
                onClick={() => setMode('single')}
              >
                單人對戰 AI
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'online'}
                className={`mode-tab ${mode === 'online' ? 'is-active' : ''}`}
                onClick={() => { if (isPages) window.location.assign(onlineUrl); else setMode('online'); }}
              >
                {isPages ? '前往多人對戰網站 ↗' : '線上多人開房'}
              </button>
            </div>
          </header>

          <div className="lobby-section">
            <h2>選擇雀士角色</h2>
            <div className="char-strip">
              {CHARACTERS.map((char) => {
                const selected = char.id === playerCharacterId;
                return (
                  <button
                    key={char.id}
                    type="button"
                    className={`char-card ${selected ? 'is-selected' : ''}`}
                    onClick={() => {
                      soundEngine.unlock();
                      soundEngine.playTileSelect();
                      setPlayerCharacterId(char.id);
                    }}
                  >
                    <div
                      className="char-avatar"
                      style={{
                        borderColor: selected ? '#fde047' : char.secondaryColor,
                        background: `linear-gradient(145deg, ${char.accentColor}, #0d1b26)`,
                      }}
                    >
                      {char.portraitUrl ? (
                        <img src={char.portraitUrl} alt={char.name} />
                      ) : (
                        <span>{char.monogram}</span>
                      )}
                    </div>
                    <div className="char-meta">
                      <strong>{char.name}</strong>
                      <small>{char.title}</small>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {mode === 'single' ? (
            <>
              <div className="lobby-options-row">
                <div className="lobby-section">
                  <h2>對局難度</h2>
                  <div className="option-list">
                    {DIFFICULTIES.map((d) => (
                      <button
                        key={d.key}
                        type="button"
                        className={`option-pill ${difficulty === d.key ? 'is-selected' : ''}`}
                        onClick={() => {
                          soundEngine.unlock();
                          soundEngine.playTileHover();
                          setDifficulty(d.key);
                        }}
                      >
                        <strong>{d.label}</strong>
                        <span>{d.desc}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="lobby-section">
                  <h2>規則模板</h2>
                  <div className="option-list">
                    {PRESETS.map((p) => (
                      <button
                        key={p.key}
                        type="button"
                        className={`option-pill ${rulePreset === p.key ? 'is-selected' : ''}`}
                        onClick={() => {
                          soundEngine.unlock();
                          soundEngine.playTileHover();
                          setRulePreset(p.key);
                        }}
                      >
                        <strong>{p.label}</strong>
                        <span>{p.desc}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <label className="match-format-select">
                <span>對局賽制</span>
                <select value={matchFormat} onChange={e => setMatchFormat(e.target.value as MatchFormat)}>
                  {Object.entries(MATCH_FORMATS).map(([id,label]) => <option key={id} value={id}>{label}</option>)}
                </select>
              </label>
              <footer className="lobby-footer">
                {onOpenReplayList && (
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={onOpenReplayList}
                  >
                    歷史牌譜
                  </button>
                )}
                <button
                  type="button"
                  className="btn-start"
                  onClick={() => {
                    soundEngine.unlock();
                    soundEngine.playTileSelect();
                    onStartMatch({ playerCharacterId, difficulty, rulePreset, matchFormat });
                  }}
                >
                  <span>開桌對局</span>
                </button>
              </footer>
            </>
          ) : (
            <div className="online-setup-box">
              {onlineError && <div className="error-banner">{onlineError}</div>}

              <div className="online-field">
                <label htmlFor="nickname-input">你的暱稱</label>
                <input
                  id="nickname-input"
                  type="text"
                  maxLength={16}
                  value={nickname}
                  onChange={(e) => setNickname(e.target.value)}
                  placeholder="輸入對戰暱稱"
                />
              </div>

              <div className="online-actions-grid">
                <div className="online-action-card">
                  <h3>建立新房間</h3>
                  <p>產生 6 碼房號與邀請連結，可 1–4 人入座，空位自動補 AI。</p>
                  <button
                    type="button"
                    className="btn-start"
                    disabled={isBusy}
                    onClick={() => onCreateOnlineRoom(nickname, playerCharacterId)}
                  >
                    {isBusy ? '連線中...' : '建立線上房間'}
                  </button>
                </div>

                <div className="online-action-card">
                  <h3>輸入房號加入</h3>
                  <input
                    type="text"
                    maxLength={6}
                    value={roomCodeInput}
                    onChange={(e) => setRoomCodeInput(e.target.value.toUpperCase())}
                    placeholder="輸入 6 碼房號"
                    className="room-code-input"
                  />
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={isBusy || roomCodeInput.trim().length !== 6}
                    onClick={() => onJoinOnlineRoom(roomCodeInput, nickname, playerCharacterId)}
                  >
                    加入房間
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </section>
    </main>
  );
}
