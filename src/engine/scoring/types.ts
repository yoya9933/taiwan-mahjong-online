import type { HandDecomposition } from '../hand/decompose';
import type { RuleConfig } from '../rules/config';
import type { Meld, RoundWinType, Seat, TileId, Wind } from '../state';

export interface TaiItem {
  id: string;
  name: string;
  tai: number;
  detail?: string;
}

export type ScoringWinType =
  | 'self_draw'
  | 'discard'
  | 'rob_kong'
  | 'eight_flowers'
  | 'seven_steal_one';

export interface WinContext {
  winnerSeat: Seat;
  seatWind: Wind;
  prevailingWind: Wind;
  dealer: Seat;
  dealerStreak: number;
  /**
   * Concealed hand tiles.
   * For `self_draw`, includes `winningTile`.
   * For `discard` / `rob_kong`, excludes `winningTile`.
   */
  hand: TileId[];
  melds: Meld[];
  flowers: TileId[];
  winningTile: TileId;
  winType: ScoringWinType;
  loserSeat?: Seat;
  isKongDraw?: boolean;
  isLastTile?: boolean;
  isHeavenlyWin?: boolean;
  isEarthlyWin?: boolean;
  isHumanWin?: boolean;
  isHeavenlyReady?: boolean;
  isEarthlyReady?: boolean;
  config: RuleConfig;
}

export interface ScoreBreakdown {
  items: TaiItem[];
  totalTai: number;
  bestDecomposition: HandDecomposition | null;
}

export interface PaymentEntry {
  fromSeat: Seat;
  handTai: number;
  dealerExtraTai: number;
  totalTai: number;
  amount: number;
}

export interface WinnerSettlement {
  winnerSeat: Seat;
  breakdown: ScoreBreakdown;
  paymentsFrom: PaymentEntry[];
}

export interface RoundSettlement {
  winType: RoundWinType;
  winners: WinnerSettlement[];
  netDeltas: [number, number, number, number];
}
