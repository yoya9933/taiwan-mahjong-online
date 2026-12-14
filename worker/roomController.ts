import { createHeuristicBot, type BotDifficulty } from '../src/ai';
import {
  applyAction,
  CASUAL_TW16_CONFIG,
  COMPETITIVE_TW16_CONFIG,
  createRound,
  getLegalActions,
  projectViewForSeat,
  projectEventsForSeat,
  projectSpectatorView,
  resolveClaimTimeout,
  settleRound,
  STANDARD_TW16_CONFIG,
  type GameEvent,
  type PlayerAction,
  type RoundSettlement,
  type RoundState,
  type RuleConfig,
  type Seat,
  type TileId,
  type Wind,
} from '../src/engine';
import type {
  C2SMessage,
  RoomPhase,
  RoomSeatInfo,
  RoomSnapshot,
  RulePresetKey,
  S2CMessage,
} from '../src/shared/protocol';

import { isStampId, STAMP_COOLDOWN_MS, type StampId } from '../src/shared/stamps';
import { emptyMatchStats, isMatchComplete, isMatchFormat, recordMatchRound, type MatchFormat, type MatchStats } from '../src/engine/match';

const MAX_SPECTATORS = 8;
const BOT_NAMES = ['林清禾 (AI)', '陳宇軒 (AI)', '蘇語晴 (AI)', '周明遠 (AI)'] as const;
const DEFAULT_CHARS = ['lin-qinghe', 'chen-yuxuan', 'su-yuqing', 'zhou-mingyuan'] as const;

export interface RoomHostAdapter {
  send(clientId: string, msg: S2CMessage): void;
  scheduleAlarm(atTimestampMs: number): void;
  now(): number;
  randomToken(): string;
  randomSeed(): string;
}

interface InternalSeat extends RoomSeatInfo {
  token: string | null;
  clientId: string | null;
}

export interface PersistedRoomData {
  roomCode: string;
  hostSeat: Seat;
  phase: RoomPhase;
  rulePreset: RulePresetKey;
  botDifficulty: BotDifficulty;
  matchFormat?: MatchFormat;
  matchStats?: MatchStats;
  roundNumber: number;
  seq: number;
  dealer: Seat;
  dealerStreak: number;
  prevailingWind: Wind;
  turnDeadline: number | null;
  botDueAt: number | null;
  lastDiscard: { seat: Seat; tile: TileId } | null;
  seats: [InternalSeat, InternalSeat, InternalSeat, InternalSeat];
  roundState: RoundState | null;
  settlement: RoundSettlement | null;
  // Persist only the cooldown, not a chat history or any additional game actions.
  lastStampAt?: Partial<Record<Seat, number>>;
  spectatorClientIds?: string[];
  sharedReplayId?: string;
}

function presetToConfig(key: RulePresetKey): RuleConfig {
  switch (key) {
    case 'casual':
      return CASUAL_TW16_CONFIG;
    case 'competitive':
      return COMPETITIVE_TW16_CONFIG;
    default:
      return STANDARD_TW16_CONFIG;
  }
}

function createEmptySeat(seat: Seat): InternalSeat {
  return {
    seat,
    kind: 'empty',
    name: '',
    characterId: DEFAULT_CHARS[seat],
    ready: false,
    connected: false,
    score: 20000,
    token: null,
    clientId: null,
  };
}

export class RoomController {
  private data: PersistedRoomData;
  private adapter: RoomHostAdapter;
  private clientToSeat = new Map<string, Seat>();

  constructor(roomCode: string, adapter: RoomHostAdapter, restored?: PersistedRoomData | null, liveClients: ReadonlySet<string> = new Set()) {
    this.adapter = adapter;
    if (restored) {
      this.data = restored;
      this.data.spectatorClientIds = (restored.spectatorClientIds ?? []).filter(id => liveClients.has(id));
      for (const s of this.data.seats) {
        if (s.kind !== 'human') continue;
        if (s.clientId && liveClients.has(s.clientId)) {
          s.connected = true;
          this.clientToSeat.set(s.clientId, s.seat);
        } else if (this.data.phase === 'waiting') {
          this.data.seats[s.seat] = createEmptySeat(s.seat);
        } else {
          s.clientId = null;
          s.connected = false;
        }
      }
      this.ensureConnectedHost();
      if (this.data.phase === 'playing' && this.data.turnDeadline === null && this.data.botDueAt === null) {
        this.scheduleNextTick();
      }
    } else {
      this.data = {
        roomCode,
        hostSeat: 0,
        phase: 'waiting',
        rulePreset: 'standard',
        botDifficulty: 'normal',
        roundNumber: 0,
        seq: 0,
        dealer: 0,
        dealerStreak: 0,
        prevailingWind: 0,
        turnDeadline: null,
        botDueAt: null,
        lastDiscard: null,
        seats: [createEmptySeat(0), createEmptySeat(1), createEmptySeat(2), createEmptySeat(3)],
        roundState: null,
        settlement: null,
      };
    }
  }

