import type { BotDifficulty } from '../ai';
import type { StampId } from './stamps';
import type { MatchFormat, MatchStats } from '../engine/match';
import type {
  GameEvent,
  PlayerAction,
  PlayerView,
  RoundSettlement,
  Seat,
  TileId,
} from '../engine';

export type RulePresetKey = 'standard' | 'casual' | 'competitive';
export type RoomPhase = 'waiting' | 'playing' | 'round_over';

export interface RoomSeatInfo {
  seat: Seat;
  kind: 'empty' | 'human' | 'bot';
  name: string;
  characterId: string;
  ready: boolean;
  connected: boolean;
  score: number;
}

export interface RoomSnapshot {
  roomCode: string;
  hostSeat: Seat;
  phase: RoomPhase;
  rulePreset: RulePresetKey;
  botDifficulty: BotDifficulty;
  matchFormat?: MatchFormat;
  matchStats?: MatchStats;
  matchComplete?: boolean;
  spectatorCount?: number;
  roundNumber: number;
  seats: [RoomSeatInfo, RoomSeatInfo, RoomSeatInfo, RoomSeatInfo];
  turnDeadline: number | null;
  lastDiscard: { seat: Seat; tile: TileId } | null;
}

export type C2SMessage =
  | { t: 'join'; name: string; characterId: string; token?: string; spectate?: boolean }
  | { t: 'sit'; seat: Seat }
  | { t: 'update_character'; characterId: string }
  | { t: 'update_config'; rulePreset: RulePresetKey; botDifficulty: BotDifficulty; matchFormat?: MatchFormat }
  | { t: 'ready'; ready: boolean }
  | { t: 'start_match' }
  | { t: 'next_round' }
  | { t: 'action'; seq: number; action: PlayerAction }
  | { t: 'stamp'; stampId: StampId }
  | { t: 'ping' };

export interface OnlineReplayPayload {
  seed: string;
  dealer: Seat;
  dealerStreak: number;
  prevailingWind: 0 | 1 | 2 | 3;
  actions: PlayerAction[];
}

export type S2CMessage =
  | { t: 'welcome'; token: string; seat: Seat | null; room: RoomSnapshot }
  | { t: 'room'; room: RoomSnapshot }
  | {
      t: 'state';
      seq: number;
      room: RoomSnapshot;
      view: PlayerView;
      events: GameEvent[];
      settlement: RoundSettlement | null;
      replay?: OnlineReplayPayload | null;
    }
  | { t: 'error'; code: string; message: string }
  | { t: 'stamp'; seat: Seat; stampId: StampId }
  | { t: 'pong' };
