import type { RoundState, Seat } from './state';
import type { RoundSettlement } from './scoring/types';

export const MATCH_FORMATS = { free: '自由局', east: '東風戰（一圈）', full: '一將戰（四圈）' } as const;
export type MatchFormat = keyof typeof MATCH_FORMATS;

export function isMatchFormat(value: unknown): value is MatchFormat {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(MATCH_FORMATS, value);
}

export interface SeatMatchStats { rounds: number; wins: number; selfDraws: number; dealIns: number; maxTai: number }
export type MatchStats = [SeatMatchStats, SeatMatchStats, SeatMatchStats, SeatMatchStats];

export function emptyMatchStats(): MatchStats {
  return [0,1,2,3].map(() => ({ rounds: 0, wins: 0, selfDraws: 0, dealIns: 0, maxTai: 0 })) as MatchStats;
}

export function recordMatchRound(stats: MatchStats, settlement: RoundSettlement, loser?: Seat): MatchStats {
  return stats.map((previous, seat) => {
    const winner = settlement.winners.find(w => w.winnerSeat === seat);
    return {
      rounds: previous.rounds + 1,
      wins: previous.wins + Number(Boolean(winner)),
      selfDraws: previous.selfDraws + Number(Boolean(winner) && settlement.winType === 'self_draw'),
      dealIns: previous.dealIns + Number(loser === seat &&
        (settlement.winType === 'discard' || settlement.winType === 'rob_kong')),
      maxTai: Math.max(previous.maxTai, winner?.breakdown.totalTai ?? 0),
    };
  }) as MatchStats;
}

export function isMatchComplete(format: MatchFormat, state: RoundState | null): boolean {
  if (format === 'free' || !state?.result || state.phase !== 'round_over') return false;
  const retains = state.result.winType === 'exhaustive_draw' || state.result.winners.includes(state.dealer);
  return !retains && state.dealer === 3 && state.prevailingWind === (format === 'east' ? 0 : 3);
}

export function rankMatch(scores: readonly number[], stats: MatchStats) {
  // Equal scores use original seat order as a deterministic house tie-break.
  return ([0,1,2,3] as Seat[]).sort((a,b) => scores[b] - scores[a] || a - b)
    .map((seat, index) => ({ seat, rank: index + 1, score: scores[seat], ...stats[seat] }));
}