  exportState(): PersistedRoomData {
    return this.data;
  }

  getSnapshot(): RoomSnapshot {
    return {
      roomCode: this.data.roomCode,
      hostSeat: this.data.hostSeat,
      phase: this.data.phase,
      rulePreset: this.data.rulePreset,
      botDifficulty: this.data.botDifficulty,
      matchFormat: this.data.matchFormat ?? 'free',
      matchStats: this.data.matchStats ?? emptyMatchStats(),
      matchComplete: isMatchComplete(this.data.matchFormat ?? 'free', this.data.roundState),
      spectatorCount: this.data.spectatorClientIds?.length ?? 0,
      roundNumber: this.data.roundNumber,
      seats: this.data.seats.map((s) => ({
        seat: s.seat,
        kind: s.kind,
        name: s.name,
        characterId: s.characterId,
        ready: s.ready,
        connected: s.connected,
        score: s.score,
      })) as [RoomSeatInfo, RoomSeatInfo, RoomSeatInfo, RoomSeatInfo],
      turnDeadline: this.data.turnDeadline,
      lastDiscard: this.data.lastDiscard,
    };
  }

  handleMessage(clientId: string, msg: C2SMessage): void {
    if (this.data.spectatorClientIds?.includes(clientId) && msg.t !== 'ping' && msg.t !== 'join') {
      this.adapter.send(clientId, { t: 'error', code: 'SPECTATOR_READ_ONLY', message: '觀戰者不能操作牌局' });
      return;
    }
    switch (msg.t) {
      case 'ping':
        this.adapter.send(clientId, { t: 'pong' });
        return;

      case 'join':
        this.handleJoin(clientId, msg.name, msg.characterId, msg.token, msg.spectate);
        return;

      case 'sit':
        this.handleSit(clientId, msg.seat);
        return;

      case 'update_character':
        this.handleUpdateCharacter(clientId, msg.characterId);
        return;

      case 'update_config':
        this.handleUpdateConfig(clientId, msg.rulePreset, msg.botDifficulty, msg.matchFormat);
        return;

      case 'ready':
        this.handleReady(clientId, msg.ready);
        return;

      case 'start_match':
        this.handleStartMatch(clientId);
        return;

      case 'next_round':
        this.handleNextRound(clientId);
        return;

      case 'action':
        this.handlePlayerAction(clientId, msg.seq, msg.action);
        return;

      case 'stamp':
        this.handleStamp(clientId, msg.stampId);
        return;
    }
  }

  handleDisconnect(clientId: string): void {
    if (this.data.spectatorClientIds?.includes(clientId)) {
      this.data.spectatorClientIds = this.data.spectatorClientIds.filter(id => id !== clientId);
      this.broadcastRoom();
      return;
    }
    const seat = this.clientToSeat.get(clientId);
    this.clientToSeat.delete(clientId);
    if (seat === undefined) return;

    const info = this.data.seats[seat];
    if (info.clientId === clientId) {
      if (this.data.phase === 'waiting') {
        this.data.seats[seat] = createEmptySeat(seat);
      } else {
        info.clientId = null;
        info.connected = false;
      }
      this.ensureConnectedHost();
      // Do not reset another player's countdown on unrelated disconnects.
      if (this.data.phase === 'playing' && this.findAutomatedPendingSeat() !== null && this.data.botDueAt === null) {
        this.scheduleNextTick();
      }
      this.broadcastRoom();
    }
  }

