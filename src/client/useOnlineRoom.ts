import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { BotDifficulty } from '../ai';
import type { MatchFormat } from '../engine/match';
import {
  getWaitingTiles,
  REGULAR_KIND_COUNT,
  tileKindOf,
  type GameEvent,
  type PlayerAction,
  type PlayerView,
  type RoundSettlement,
  type Seat,
  type TileId,
  type TileKind,
} from '../engine';
import type {
  C2SMessage,
  RoomSnapshot,
  RulePresetKey,
  S2CMessage,
} from '../shared/protocol';
import { isStampId, STAMP_DISPLAY_MS, type StampId } from '../shared/stamps';
import { soundEngine } from './audio/soundEngine';
import { getCharacterById, type CharacterProfile } from './characters';
import { saveReplay, type ReplayRecord } from './replay/replayStore';
import type { CalloutInfo, LastDiscardInfo, WaitHint } from './useSinglePlayerGame';

const SESSION_KEY = 'twmj_online_session';

interface StoredSession {
  roomCode: string;
  token: string;
  name: string;
  characterId: string;
}

function readStoredSession(): StoredSession | null {
  try {
    const raw = window.sessionStorage.getItem(SESSION_KEY);
    return raw ? (JSON.parse(raw) as StoredSession) : null;
  } catch {
    return null;
  }
}

function writeStoredSession(session: StoredSession | null): void {
  try {
    if (!session) window.sessionStorage.removeItem(SESSION_KEY);
    else window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    // Ignore storage errors
  }
}

function computeVisibleCounts(view: PlayerView): number[] {
  const seen = new Array<number>(REGULAR_KIND_COUNT).fill(0);
  for (const id of view.hand) {
    seen[tileKindOf(id)]++;
  }
  for (const p of view.players) {
    for (const d of p.discards) {
      seen[tileKindOf(d)]++;
    }
    for (const m of p.melds) {
      for (const id of m.tiles) {
        if (id !== null) seen[tileKindOf(id)]++;
      }
    }
  }
  return seen;
}

function playOnlineEventsAudio(
  events: GameEvent[],
  characters: [CharacterProfile, CharacterProfile, CharacterProfile, CharacterProfile],
  viewerSeat: Seat,
): void {
  let hasDiscard = false;
  let flowerCount = 0;

  for (const ev of events) {
    if (ev.type === 'tile_discarded') {
      hasDiscard = true;
      const relSeat = ((ev.seat - viewerSeat + 4) % 4) as Seat;
      soundEngine.playTileDiscard(relSeat, 0);
    } else if (ev.type === 'meld_declared') {
      const relSeat = ((ev.seat - viewerSeat + 4) % 4) as Seat;
      const meldSound = ev.kind === 'chow' ? 'chow' : ev.kind === 'pung' ? 'pung' : 'kong';
      soundEngine.playMeldCall(meldSound, relSeat, characters[ev.seat].isFemale);
    } else if (ev.type === 'tile_drawn') {
      const relSeat = ((ev.seat - viewerSeat + 4) % 4) as Seat;
      soundEngine.playTileDraw(relSeat, hasDiscard ? 0.14 : 0.02);
    } else if (ev.type === 'flower_replaced') {
      const relSeat = ((ev.seat - viewerSeat + 4) % 4) as Seat;
      soundEngine.playFlower(relSeat, (hasDiscard ? 0.2 : 0.06) + flowerCount * 0.12);
      flowerCount++;
    } else if (ev.type === 'self_win') {
      const label = ev.isEightFlowers ? '八仙過海' : ev.isKongDraw ? '槓上開花' : '自摸';
      soundEngine.playWinFanfare(label, characters[ev.seat].isFemale);
    } else if (ev.type === 'claimed_win') {
      const winner = ev.winners[0];
      const label = ev.isRobKong ? '搶槓胡' : '胡牌';
      soundEngine.playWinFanfare(label, characters[winner].isFemale);
    } else if (ev.type === 'exhaustive_draw') {
      soundEngine.playExhaustiveDraw();
    }
  }
}

