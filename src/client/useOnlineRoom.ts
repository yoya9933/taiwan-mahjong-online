import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { BotDifficulty } from '../ai';
import {
  type GameEvent,
  type PlayerAction,
  type PlayerView,
  type RoundSettlement,
  type Seat,
  type TileId,
} from '../engine';
import type {
  C2SMessage,
  RoomSnapshot,
  RulePresetKey,
  S2CMessage,
} from '../shared/protocol';
import { computeTenpaiHints } from './tenpaiHints';
import { soundEngine } from './audio/soundEngine';
import { getCharacterById, type CharacterProfile } from './characters';
import {
  createStoredSession,
  decideReconnect,
  isFatalJoinErrorCode,
  parseStoredSession,
  resolveManualReconnectSession,
  shouldResetReconnectAttemptsOnMessage,
  type StoredSession,
} from './onlineConnection';
import { saveReplay, type ReplayRecord } from './replay/replayStore';
import type { CalloutInfo, LastDiscardInfo } from './useSinglePlayerGame';

const SESSION_KEY = 'twmj_online_session';

function readStoredSession(): StoredSession | null {
  try {
    return parseStoredSession(window.sessionStorage.getItem(SESSION_KEY));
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
  const [reconnectExhausted, setReconnectExhausted] = useState(false);
  const [room, setRoom] = useState<RoomSnapshot | null>(null);
  const [mySeat, setMySeat] = useState<Seat | null>(null);
  const [playerView, setPlayerView] = useState<PlayerView | null>(null);
  const [settlement, setSettlement] = useState<RoundSettlement | null>(null);
  const [selectedTileId, setSelectedTileId] = useState<TileId | null>(null);
  const [lastDiscard, setLastDiscard] = useState<LastDiscardInfo | null>(null);
  const [activeCallout, setActiveCallout] = useState<CalloutInfo | null>(null);
  const [isDealing, setIsDealing] = useState(false);
  const [dealEpoch, setDealEpoch] = useState(0);
  const [lastReplay, setLastReplay] = useState<ReplayRecord | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const seqRef = useRef<number>(0);
  const requestRef = useRef<AbortController | null>(null);
  const lastRoundNumRef = useRef<number>(0);
  const calloutTimerRef = useRef<number | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const reconnectAttemptRef = useRef<number>(0);
  const joinedRef = useRef<boolean>(false);
  const stateReadyRef = useRef<boolean>(false);
  const manualLeaveRef = useRef<boolean>(false);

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

  const clearCalloutTimer = useCallback(() => {
    if (calloutTimerRef.current !== null) {
      window.clearTimeout(calloutTimerRef.current);
      calloutTimerRef.current = null;
    }
  }, []);

  const triggerCallout = useCallback((callout: CalloutInfo | null) => {
    if (!callout) return;
    clearCalloutTimer();
    setActiveCallout(callout);
    if (!callout.isWin) {
      calloutTimerRef.current = window.setTimeout(() => {
        setActiveCallout(null);
      }, 1450);
    }
  }, [clearCalloutTimer]);

  const sendMessage = useCallback((msg: C2SMessage) => {
    if (!joinedRef.current) return;
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }, []);

  const closeSocket = useCallback(() => {
    requestRef.current?.abort();
    requestRef.current = null;
    joinedRef.current = false;
    stateReadyRef.current = false;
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
    (roomCode: string, name: string, characterId: string, token?: string) => {
      closeSocket();
      manualLeaveRef.current = false;
      setError(null);
      setReconnectExhausted(false);
      setStatus(token ? 'reconnecting' : 'connecting');

      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${proto}//${window.location.host}/api/rooms/${roomCode.toUpperCase()}/ws`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        if (wsRef.current !== ws) return;
        setStatus('connected');
        ws.send(
          JSON.stringify({
            t: 'join',
            name,
            characterId,
            token,
          } satisfies C2SMessage),
        );
      };

      ws.onmessage = (ev) => {
        if (wsRef.current !== ws) return;
        try {
          const msg = JSON.parse(String(ev.data)) as S2CMessage;
          if (shouldResetReconnectAttemptsOnMessage(msg)) {
            reconnectAttemptRef.current = 0;
          }
          if (msg.t === 'welcome') {
            joinedRef.current = true;
            setReconnectExhausted(false);
            setError(null);
            setMySeat(msg.seat);
            setRoom(msg.room);
            writeStoredSession(
              createStoredSession({
                roomCode: msg.room.roomCode,
                token: msg.token,
                name,
                characterId,
              }),
            );
          } else if (msg.t === 'room') {
            setRoom(msg.room);
          } else if (msg.t === 'state') {
            joinedRef.current = true;
            stateReadyRef.current = true;
            setReconnectExhausted(false);
            setError(null);
            seqRef.current = msg.seq;
            setRoom(msg.room);
            setPlayerView(msg.view);
            setSettlement(msg.settlement);
            setSelectedTileId(null);
            setLastDiscard(msg.room.lastDiscard);
            if (msg.room.roundNumber !== lastRoundNumRef.current) {
              clearCalloutTimer();
              setActiveCallout(null);
              setLastReplay(null);
              lastRoundNumRef.current = msg.room.roundNumber;
              setDealEpoch((e) => e + 1);
              setIsDealing(!msg.settlement && msg.events.some((e) => e.type === 'round_started'));
            } else if (msg.settlement) {
              setIsDealing(false);
            }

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

            if (msg.events.length && !msg.events.some((e) => e.type === 'round_started')) {
              playOnlineEventsAudio(msg.events, chars, msg.view.viewerSeat);
            }

            const callout = deriveCallout(msg.events, chars);
            if (callout) {
              triggerCallout(callout);
            }
          } else if (msg.t === 'error') {
            if (isFatalJoinErrorCode(msg.code)) {
              closeSocket();
              clearCalloutTimer();
              writeStoredSession(null);
              reconnectAttemptRef.current = 0;
              setReconnectExhausted(false);
              lastRoundNumRef.current = 0;
              setActiveCallout(null);
              setIsDealing(false);
              setMySeat(null);
              setStatus('idle');
              setRoom(null);
              setPlayerView(null);
              setSettlement(null);
              setSelectedTileId(null);
              setLastDiscard(null);
              setLastReplay(null);
            }
            setError(msg.message);
          }
        } catch {
          // Ignore malformed frame
        }
      };

      ws.onerror = () => {
        if (wsRef.current !== ws) return;
        setError('連線至線上房間失敗，請確認已啟動 Cloudflare Worker (npm run dev:cloudflare)');
      };

      ws.onclose = () => {
        if (wsRef.current !== ws) return;
        wsRef.current = null;
        joinedRef.current = false;
        stateReadyRef.current = false;
        const stored = readStoredSession();
        const decision = decideReconnect({
          attempt: reconnectAttemptRef.current,
          manualLeave: manualLeaveRef.current,
          roomCode,
          stored,
        });
        if (decision.kind === 'retry' && stored) {
          reconnectAttemptRef.current = decision.nextAttempt;
          setStatus('reconnecting');
          if (reconnectTimerRef.current !== null) {
            window.clearTimeout(reconnectTimerRef.current);
          }
          reconnectTimerRef.current = window.setTimeout(() => {
            reconnectTimerRef.current = null;
            if (manualLeaveRef.current) return;
            const latest = readStoredSession();
            if (!latest || latest.roomCode !== stored.roomCode) {
              setStatus('idle');
              return;
            }
            connectSocket(latest.roomCode, latest.name, latest.characterId, latest.token);
          }, decision.delayMs);
        } else {
          if (decision.kind === 'exhausted') {
            reconnectAttemptRef.current = 0;
            const retained = resolveManualReconnectSession(readStoredSession(), roomCode);
            setReconnectExhausted(Boolean(retained));
            setError(
              retained
                ? '網路連線已中斷，已保留你的座位與重連憑證；請確認網路恢復後點擊「重新連線」'
                : '連線多次失敗，請確認網路狀態後重新加入房間',
            );
          } else {
            setReconnectExhausted(false);
          }
          setStatus('idle');
        }
      };
    },
    [closeSocket, triggerCallout, clearCalloutTimer],
  );

  const manualReconnect = useCallback(() => {
    const stored = resolveManualReconnectSession(readStoredSession(), room?.roomCode ?? '');
    if (!stored) {
      setReconnectExhausted(false);
      setError('找不到可恢復的連線憑證，請重新加入房間');
      return;
    }
    reconnectAttemptRef.current = 0;
    setReconnectExhausted(false);
    connectSocket(stored.roomCode, stored.name, stored.characterId, stored.token);
  }, [connectSocket, room?.roomCode]);

  // Fallback timer so dealing animation never stays stuck
  useEffect(() => {
    if (!isDealing) return;
    const timer = window.setTimeout(() => setIsDealing(false), 2400);
    return () => window.clearTimeout(timer);
  }, [isDealing, dealEpoch]);

  useEffect(() => {
    return () => {
      manualLeaveRef.current = true;
      clearCalloutTimer();
      closeSocket();
    };
  }, [closeSocket, clearCalloutTimer]);

  const createRoom = useCallback(
    async (name: string, characterId: string) => {
      soundEngine.unlock();
      setError(null);
      setStatus('connecting');
      reconnectAttemptRef.current = 0;
      seqRef.current = 0;
      closeSocket();
      const request = new AbortController();
      requestRef.current = request;
      try {
        const res = await fetch('/api/rooms', { method: 'POST', signal: request.signal });
        if (!res.ok) {
          throw new Error('建立房間失敗，請確認後端 Worker 正在執行');
        }
        const { roomCode } = (await res.json()) as { roomCode: string };
        if (request.signal.aborted) return;
        connectSocket(roomCode, name, characterId);
      } catch (err) {
        if (request.signal.aborted) return;
        setStatus('idle');
        setError(err instanceof Error ? err.message : '無法建立線上房間');
      }
    },
    [closeSocket, connectSocket],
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
      reconnectAttemptRef.current = 0;
      seqRef.current = 0;
      closeSocket();
      const request = new AbortController();
      requestRef.current = request;
      try {
        const res = await fetch(`/api/rooms/${code}`, { signal: request.signal });
        if (!res.ok) {
          throw new Error(res.status === 404 ? '找不到此房號，請確認後再試' : '無法連接房間');
        }
        const stored = readStoredSession();
        if (request.signal.aborted) return;
        const reuseToken = stored?.roomCode === code ? stored.token : undefined;
        connectSocket(code, name, characterId, reuseToken);
      } catch (err) {
        if (request.signal.aborted) return;
        setStatus('idle');
        setError(err instanceof Error ? err.message : '加入房間失敗');
      }
    },
    [closeSocket, connectSocket],
  );

  const leaveRoom = useCallback(() => {
    manualLeaveRef.current = true;
    closeSocket();
    clearCalloutTimer();
    setLastReplay(null);
    writeStoredSession(null);
    reconnectAttemptRef.current = 0;
    seqRef.current = 0;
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
    setReconnectExhausted(false);
  }, [closeSocket, clearCalloutTimer]);

  const dispatchAction = useCallback(
    (action: PlayerAction) => {
      if (!joinedRef.current || !stateReadyRef.current) return;
      soundEngine.unlock();
      sendMessage({ t: 'action', seq: seqRef.current, action });
      setSelectedTileId(null);
    },
    [sendMessage],
  );

  const tenpaiHints = useMemo(() => computeTenpaiHints(playerView), [playerView]);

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
    reconnectExhausted,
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
    isDealing,
    dealEpoch,
    lastReplay,
    finishDealing: () => setIsDealing(false),
    tenpaiHints,
    createRoom,
    joinRoom,
    leaveRoom,
    manualReconnect,
    sit: (seat: Seat) => sendMessage({ t: 'sit', seat }),
    toggleReady: (ready: boolean) => sendMessage({ t: 'ready', ready }),
    updateCharacter: (characterId: string) =>
      sendMessage({ t: 'update_character', characterId }),
    updateConfig: (rulePreset: RulePresetKey, botDifficulty: BotDifficulty) =>
      sendMessage({ t: 'update_config', rulePreset, botDifficulty }),
    startMatch: () => sendMessage({ t: 'start_match' }),
    nextRound: () => sendMessage({ t: 'next_round' }),
    dispatchAction,
  };
}