  private ensureConnectedHost(): void {
    const current = this.data.seats[this.data.hostSeat];
    if (current.kind === 'human' && current.connected) return;
    const next = this.data.seats.find((s) => s.kind === 'human' && s.connected);
    if (next) {
      this.data.hostSeat = next.seat;
      if (this.data.phase === 'waiting') next.ready = true;
    } else if (this.data.phase === 'waiting') {
      this.data.hostSeat = 0;
    }
  }

  handleAlarm(): void {
    const now = this.adapter.now();
    if (this.data.phase !== 'playing' || !this.data.roundState) {
      return;
    }

    // 1. Run pending bot (or disconnected human auto-play) move if due
    if (this.data.botDueAt !== null && now >= this.data.botDueAt) {
      this.data.botDueAt = null;
      const acted = this.stepAutomatedSeat();
      if (acted) return;
      // A disconnected player may have rejoined before the auto-play alarm fired.
      this.scheduleNextTick();
      this.broadcastGameState([]);
      return;
    }

    // 2. Enforce human turn / claim timeout
    if (this.data.turnDeadline !== null && now >= this.data.turnDeadline) {
      this.data.turnDeadline = null;
      this.handleTurnTimeout();
    }
  }

  private handleJoin(
    clientId: string,
    rawName: string,
    characterId: string,
    token?: string,
    spectate = false,
  ): void {
    const name = rawName.trim().slice(0, 16) || '雀士';

    // A socket may own at most one seat, even if it presents a different token.
    if (this.clientToSeat.has(clientId) || this.data.spectatorClientIds?.includes(clientId)) {
      this.adapter.send(clientId, { t: 'error', code: 'ALREADY_JOINED', message: '此連線已加入房間' });
      return;
    }

    // Reconnect by token
    if (token) {
      const existing = this.data.seats.find((s) => s.kind === 'human' && s.token === token);
      if (existing) {
        if (existing.clientId && existing.clientId !== clientId) {
          this.clientToSeat.delete(existing.clientId);
        }
        existing.clientId = clientId;
        existing.connected = true;
        this.clientToSeat.set(clientId, existing.seat);
        this.ensureConnectedHost();
        if (this.data.phase === 'playing' && this.data.botDueAt !== null && this.findAutomatedPendingSeat() === null) {
          this.scheduleNextTick();
        }
        this.adapter.send(clientId, {
          t: 'welcome',
          token: existing.token!,
          seat: existing.seat,
          room: this.getSnapshot(),
        });
        if (this.data.roundState) {
          this.broadcastGameState([]);
        }
        this.broadcastRoom();
        return;
      }
    }

    // A fifth visitor, or a visitor to a live match, receives only a public view.
    const empty = this.data.seats.find((s) => s.kind === 'empty');
    if (spectate || this.data.phase !== 'waiting' || !empty) {
      this.joinSpectator(clientId);
      return;
    }

    const newToken = this.adapter.randomToken();
    const isFirstHuman = this.data.seats.every((s) => s.kind !== 'human');
    if (isFirstHuman) {
      this.data.hostSeat = empty.seat;
    }

    empty.kind = 'human';
    empty.name = name;
    empty.characterId = characterId || DEFAULT_CHARS[empty.seat];
    empty.ready = empty.seat === this.data.hostSeat;
    empty.connected = true;
    empty.token = newToken;
    empty.clientId = clientId;

    this.clientToSeat.set(clientId, empty.seat);

    this.adapter.send(clientId, {
      t: 'welcome',
      token: newToken,
      seat: empty.seat,
      room: this.getSnapshot(),
    });
    this.broadcastRoom();
  }

  private joinSpectator(clientId: string): void {
    const spectators = (this.data.spectatorClientIds ??= []);
    if (spectators.length >= MAX_SPECTATORS) {
      this.adapter.send(clientId, { t: 'error', code: 'SPECTATORS_FULL', message: '觀戰席已滿' });
      return;
    }
    spectators.push(clientId);
    this.adapter.send(clientId, { t: 'welcome', token: '', seat: null, room: this.getSnapshot() });
    if (this.data.roundState) this.sendGameState(clientId, null, []);
    this.broadcastRoom();
  }

