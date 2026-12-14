import type { RuleConfig } from './rules/config';
import type { Seat, TileId, TileKind, Wind } from './tiles';

export type { Seat, TileId, TileKind, Wind };

export type MeldKind = 'chow' | 'pung' | 'kong_exposed' | 'kong_concealed' | 'kong_added';

export interface Meld {
  kind: MeldKind;
  tiles: TileId[];
  fromSeat?: Seat;
  claimedTile?: TileId;
}

export type ReadyDeclaration = 'heavenly' | 'earthly';
export type EarlyWin = 'heavenly' | 'earthly' | 'human';

export interface PlayerState {
  seat: Seat;
  hand: TileId[];
  melds: Meld[];
  flowers: TileId[];
  discards: TileId[];
  furitenUntilDraw: boolean;
  readyDeclaration?: ReadyDeclaration;
}

export type Phase = 'self_action' | 'claim_window' | 'round_over';

export type SelfAction =
  | { type: 'discard'; seat: Seat; tile: TileId }
  | { type: 'declare_ready'; seat: Seat; tile: TileId }
  | { type: 'win_self'; seat: Seat }
  | { type: 'kong_concealed'; seat: Seat; tiles: [TileId, TileId, TileId, TileId] }
  | { type: 'kong_added'; seat: Seat; tile: TileId };

export type ClaimResponseAction =
  | { type: 'pass'; seat: Seat }
  | { type: 'win_discard'; seat: Seat }
  | { type: 'kong_exposed'; seat: Seat; tiles: [TileId, TileId, TileId] }
  | { type: 'pung'; seat: Seat; tiles: [TileId, TileId] }
  | { type: 'chow'; seat: Seat; tiles: [TileId, TileId] };

export type PlayerAction = SelfAction | ClaimResponseAction;

export interface ClaimWindow {
  kind: 'discard' | 'rob_kong';
  fromSeat: Seat;
  targetTile: TileId;
  addedKongMeldIndex?: number;
  eligibleSeats: Seat[];
  winEligibleSeats: Seat[];
  responses: Partial<Record<Seat, ClaimResponseAction>>;
}

export type RoundWinType = 'self_draw' | 'discard' | 'rob_kong' | 'eight_flowers' | 'exhaustive_draw';

export interface RoundResult {
  winType: RoundWinType;
  winners: Seat[];
  loser?: Seat;
  winningTile?: TileId;
  isKongDraw?: boolean;
  isLastTile?: boolean;
  earlyWinBySeat?: Partial<Record<Seat, EarlyWin>>;
}

export type GameEvent =
  | { type: 'round_started'; dealer: Seat; dealerStreak: number; prevailingWind: Wind }
  | { type: 'tile_drawn'; seat: Seat; fromTail: boolean }
  | { type: 'flower_replaced'; seat: Seat; flower: TileId }
  | { type: 'tile_discarded'; seat: Seat; tile: TileId }
  | { type: 'ready_declared'; seat: Seat; declaration: ReadyDeclaration }
  | { type: 'meld_declared'; seat: Seat; kind: MeldKind; tiles: TileId[]; fromSeat?: Seat }
  | { type: 'player_passed'; seat: Seat }
  | { type: 'claimed_win'; winners: Seat[]; fromSeat: Seat; tile: TileId; isRobKong: boolean }
  | { type: 'self_win'; seat: Seat; tile: TileId; isEightFlowers: boolean; isKongDraw: boolean }
  | { type: 'exhaustive_draw' };

export interface RoundState {
  wall: TileId[];
  wallHead: number;
  wallTail: number;
  dealer: Seat;
  dealerStreak: number;
  prevailingWind: Wind;
  turn: Seat;
  phase: Phase;
  players: [PlayerState, PlayerState, PlayerState, PlayerState];
  pendingClaim: ClaimWindow | null;
  lastDrawnTile: TileId | null;
  lastDrawWasKongReplacement: boolean;
  result: RoundResult | null;
  config: RuleConfig;
  rngSeed: string;
  actionLog: PlayerAction[];
}

export interface CreateRoundParams {
  seed: string;
  dealer?: Seat;
  dealerStreak?: number;
  prevailingWind?: Wind;
  config?: Partial<RuleConfig>;
}

export interface TransitionResult {
  state: RoundState;
  events: GameEvent[];
}

export type ActionType = PlayerAction['type'];

export interface PublicMeld {
  kind: MeldKind;
  tiles: Array<TileId | null>;
  fromSeat?: Seat;
  claimedTile?: TileId;
}

export interface PublicPlayerView {
  seat: Seat;
  handCount: number;
  hand?: TileId[];
  melds: PublicMeld[];
  flowers: TileId[];
  discards: TileId[];
  furitenUntilDraw: boolean;
  readyDeclaration?: ReadyDeclaration;
}

export interface PlayerView {
  viewerSeat: Seat;
  spectator?: boolean;
  dealer: Seat;
  dealerStreak: number;
  prevailingWind: Wind;
  turn: Seat;
  phase: Phase;
  remainingTiles: number;
  hand: TileId[];
  lastDrawnTile: TileId | null;
  players: [PublicPlayerView, PublicPlayerView, PublicPlayerView, PublicPlayerView];
  pendingClaim: {
    kind: 'discard' | 'rob_kong';
    fromSeat: Seat;
    targetTile: TileId;
    eligibleSeats: Seat[];
    respondedSeats: Seat[];
  } | null;
  legalActions: PlayerAction[];
  result: RoundResult | null;
  config: RuleConfig;
}

export function nextSeat(seat: Seat, offset = 1): Seat {
  return ((seat + offset) % 4) as Seat;
}

export function seatDistanceCCW(from: Seat, to: Seat): number {
  return (to - from + 4) % 4;
}

export function tileKindsMatch(a: TileKind, b: TileKind): boolean {
  return a === b;
}
