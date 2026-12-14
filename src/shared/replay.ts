import type { PlayerAction, RoundSettlement, RuleConfig, Seat, Wind } from '../engine';

export interface ReplayRecord {
  version: 1;
  id: string;
  createdAt: number;
  mode: 'single' | 'online';
  roomCode?: string;
  roundNumber: number;
  seed: string;
  dealer: Seat;
  dealerStreak: number;
  prevailingWind: Wind;
  config: RuleConfig;
  seatNames: [string, string, string, string];
  seatCharacterIds: [string, string, string, string];
  scoresBefore: [number, number, number, number];
  scoresAfter: [number, number, number, number];
  actions: PlayerAction[];
  settlement: RoundSettlement;
}