  private handleSit(clientId: string, targetSeat: Seat): void {
    if (this.data.phase !== 'waiting') return;
    const curSeat = this.clientToSeat.get(clientId);
    if (curSeat === undefined || curSeat === targetSeat) return;

    const target = this.data.seats[targetSeat];
    if (target.kind !== 'empty') {
      this.adapter.send(clientId, {
        t: 'error',
        code: 'SEAT_TAKEN',
        message: '該座位已有人',
      });
      return;
    }

    const cur = this.data.seats[curSeat];
    const wasHost = this.data.hostSeat === curSeat;
    this.data.seats[targetSeat] = { ...cur, seat: targetSeat };
    this.data.seats[curSeat] = createEmptySeat(curSeat);
    if (wasHost) {
      this.data.hostSeat = targetSeat;
    }
    this.clientToSeat.set(clientId, targetSeat);
    this.adapter.send(clientId, {
      t: 'welcome',
      token: this.data.seats[targetSeat].token!,
      seat: targetSeat,
      room: this.getSnapshot(),
    });
    this.broadcastRoom();
  }

  private handleUpdateCharacter(clientId: string, characterId: string): void {
    if (this.data.phase !== 'waiting') return;
    const seat = this.clientToSeat.get(clientId);
    if (seat === undefined) return;
    this.data.seats[seat].characterId = characterId;
    this.broadcastRoom();
  }

  private handleUpdateConfig(
    clientId: string,
    rulePreset: RulePresetKey,
    botDifficulty: BotDifficulty,
    matchFormat?: MatchFormat,
  ): void {
    if (this.data.phase !== 'waiting') return;
    const seat = this.clientToSeat.get(clientId);
    if (seat !== this.data.hostSeat) {
      this.adapter.send(clientId, {
        t: 'error',
        code: 'NOT_HOST',
        message: '只有房主可以更改房間設定',
      });
      return;
    }
    this.data.rulePreset = rulePreset;
    this.data.botDifficulty = botDifficulty;
    if (isMatchFormat(matchFormat)) this.data.matchFormat = matchFormat;
    this.broadcastRoom();
  }

  private handleReady(clientId: string, ready: boolean): void {
    if (this.data.phase !== 'waiting') return;
    const seat = this.clientToSeat.get(clientId);
    if (seat === undefined) return;
    this.data.seats[seat].ready = ready;
    this.broadcastRoom();
  }

  private handleStartMatch(clientId: string): void {
    if (this.data.phase !== 'waiting') return;
    const seat = this.clientToSeat.get(clientId);
    if (seat !== this.data.hostSeat) {
      this.adapter.send(clientId, {
        t: 'error',
        code: 'NOT_HOST',
        message: '只有房主可以開始對局',
      });
      return;
    }

    const unreadyOther = this.data.seats.some(
      (s) => s.kind === 'human' && s.seat !== this.data.hostSeat && !s.ready,
    );
    if (unreadyOther) {
      this.adapter.send(clientId, {
        t: 'error',
        code: 'PLAYERS_NOT_READY',
        message: '尚有玩家未準備完成',
      });
      return;
    }

    // Fill empty seats with AI bots
    for (const s of this.data.seats) {
      if (s.kind === 'empty') {
        s.kind = 'bot';
        s.name = BOT_NAMES[s.seat];
        s.characterId = DEFAULT_CHARS[s.seat];
        s.ready = true;
        s.connected = true;
      }
      s.score = 20000;
    }

    this.data.roundNumber = 1;
    this.data.matchStats = emptyMatchStats();
    this.data.dealer = 0;
    this.data.dealerStreak = 0;
    this.data.prevailingWind = 0;
    this.beginRound();
  }

  private handleNextRound(clientId: string): void {
    if (this.data.phase !== 'round_over' || !this.data.roundState?.result ||
        isMatchComplete(this.data.matchFormat ?? 'free', this.data.roundState)) return;
    const seat = this.clientToSeat.get(clientId);
    if (seat !== this.data.hostSeat) {
      this.adapter.send(clientId, {
        t: 'error',
        code: 'NOT_HOST',
        message: '只有房主可以開啟下一局',
      });
      return;
    }

    const prev = this.data.roundState;
    const dealerRetains =
      prev.result!.winType === 'exhaustive_draw' || prev.result!.winners.includes(prev.dealer);

    this.data.dealer = dealerRetains ? prev.dealer : (((prev.dealer + 1) % 4) as Seat);
    this.data.dealerStreak = dealerRetains ? prev.dealerStreak + 1 : 0;
    if (!dealerRetains && this.data.dealer === 0) {
      this.data.prevailingWind = ((prev.prevailingWind + 1) % 4) as Wind;
    }
    this.data.roundNumber += 1;
    this.beginRound();
  }