function deriveCallout(
  events: GameEvent[],
  characters: [CharacterProfile, CharacterProfile, CharacterProfile, CharacterProfile],
): CalloutInfo | null {
  for (const ev of events) {
    if (ev.type === 'self_win') {
      const char = characters[ev.seat];
      return {
        seat: ev.seat,
        label: ev.isEightFlowers ? '八仙過海！' : ev.isKongDraw ? '槓上開花！' : '自摸！',
        quote: char.quotes.selfDraw,
        isWin: true,
        timestamp: Date.now(),
      };
    }
    if (ev.type === 'claimed_win') {
      const seat = ev.winners[0];
      const char = characters[seat];
      return {
        seat,
        label: ev.isRobKong ? '搶槓胡！' : ev.winners.length > 1 ? '一炮多響！' : '胡！',
        quote: char.quotes.winDiscard,
        isWin: true,
        timestamp: Date.now(),
      };
    }
    if (ev.type === 'meld_declared') {
      const char = characters[ev.seat];
      return {
        seat: ev.seat,
        label: ev.kind === 'chow' ? '吃！' : ev.kind === 'pung' ? '碰！' : '槓！',
        quote:
          ev.kind === 'chow'
            ? char.quotes.chow
            : ev.kind === 'pung'
              ? char.quotes.pung
              : char.quotes.kong,
        isWin: false,
        timestamp: Date.now(),
      };
    }
  }
  return null;
}

