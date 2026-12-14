import type { ReplayRecord } from '../src/shared/replay';
import type { PersistedRoomData } from './roomController';

export const REPLAY_ID_RE = /^[a-f0-9]{32}$/;

export function createPublicReplay(data: PersistedRoomData, id: string, createdAt: number): ReplayRecord | null {
  const state = data.roundState;
  const settlement = data.settlement;
  if (data.phase !== 'round_over' || state?.phase !== 'round_over' || !settlement || !REPLAY_ID_RE.test(id)) return null;
  const scoresAfter = data.seats.map(s => s.score) as ReplayRecord['scoresAfter'];
  const scoresBefore = scoresAfter.map((score, seat) => score - settlement.netDeltas[seat]) as ReplayRecord['scoresBefore'];
  return {
    version: 1, id, createdAt, mode: 'online', roundNumber: data.roundNumber,
    seed: state.rngSeed, dealer: state.dealer, dealerStreak: state.dealerStreak,
    prevailingWind: state.prevailingWind, config: state.config,
    // Public links do not identify the private room or disclose player nicknames.
    seatNames: data.seats.map(s => s.kind === 'bot' ? 'AI ' + (s.seat + 1) : '玩家 ' + (s.seat + 1)) as ReplayRecord['seatNames'],
    seatCharacterIds: data.seats.map(s => s.characterId) as ReplayRecord['seatCharacterIds'],
    scoresBefore, scoresAfter, actions: state.actionLog, settlement,
  };
}

export async function storePublicReplay(db: D1Database, record: ReplayRecord, rulePreset: string): Promise<void> {
  await db.prepare(`INSERT INTO replays (
    id, room_code, round_number, created_at, seed, dealer, dealer_streak, prevailing_wind,
    rule_preset, seat_names_json, seat_chars_json, actions_json, settlement_json,
    config_json, scores_before_json, scores_after_json
  ) VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) `).bind(
    record.id, record.roundNumber, record.createdAt, record.seed, record.dealer, record.dealerStreak,
    record.prevailingWind, rulePreset, JSON.stringify(record.seatNames), JSON.stringify(record.seatCharacterIds),
    JSON.stringify(record.actions), JSON.stringify(record.settlement), JSON.stringify(record.config),
    JSON.stringify(record.scoresBefore), JSON.stringify(record.scoresAfter),
  ).run();
}

interface ReplayRow {
  id: string; round_number: number; created_at: number; seed: string;
  dealer: ReplayRecord['dealer']; dealer_streak: number; prevailing_wind: ReplayRecord['prevailingWind'];
  seat_names_json: string; seat_chars_json: string; actions_json: string; settlement_json: string;
  config_json: string; scores_before_json: string; scores_after_json: string;
}

export async function readPublicReplay(db: D1Database, id: string): Promise<ReplayRecord | null> {
  if (!REPLAY_ID_RE.test(id)) return null;
  const row = await db.prepare(`SELECT id, round_number, created_at, seed, dealer, dealer_streak,
    prevailing_wind, seat_names_json, seat_chars_json, actions_json, settlement_json,
    config_json, scores_before_json, scores_after_json FROM replays
    WHERE id = ? AND config_json IS NOT NULL AND scores_before_json IS NOT NULL AND scores_after_json IS NOT NULL`)
    .bind(id).first<ReplayRow>();
  if (!row) return null;
  return {
    version: 1, id: row.id, createdAt: row.created_at, mode: 'online', roundNumber: row.round_number,
    seed: row.seed, dealer: row.dealer, dealerStreak: row.dealer_streak, prevailingWind: row.prevailing_wind,
    config: JSON.parse(row.config_json), seatNames: JSON.parse(row.seat_names_json),
    seatCharacterIds: JSON.parse(row.seat_chars_json), scoresBefore: JSON.parse(row.scores_before_json),
    scoresAfter: JSON.parse(row.scores_after_json), actions: JSON.parse(row.actions_json),
    settlement: JSON.parse(row.settlement_json),
  };
}