  private beginRound(): void {
    const config = presetToConfig(this.data.rulePreset);
    const seed = this.adapter.randomSeed();
    const { state, events } = createRound({
      seed,
      dealer: this.data.dealer,
      dealerStreak: this.data.dealerStreak,
      prevailingWind: this.data.prevailingWind,
      config,
    });

    this.data.roundState = state;
    this.data.settlement = null;
    delete this.data.sharedReplayId;
    this.data.lastDiscard = null;
    this.data.phase = state.phase === 'round_over' ? 'round_over' : 'playing';
    this.data.seq += 1;

    if (state.phase === 'round_over') {
      this.finalizeRound();
    }
    this.scheduleNextTick();
    this.broadcastGameState(events);
  }

  private handlePlayerAction(clientId: string, seq: number, action: PlayerAction): void {
    if (this.data.phase !== 'playing' || !this.data.roundState) return;
    const seat = this.clientToSeat.get(clientId);
    if (seat === undefined || seat !== action.seat) {
      this.adapter.send(clientId, {
        t: 'error',
        code: 'WRONG_SEAT',
        message: '無法替其他座位執行動作',
      });
      return;
    }
    if (seq !== this.data.seq) {
      this.adapter.send(clientId, {
        t: 'error',
        code: 'STALE_SEQ',
        message: '動作序號已過期',
      });
      return;
    }

    try {
      this.commitAction(action);
    } catch (err) {
      this.adapter.send(clientId, {
        t: 'error',
        code: 'ILLEGAL_ACTION',
        message: err instanceof Error ? err.message : '不合法的動作',
      });
    }
  }

  private commitAction(action: PlayerAction): void {
    const prev = this.data.roundState!;
    const { state, events } = applyAction(prev, action);
    this.data.roundState = state;
    this.data.seq += 1;

    for (const ev of events) {
      if (ev.type === 'tile_discarded') {
        this.data.lastDiscard = { seat: ev.seat, tile: ev.tile };
      } else if (ev.type === 'meld_declared' && ev.fromSeat !== undefined) {
        this.data.lastDiscard = null;
      } else if (ev.type === 'claimed_win') {
        this.data.lastDiscard = null;
      }
    }

    if (state.phase === 'round_over') {
      this.finalizeRound();
    }

    this.scheduleNextTick();
    this.broadcastGameState(events);
  }

  private finalizeRound(): void {
    const state = this.data.roundState!;
    const settlement = settleRound(state);
    this.data.settlement = settlement;
    this.data.matchStats = recordMatchRound(this.data.matchStats ?? emptyMatchStats(), settlement, state.result?.loser);
    this.data.phase = 'round_over';
    this.data.turnDeadline = null;
    this.data.botDueAt = null;
    for (let i = 0; i < 4; i++) {
      this.data.seats[i].score += settlement.netDeltas[i];
    }
  }

  private findAutomatedPendingSeat(): Seat | null {
    const state = this.data.roundState;
    if (!state || state.phase === 'round_over') return null;

    if (state.phase === 'self_action') {
      const info = this.data.seats[state.turn];
      if (info.kind === 'bot' || (info.kind === 'human' && !info.connected)) {
        return state.turn;
      }
      return null;
    }

    if (state.phase === 'claim_window' && state.pendingClaim) {
      for (const s of state.pendingClaim.eligibleSeats) {
        if (state.pendingClaim.responses[s] !== undefined) continue;
        const info = this.data.seats[s];
        if (info.kind === 'bot' || (info.kind === 'human' && !info.connected)) {
          return s;
        }
      }
    }
    return null;
  }

  private stepAutomatedSeat(): boolean {
    const seat = this.findAutomatedPendingSeat();
    if (seat === null || !this.data.roundState) return false;

    const bot = createHeuristicBot(this.data.botDifficulty, this.data.seq + seat * 31 + 7);
    const view = projectViewForSeat(this.data.roundState, seat);
    const action = bot.chooseAction(view);
    this.commitAction(action);
    return true;
  }

