import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createHeuristicBot, type BotDifficulty } from '../ai';
import {
  applyAction,
  CASUAL_TW16_CONFIG,
  COMPETITIVE_TW16_CONFIG,
  createRound,
  getWaitingTiles,
  projectViewForSeat,
  REGULAR_KIND_COUNT,
  settleRound,
  STANDARD_TW16_CONFIG,
  tileKindOf,
  type GameEvent,
  type PlayerAction,
  type PlayerView,
  type RoundSettlement,
  type RoundState,
  type RuleConfig,
  type Seat,
  type TileId,
  type TileKind,
  type Wind,
} from '../engine';
import { emptyMatchStats, isMatchComplete, recordMatchRound, type MatchFormat } from '../engine/match';
import { bgmEngine } from './audio/bgmEngine';
import { soundEngine } from './audio/soundEngine';
import { assignTableCharacters, type CharacterProfile } from './characters';
import { saveReplay, type ReplayRecord } from './replay/replayStore';

export type RulePresetKey = 'standard' | 'casual' | 'competitive';

export interface MatchSettings {
  playerCharacterId: string;
  difficulty: BotDifficulty;
  rulePreset: RulePresetKey;
  matchFormat?: MatchFormat;
}

export interface CalloutInfo {
  seat: Seat;
  label: string;
  quote: string;
  isWin: boolean;
  timestamp: number;
}

export interface WaitHint {
  kind: TileKind;
  remaining: number;
}

export interface LastDiscardInfo {
  seat: Seat;
  tile: TileId;
}

function getPresetConfig(key: RulePresetKey): RuleConfig {
  switch (key) {
    case 'casual':
      return CASUAL_TW16_CONFIG;
    case 'competitive':
      return COMPETITIVE_TW16_CONFIG;
    default:
      return STANDARD_TW16_CONFIG;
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

function deriveCalloutFromEvents(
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
      if (ev.kind === 'chow') {
        return {
          seat: ev.seat,
          label: '吃！',
          quote: char.quotes.chow,
          isWin: false,
          timestamp: Date.now(),
        };
      }
      if (ev.kind === 'pung') {
        return {
          seat: ev.seat,
          label: '碰！',
          quote: char.quotes.pung,
          isWin: false,
          timestamp: Date.now(),
        };
      }
      return {
        seat: ev.seat,
        label: '槓！',
        quote: char.quotes.kong,
        isWin: false,
        timestamp: Date.now(),
      };
    }
  }
  return null;
}