export function useOnlineRoom() {
  const [status, setStatus] = useState<'idle' | 'connecting' | 'connected' | 'reconnecting'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [room, setRoom] = useState<RoomSnapshot | null>(null);
  const [mySeat, setMySeat] = useState<Seat | null>(null);
  const [playerView, setPlayerView] = useState<PlayerView | null>(null);
  const [settlement, setSettlement] = useState<RoundSettlement | null>(null);
  const [selectedTileId, setSelectedTileId] = useState<TileId | null>(null);
  const [lastDiscard, setLastDiscard] = useState<LastDiscardInfo | null>(null);
  const [activeCallout, setActiveCallout] = useState<CalloutInfo | null>(null);
  const [stamps, setStamps] = useState<Partial<Record<Seat, StampId>>>({});
  const stampTimersRef = useRef<Partial<Record<Seat, number>>>({});
  const [isDealing, setIsDealing] = useState(false);
  const [dealEpoch, setDealEpoch] = useState(0);
  const [lastReplay, setLastReplay] = useState<ReplayRecord | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const seqRef = useRef<number>(0);
  const mySeatRef = useRef<Seat | null>(null);
  const roomRef = useRef<RoomSnapshot | null>(null);
  const lastRoundNumRef = useRef<number>(0);
  const calloutTimerRef = useRef<number | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const manualLeaveRef = useRef<boolean>(false);
  const heartbeatRef = useRef<number | null>(null);

  mySeatRef.current = mySeat;
  roomRef.current = room;

  const seatCharacters = useMemo((): [
    CharacterProfile,
    CharacterProfile,
    CharacterProfile,
    CharacterProfile,
  ] => {
    if (!room) {
      return [
        getCharacterById('lin-qinghe'),
        getCharacterById('chen-yuxuan'),
        getCharacterById('su-yuqing'),
        getCharacterById('zhou-mingyuan'),
      ];
    }
    return room.seats.map((s) => getCharacterById(s.characterId)) as [
      CharacterProfile,
      CharacterProfile,
      CharacterProfile,
      CharacterProfile,
    ];
  }, [room]);

  const seatCharactersRef = useRef(seatCharacters);
  seatCharactersRef.current = seatCharacters;

  const triggerCallout = useCallback((callout: CalloutInfo | null) => {
    if (!callout) return;
    if (calloutTimerRef.current !== null) {
      window.clearTimeout(calloutTimerRef.current);
      calloutTimerRef.current = null;
    }
    setActiveCallout(callout);
    if (!callout.isWin) {
      calloutTimerRef.current = window.setTimeout(() => {
        setActiveCallout(null);
      }, 1450);
    }
  }, []);

  const sendMessage = useCallback((msg: C2SMessage) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }, []);

  const closeSocket = useCallback(() => {
    for (const timer of Object.values(stampTimersRef.current)) window.clearTimeout(timer);
    stampTimersRef.current = {};
    if (heartbeatRef.current !== null) {
      window.clearInterval(heartbeatRef.current);
      heartbeatRef.current = null;
    }
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (wsRef.current) {
      wsRef.current.onopen = null;
      wsRef.current.onclose = null;
      wsRef.current.onerror = null;
      wsRef.current.onmessage = null;
      wsRef.current.close();
      wsRef.current = null;
    }
  }, []);

  const connectSocket = useCallback(
    (roomCode: string, name: string, characterId: string, token?: string, spectate = false) => {
      closeSocket();
      setStamps({});
      manualLeaveRef.current = false;
      setError(null);
      setStatus(token || spectate ? 'reconnecting' : 'connecting');

      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${proto}//${window.location.host}/api/rooms/${roomCode.toUpperCase()}/ws`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      let welcomed = false;
      let watching = false;
      let lastHeartbeatTick = Date.now();
      let pendingPingAt: number | null = null;
      ws.onopen = () => {
        // A sleeping browser has not had a fair chance to probe its socket.
        heartbeatRef.current = window.setInterval(() => {
          if (ws.readyState !== WebSocket.OPEN) return;
          const now = Date.now();
          if (now - lastHeartbeatTick > 30_000) pendingPingAt = null;
          lastHeartbeatTick = now;
          if (pendingPingAt !== null) {
            if (now - pendingPingAt >= 45_000) ws.close();
            return;
          }
          pendingPingAt = now;
          ws.send(JSON.stringify({ t: 'ping' } satisfies C2SMessage));
        }, 15_000);
        ws.send(
          JSON.stringify({
            t: 'join',
            name,
            characterId,
            token,
            spectate: spectate || undefined,
          } satisfies C2SMessage),
        );
      };

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as S2CMessage;
          if (msg.t === 'pong') {
            pendingPingAt = null;
          } else if (msg.t === 'welcome') {
            welcomed = true;
            setStatus('connected');
            setError(null);
            setMySeat(msg.seat);
            setRoom(msg.room);
            watching = msg.seat === null;
            if (watching) {
              if (readStoredSession()?.roomCode === msg.room.roomCode) writeStoredSession(null);
              setLastReplay(null);
            } else {
              writeStoredSession({ roomCode: msg.room.roomCode, token: msg.token, name, characterId });
            }
          } else if (msg.t === 'stamp') {
            if (!welcomed || !Number.isInteger(msg.seat) || msg.seat < 0 || msg.seat > 3 ||
                !isStampId(msg.stampId)) return;
            const seat = msg.seat;
            const timer = stampTimersRef.current[seat];
            if (timer !== undefined) window.clearTimeout(timer);
            setStamps(previous => ({ ...previous, [seat]: msg.stampId }));
            soundEngine.playStamp();
            stampTimersRef.current[seat] = window.setTimeout(() => {
              setStamps(previous => {
                const next = { ...previous };
                delete next[seat];
                return next;
              });
              delete stampTimersRef.current[seat];
            }, STAMP_DISPLAY_MS);
          } else if (msg.t === 'room') {
            setRoom(msg.room);
          } else if (msg.t === 'state') {
            seqRef.current = msg.seq;
            setRoom(msg.room);
            setPlayerView(msg.view);
            setSettlement(msg.settlement);
            setSelectedTileId(null);
            setLastDiscard(msg.room.lastDiscard);

            if (msg.settlement && msg.replay) {
              const scoresAfter = msg.room.seats.map((s) => s.score) as [
                number,
                number,
                number,
                number,
              ];
              const scoresBefore = scoresAfter.map(
                (sc, idx) => sc - msg.settlement!.netDeltas[idx],
              ) as [number, number, number, number];
              const rec: ReplayRecord = {
                version: 1,
                id: `ol-${msg.room.roomCode}-${msg.room.roundNumber}-${msg.replay.seed.slice(-6)}`,
                createdAt: Date.now(),
                mode: 'online',
                roomCode: msg.room.roomCode,
                roundNumber: msg.room.roundNumber,
                seed: msg.replay.seed,
                dealer: msg.replay.dealer,
                dealerStreak: msg.replay.dealerStreak,
                prevailingWind: msg.replay.prevailingWind,
                config: msg.view.config,
                seatNames: msg.room.seats.map((s) => s.name) as [string, string, string, string],
                seatCharacterIds: msg.room.seats.map((s) => s.characterId) as [
                  string,
                  string,
                  string,
                  string,
                ],
                scoresBefore,
                scoresAfter,
                actions: msg.replay.actions,
                settlement: msg.settlement,
              };
              saveReplay(rec);
              setLastReplay(rec);
            }

            const chars = msg.room.seats.map((s) => getCharacterById(s.characterId)) as [
              CharacterProfile,
              CharacterProfile,
              CharacterProfile,
              CharacterProfile,
            ];

            // Trigger deal/sort animation when a new round starts
            if (
              msg.room.roundNumber !== lastRoundNumRef.current &&
              msg.events.some((e) => e.type === 'round_started')
            ) {
              lastRoundNumRef.current = msg.room.roundNumber;
              setLastDiscard(null);
              setDealEpoch((e) => e + 1);
              setIsDealing(true);
            } else if (msg.events.length > 0) {
              for (const ev of msg.events) {
                if (ev.type === 'tile_discarded') {
                  setLastDiscard({ seat: ev.seat, tile: ev.tile });
                } else if (ev.type === 'meld_declared') {
                  setLastDiscard(null);
                }
              }
              playOnlineEventsAudio(msg.events, chars, msg.view.viewerSeat);
            }

            const callout = deriveCallout(msg.events, chars);
            if (callout) {
              triggerCallout(callout);
            }
          } else if (msg.t === 'error') {
            if (!welcomed) {
              // A rejected join is terminal, not a transport outage to retry.
              closeSocket();
              if (readStoredSession()?.roomCode === roomCode.toUpperCase()) writeStoredSession(null);
              setRoom(null);
              setMySeat(null);
              setPlayerView(null);
              setSettlement(null);
              setStatus('idle');
            }
            setError(msg.message);
          }
        } catch {
          // Ignore malformed frame
        }
      };

      ws.onerror = () => {
        setError(import.meta.env.DEV
          ? '連線失敗，請確認已啟動本地 Worker（npm run dev:cloudflare）'
          : '無法連線至對戰伺服器，請檢查網路狀態或稍後再試。');
      };

      ws.onclose = () => {
        setStamps({});
        for (const timer of Object.values(stampTimersRef.current)) window.clearTimeout(timer);
        stampTimersRef.current = {};
        if (heartbeatRef.current !== null) {
          window.clearInterval(heartbeatRef.current);
          heartbeatRef.current = null;
        }
        if (manualLeaveRef.current) return;
        const stored = readStoredSession();
        if (watching || spectate) {
          setStatus('reconnecting');
          reconnectTimerRef.current = window.setTimeout(() => connectSocket(roomCode, name, characterId, undefined, true), 1500);
        } else if (stored && stored.roomCode === roomCode.toUpperCase()) {
          setStatus('reconnecting');
          reconnectTimerRef.current = window.setTimeout(() => {
            connectSocket(stored.roomCode, stored.name, stored.characterId, stored.token);
          }, 1500);
        } else {
          setStatus('idle');
        }
      };
    },
    [closeSocket, triggerCallout],
  );

  // Fallback timer so dealing animation never stays stuck
  useEffect(() => {
    if (!isDealing) return;
    const timer = window.setTimeout(() => setIsDealing(false), 2400);
    return () => window.clearTimeout(timer);
  }, [isDealing, dealEpoch]);

  useEffect(() => {
    return () => {
      manualLeaveRef.current = true;
      closeSocket();
    };
  }, [closeSocket]);

  const createRoom = useCallback(
    async (name: string, characterId: string) => {
      soundEngine.unlock();
      setError(null);
      setStatus('connecting');
      try {
        const res = await fetch('/api/rooms', { method: 'POST' });
        if (!res.ok) {
          throw new Error(import.meta.env.DEV
            ? '建立房間失敗，請確認本地 Worker 正在執行'
            : '暫時無法建立房間，請稍後再試。');
        }
        const { roomCode } = (await res.json()) as { roomCode: string };
        connectSocket(roomCode, name, characterId);
      } catch (err) {
        setStatus('idle');
        setError(err instanceof Error ? err.message : '無法建立線上房間');
      }
    },
    [connectSocket],
  );

  const joinRoom = useCallback(
    async (rawCode: string, name: string, characterId: string) => {
      soundEngine.unlock();
      const code = rawCode.trim().toUpperCase();
      if (code.length !== 6) {
        setError('請輸入 6 碼房間代碼');
        return;
      }
      setError(null);
      setStatus('connecting');
      try {
        const res = await fetch(`/api/rooms/${code}`);
        if (!res.ok) {
          throw new Error(res.status === 404 ? '找不到此房號，請確認後再試' : '無法連接房間');
        }
        const stored = readStoredSession();
        const reuseToken = stored?.roomCode === code ? stored.token : undefined;
        connectSocket(code, name, characterId, reuseToken);
      } catch (err) {
        setStatus('idle');
        setError(err instanceof Error ? err.message : '加入房間失敗');
      }
    },
    [connectSocket],
  );

  const leaveRoom = useCallback(() => {
    manualLeaveRef.current = true;
    closeSocket();
    setStamps({});
    writeStoredSession(null);
    lastRoundNumRef.current = 0;
    setStatus('idle');
    setRoom(null);
    setMySeat(null);
    setPlayerView(null);
    setSettlement(null);
    setActiveCallout(null);
    setSelectedTileId(null);
    setLastDiscard(null);
    setIsDealing(false);
    setError(null);
  }, [closeSocket]);

  const shareReplay = useCallback(async (): Promise<string> => {
    const current = roomRef.current;
    const session = readStoredSession();
    if (!current || current.phase !== 'round_over' || mySeatRef.current === null ||
        session?.roomCode !== current.roomCode || !session.token) throw new Error('只有本局玩家可以分享已結算牌譜');
    const response = await fetch(`/api/rooms/${current.roomCode}/replay?round=${current.roundNumber}`, {
      method: 'POST', headers: { Authorization: `Bearer ${session.token}` },
    });
    const result = await response.json().catch(() => null) as { id?: string; error?: string } | null;
    if (!response.ok || !result?.id || !/^[a-f0-9]{32}$/.test(result.id)) {
      throw new Error(result?.error ?? '雲端牌譜暫時無法使用');
    }
    const url = new URL(window.location.pathname, window.location.origin);
    url.searchParams.set('replay', result.id);
    return url.toString();
  }, []);

  const dispatchAction = useCallback(
    (action: PlayerAction) => {
      soundEngine.unlock();
      sendMessage({ t: 'action', seq: seqRef.current, action });
      setSelectedTileId(null);
    },
    [sendMessage],
  );

  const tenpaiHints = useMemo(() => {
    const hints = new Map<TileId, WaitHint[]>();
    if (
      !playerView || playerView.spectator ||
      playerView.phase !== 'self_action' ||
      playerView.turn !== playerView.viewerSeat
    ) {
      return hints;
    }
    const openMeldCount = playerView.players[playerView.viewerSeat].melds.length;
    const seen = computeVisibleCounts(playerView);
    const cacheByKind = new Map<TileKind, WaitHint[]>();

    for (let i = 0; i < playerView.hand.length; i++) {
      const tileId = playerView.hand[i];
      const kind = tileKindOf(tileId);
      let cached = cacheByKind.get(kind);
      if (cached === undefined) {
        const remainingHand = [...playerView.hand.slice(0, i), ...playerView.hand.slice(i + 1)];
        const waits = getWaitingTiles(remainingHand, openMeldCount, playerView.config.allowLigu);
        cached = waits.map((w) => ({
          kind: w,
          remaining: Math.max(0, 4 - seen[w]),
        }));
        cacheByKind.set(kind, cached);
      }
      if (cached.length > 0) {
        hints.set(tileId, cached);
      }
    }
    return hints;
  }, [playerView]);

  const scores = useMemo<[number, number, number, number]>(() => {
    if (!room) return [20000, 20000, 20000, 20000];
    return [
      room.seats[0].score,
      room.seats[1].score,
      room.seats[2].score,
      room.seats[3].score,
    ];
  }, [room]);

  return {
    status,
    error,
    room,
    mySeat,
    scores,
    seatCharacters,
    playerView,
    settlement,
    selectedTileId,
    setSelectedTileId,
    lastDiscard,
    activeCallout,
    stamps,
    sendStamp: (stampId: StampId) => {
      if (status !== 'connected' || mySeat === null || room?.phase !== 'playing' || !isStampId(stampId)) return;
      soundEngine.unlock();
      sendMessage({ t: 'stamp', stampId });
    },
    isDealing,
    dealEpoch,
    lastReplay,
    finishDealing: () => setIsDealing(false),
    tenpaiHints,
    createRoom,
    joinRoom,
    leaveRoom,
    sit: (seat: Seat) => sendMessage({ t: 'sit', seat }),
    toggleReady: (ready: boolean) => sendMessage({ t: 'ready', ready }),
    updateCharacter: (characterId: string) =>
      sendMessage({ t: 'update_character', characterId }),
    updateConfig: (rulePreset: RulePresetKey, botDifficulty: BotDifficulty, matchFormat?: MatchFormat) =>
      sendMessage({ t: 'update_config', rulePreset, botDifficulty, matchFormat }),
    startMatch: () => sendMessage({ t: 'start_match' }),
    nextRound: () => sendMessage({ t: 'next_round' }),
    shareReplay,
    dispatchAction,
  };
}