  private handleTurnTimeout(): void {
    const state = this.data.roundState;
    if (!state || state.phase === 'round_over') return;

    if (state.phase === 'claim_window') {
      const { state: next, events } = resolveClaimTimeout(state);
      this.data.roundState = next;
      this.data.seq += 1;
      if (next.phase === 'round_over') {
        this.finalizeRound();
      }
      this.scheduleNextTick();
      this.broadcastGameState(events);
      return;
    }

    // Self-action timeout: discard lastDrawnTile if legal, else last tile in hand
    const legal = getLegalActions(state, state.turn);
    const discards = legal.filter(
      (a): a is Extract<PlayerAction, { type: 'discard' }> => a.type === 'discard',
    );
    if (discards.length === 0) return;

    const preferred =
      state.lastDrawnTile !== null
        ? discards.find((d) => d.tile === state.lastDrawnTile)
        : undefined;
    this.commitAction(preferred ?? discards[discards.length - 1]);
  }

  private scheduleNextTick(): void {
    const state = this.data.roundState;
    if (!state || state.phase === 'round_over') {
      this.data.turnDeadline = null;
      this.data.botDueAt = null;
      return;
    }

    const now = this.adapter.now();
    const autoSeat = this.findAutomatedPendingSeat();
    if (autoSeat !== null) {
      const delayMs = state.phase === 'claim_window' ? 350 : 600;
      this.data.botDueAt = now + delayMs;
      this.data.turnDeadline = null;
      this.adapter.scheduleAlarm(this.data.botDueAt);
      return;
    }

    this.data.botDueAt = null;
    const timeoutSec =
      state.phase === 'claim_window'
        ? state.config.claimTimeoutSec
        : state.config.turnTimeoutSec;
    this.data.turnDeadline = now + timeoutSec * 1000;
    this.adapter.scheduleAlarm(this.data.turnDeadline);
  }

  private handleStamp(clientId: string, stampId: StampId): void {
    if (this.data.phase !== 'playing' || !isStampId(stampId)) return;
    const seat = this.clientToSeat.get(clientId);
    if (seat === undefined) return;
    const sender = this.data.seats[seat];
    if (sender.kind !== 'human' || !sender.connected || sender.clientId !== clientId) return;

    const now = this.adapter.now();
    const last = this.data.lastStampAt?.[seat];
    if (last !== undefined && now - last < STAMP_COOLDOWN_MS) return;
    (this.data.lastStampAt ??= {})[seat] = now;

    const message: S2CMessage = { t: 'stamp', seat, stampId };
    for (const player of this.data.seats) {
      if (player.kind === 'human' && player.connected && player.clientId) {
        this.adapter.send(player.clientId, message);
      }
    }
    for (const id of this.data.spectatorClientIds ?? []) this.adapter.send(id, message);
  }

  private broadcastRoom(): void {
    const room = this.getSnapshot();
    for (const s of this.data.seats) {
      if (s.kind === 'human' && s.clientId) {
        this.adapter.send(s.clientId, { t: 'room', room });
      }
    }
    for (const id of this.data.spectatorClientIds ?? []) this.adapter.send(id, { t: 'room', room });
  }

  private broadcastGameState(events: GameEvent[]): void {
    for (const s of this.data.seats) {
      if (s.kind === 'human' && s.clientId) this.sendGameState(s.clientId, s.seat, events);
    }
    for (const id of this.data.spectatorClientIds ?? []) this.sendGameState(id, null, events);
  }

  private sendGameState(clientId: string, seat: Seat | null, events: GameEvent[]): void {
    const state = this.data.roundState;
    if (!state) return;
    const replay =
      state.phase === 'round_over' && seat !== null
        ? {
            seed: state.rngSeed,
            dealer: state.dealer,
            dealerStreak: state.dealerStreak,
            prevailingWind: state.prevailingWind,
            actions: state.actionLog,
          }
        : null;
    this.adapter.send(clientId, {
      t: 'state',
      seq: this.data.seq,
      room: this.getSnapshot(),
      view: seat === null ? projectSpectatorView(state) : projectViewForSeat(state, seat),
      events: projectEventsForSeat(events, seat, state.phase === 'round_over'),
      settlement: this.data.settlement,
      replay,
    });
  }
}