function playAudioForEvents(
  events: GameEvent[],
  characters: [CharacterProfile, CharacterProfile, CharacterProfile, CharacterProfile],
): void {
  let hasDiscard = false;
  let flowerCount = 0;

  for (const ev of events) {
    if (ev.type === 'tile_discarded') {
      hasDiscard = true;
      soundEngine.playTileDiscard(ev.seat, 0);
    } else if (ev.type === 'meld_declared') {
      const meldSound = ev.kind === 'chow' ? 'chow' : ev.kind === 'pung' ? 'pung' : 'kong';
      soundEngine.playMeldCall(meldSound, ev.seat, characters[ev.seat].isFemale);
    } else if (ev.type === 'tile_drawn') {
      soundEngine.playTileDraw(ev.seat, hasDiscard ? 0.15 : 0.02);
    } else if (ev.type === 'flower_replaced') {
      soundEngine.playFlower(ev.seat, (hasDiscard ? 0.22 : 0.06) + flowerCount * 0.12);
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

export function useSinglePlayerGame() {
  const [inGame, setInGame] = useState(false);
  const [settings, setSettings] = useState<MatchSettings>({
    playerCharacterId: 'lin-qinghe',
    difficulty: 'normal',
    rulePreset: 'standard',
  });
  const [scores, setScores] = useState<[number, number, number, number]>([
    20000, 20000, 20000, 20000,
  ]);
  const [roundNumber, setRoundNumber] = useState(1);
  const [matchStats, setMatchStats] = useState(emptyMatchStats);
  const [roundState, setRoundState] = useState<RoundState | null>(null);
  const [activeCallout, setActiveCallout] = useState<CalloutInfo | null>(null);
  const [selectedTileId, setSelectedTileId] = useState<TileId | null>(null);
  const [lastDiscard, setLastDiscard] = useState<LastDiscardInfo | null>(null);
  const [isDealing, setIsDealing] = useState(false);
  const [dealEpoch, setDealEpoch] = useState(0);
  const [lastReplay, setLastReplay] = useState<ReplayRecord | null>(null);
  const [bgmEnabled, setBgmEnabled] = useState<boolean>(() => bgmEngine.isEnabled());
  const [sfxEnabled, setSfxEnabled] = useState<boolean>(() => soundEngine.isSfxEnabled());
  const [voiceEnabled, setVoiceEnabled] = useState<boolean>(() => soundEngine.isVoiceEnabled());

  const roundStateRef = useRef<RoundState | null>(null);
  const calloutTimerRef = useRef<number | null>(null);
  const settledRoundKeyRef = useRef<string | null>(null);
  const prevTurnPromptKeyRef = useRef<string>('');

  roundStateRef.current = roundState;

  const toggleBgm = useCallback(() => {
    setBgmEnabled((prev) => {
      const next = !prev;
      bgmEngine.setEnabled(next);
      return next;
    });
  }, []);

  const toggleSfx = useCallback(() => {
    setSfxEnabled((prev) => {
      const next = !prev;
      soundEngine.setSfxEnabled(next);
      return next;
    });
  }, []);

  const toggleVoice = useCallback(() => {
    setVoiceEnabled((prev) => {
      const next = !prev;
      soundEngine.setVoiceEnabled(next);
      return next;
    });
  }, []);

  const seatCharacters = useMemo(
    () => assignTableCharacters(settings.playerCharacterId),
    [settings.playerCharacterId],
  );

  const bots = useMemo(
    () => ({
      1: createHeuristicBot(settings.difficulty, 101 + roundNumber),
      2: createHeuristicBot(settings.difficulty, 202 + roundNumber),
      3: createHeuristicBot(settings.difficulty, 303 + roundNumber),
    }),
    [settings.difficulty, roundNumber],
  );

  const finishDealing = useCallback(() => {
    setIsDealing(false);
  }, []);

  // Fallback timer so dealing animation never stays stuck if tab is backgrounded
  useEffect(() => {
    if (!inGame || !isDealing) return;
    const timer = window.setTimeout(() => {
      setIsDealing(false);
    }, 2500);
    return () => window.clearTimeout(timer);
  }, [inGame, isDealing, dealEpoch]);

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

  const startNewMatch = useCallback((nextSettings: MatchSettings) => {
    soundEngine.unlock();
    if (calloutTimerRef.current !== null) {
      window.clearTimeout(calloutTimerRef.current);
      calloutTimerRef.current = null;
    }
    const config = getPresetConfig(nextSettings.rulePreset);
    const seed = `match-${Date.now()}-${Math.floor(Math.random() * 100000)}`;
    const { state, events } = createRound({
      seed,
      dealer: 0,
      dealerStreak: 0,
      prevailingWind: 0,
      config,
    });

    const chars = assignTableCharacters(nextSettings.playerCharacterId);
    const initialCallout = deriveCalloutFromEvents(events, chars);

    settledRoundKeyRef.current = null;
    prevTurnPromptKeyRef.current = '';
    roundStateRef.current = state;
    setSettings(nextSettings);
    setScores([20000, 20000, 20000, 20000]);
    setMatchStats(emptyMatchStats());
    setRoundNumber(1);
    setRoundState(state);
    setLastDiscard(null);
    setActiveCallout(initialCallout);
    setSelectedTileId(null);
    setDealEpoch((e) => e + 1);
    setIsDealing(true);
    setInGame(true);
  }, []);

  const leaveToLobby = useCallback(() => {
    if (calloutTimerRef.current !== null) {
      window.clearTimeout(calloutTimerRef.current);
      calloutTimerRef.current = null;
    }
    roundStateRef.current = null;
    setIsDealing(false);
    setInGame(false);
    setRoundState(null);
    setLastDiscard(null);
    setActiveCallout(null);
    setSelectedTileId(null);
  }, []);

  const dispatchAction = useCallback(
    (action: PlayerAction) => {
      const prev = roundStateRef.current;
      if (!prev || prev.phase === 'round_over') return;

      if (action.seat === 0) {
        soundEngine.unlock();
      }

      const { state, events } = applyAction(prev, action);
      roundStateRef.current = state;
      setRoundState(state);

      // Update last-discard tracker cleanly (clear if claimed into meld/win)
      for (const ev of events) {
        if (ev.type === 'tile_discarded') {
          setLastDiscard({ seat: ev.seat, tile: ev.tile });
        } else if (ev.type === 'meld_declared' && ev.fromSeat !== undefined) {
          setLastDiscard(null);
        } else if (ev.type === 'claimed_win') {
          setLastDiscard(null);
        }
      }

      // Play audio synchronously for both human and AI actions!
      playAudioForEvents(events, seatCharacters);

      const callout = deriveCalloutFromEvents(events, seatCharacters);
      if (callout) {
        triggerCallout(callout);
      }

      if (action.seat === 0) {
        setSelectedTileId(null);
      }
    },
    [seatCharacters, triggerCallout],
  );

  const playerView = useMemo(() => {
    if (!roundState) return null;
    return projectViewForSeat(roundState, 0);
  }, [roundState]);

  const settlement: RoundSettlement | null = useMemo(() => {
    if (!roundState || roundState.phase !== 'round_over') return null;
    return settleRound(roundState);
  }, [roundState]);

  // Apply settlement netDeltas once per finished round and save deterministic replay
  useEffect(() => {
    if (!roundState || !settlement) return;
    const roundKey = `${roundState.rngSeed}:${roundNumber}`;
    if (settledRoundKeyRef.current === roundKey) return;
    settledRoundKeyRef.current = roundKey;
    setMatchStats(previous => recordMatchRound(previous, settlement, roundState.result?.loser));

    setScores((prev) => {
      const next: [number, number, number, number] = [
        prev[0] + settlement.netDeltas[0],
        prev[1] + settlement.netDeltas[1],
        prev[2] + settlement.netDeltas[2],
        prev[3] + settlement.netDeltas[3],
      ];
      const record: ReplayRecord = {
        version: 1,
        id: `sp-${Date.now()}-${roundNumber}`,
        createdAt: Date.now(),
        mode: 'single',
        roundNumber,
        seed: roundState.rngSeed,
        dealer: roundState.dealer,
        dealerStreak: roundState.dealerStreak,
        prevailingWind: roundState.prevailingWind,
        config: roundState.config,
        seatNames: [
          `${seatCharacters[0].name} (你)`,
          seatCharacters[1].name,
          seatCharacters[2].name,
          seatCharacters[3].name,
        ],
        seatCharacterIds: [
          seatCharacters[0].id,
          seatCharacters[1].id,
          seatCharacters[2].id,
          seatCharacters[3].id,
        ],
        scoresBefore: prev,
        scoresAfter: next,
        actions: roundState.actionLog,
        settlement,
      };
      saveReplay(record);
      setLastReplay(record);
      return next;
    });
  }, [roundState, settlement, roundNumber, seatCharacters]);

  // Play gentle turn chimes when it becomes Seat 0's turn or claim window (after dealing finishes)
  useEffect(() => {
    if (!inGame || isDealing || !roundState || roundState.phase === 'round_over') {
      if (!inGame || roundState?.phase === 'round_over') {
        prevTurnPromptKeyRef.current = '';
      }
      return;
    }

    const isSelfTurn = roundState.phase === 'self_action' && roundState.turn === 0;
    const isClaimTurn =
      roundState.phase === 'claim_window' &&
      roundState.pendingClaim !== null &&
      roundState.pendingClaim.eligibleSeats.includes(0) &&
      roundState.pendingClaim.responses[0] === undefined;

    const key = isSelfTurn
      ? `self:${roundNumber}:${roundState.actionLog.length}`
      : isClaimTurn
        ? `claim:${roundNumber}:${roundState.actionLog.length}`
        : '';

    if (key && key !== prevTurnPromptKeyRef.current) {
      prevTurnPromptKeyRef.current = key;
      if (isSelfTurn) {
        soundEngine.playYourTurn();
      } else if (isClaimTurn) {
        soundEngine.playClaimPrompt();
      }
    } else if (!key) {
      prevTurnPromptKeyRef.current = '';
    }
  }, [inGame, isDealing, roundState, roundNumber]);

  // Compute tenpai wait hints for each hand tile on human self_action
  const tenpaiHints = useMemo(() => {
    const hints = new Map<TileId, WaitHint[]>();
    if (!playerView || playerView.phase !== 'self_action' || playerView.turn !== 0) {
      return hints;
    }
    const openMeldCount = playerView.players[0].melds.length;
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

  // Drive AI turns and AI claim responses asynchronously (paused while dealing/sorting)
  useEffect(() => {
    if (!inGame || isDealing || !roundState || roundState.phase === 'round_over') return;

    let aiSeat: Seat | null = null;
    if (roundState.phase === 'self_action' && roundState.turn !== 0) {
      aiSeat = roundState.turn;
    } else if (roundState.phase === 'claim_window' && roundState.pendingClaim) {
      const pendingAi = roundState.pendingClaim.eligibleSeats.find(
        (s) => s !== 0 && roundState.pendingClaim!.responses[s] === undefined,
      );
      if (pendingAi !== undefined) {
        aiSeat = pendingAi;
      }
    }

    if (aiSeat === null) return;

    const delay = roundState.phase === 'claim_window' ? 380 : 620;
    const timer = window.setTimeout(() => {
      const cur = roundStateRef.current;
      if (!cur || cur.phase === 'round_over') return;
      const bot = bots[aiSeat as 1 | 2 | 3];
      const aiView = projectViewForSeat(cur, aiSeat);
      const action = bot.chooseAction(aiView);
      dispatchAction(action);
    }, delay);

    return () => window.clearTimeout(timer);
  }, [inGame, isDealing, roundState, bots, dispatchAction]);

  const nextRound = useCallback(() => {
    const cur = roundStateRef.current;
    if (!cur || !cur.result || isMatchComplete(settings.matchFormat ?? 'free', cur)) return;
    soundEngine.unlock();
    if (calloutTimerRef.current !== null) {
      window.clearTimeout(calloutTimerRef.current);
      calloutTimerRef.current = null;
    }

    const dealerRetains =
      cur.result.winType === 'exhaustive_draw' || cur.result.winners.includes(cur.dealer);

    const nextDealer: Seat = dealerRetains ? cur.dealer : (((cur.dealer + 1) % 4) as Seat);
    const nextStreak = dealerRetains ? cur.dealerStreak + 1 : 0;
    const wrappedToEast = !dealerRetains && nextDealer === 0;
    const nextWind: Wind = wrappedToEast
      ? (((cur.prevailingWind + 1) % 4) as Wind)
      : cur.prevailingWind;

    const { state } = createRound({
      seed: `round-${roundNumber + 1}-${Date.now()}-${Math.floor(Math.random() * 100000)}`,
      dealer: nextDealer,
      dealerStreak: nextStreak,
      prevailingWind: nextWind,
      config: cur.config,
    });

    settledRoundKeyRef.current = null;
    prevTurnPromptKeyRef.current = '';
    roundStateRef.current = state;
    setRoundNumber((n) => n + 1);
    setRoundState(state);
    setLastDiscard(null);
    setActiveCallout(null);
    setSelectedTileId(null);
    setDealEpoch((e) => e + 1);
    setIsDealing(true);
  }, [roundNumber, settings.matchFormat]);

  return {
    inGame,
    settings,
    scores,
    roundNumber,
    roundState,
    playerView,
    settlement,
    matchStats,
    matchComplete: isMatchComplete(settings.matchFormat ?? 'free', roundState),
    seatCharacters,
    activeCallout,
    selectedTileId,
    setSelectedTileId,
    lastDiscard,
    isDealing,
    dealEpoch,
    lastReplay,
    finishDealing,
    tenpaiHints,
    bgmEnabled,
    sfxEnabled,
    voiceEnabled,
    toggleBgm,
    toggleSfx,
    toggleVoice,
    startNewMatch,
    leaveToLobby,
    dispatchAction,
    nextRound,
  };
}
