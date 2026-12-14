-- Cloudflare D1 schema for persistent online Taiwan 16-tile Mahjong replays (M5)
CREATE TABLE IF NOT EXISTS replays (
  id TEXT PRIMARY KEY,
  room_code TEXT,
  round_number INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  seed TEXT NOT NULL,
  dealer INTEGER NOT NULL,
  dealer_streak INTEGER NOT NULL,
  prevailing_wind INTEGER NOT NULL,
  rule_preset TEXT NOT NULL,
  seat_names_json TEXT NOT NULL,
  seat_chars_json TEXT NOT NULL,
  actions_json TEXT NOT NULL,
  settlement_json TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_replays_created_at ON replays (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_replays_room_code ON replays (room_code);
