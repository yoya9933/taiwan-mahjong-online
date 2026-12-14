# AGENTS.md — Taiwan Mahjong Online

## Architecture Rules

1. **`src/engine/` is strictly pure TypeScript**:
   - Never import DOM APIs (`window`, `document`), Node built-ins (`fs`, `crypto`), or Cloudflare Workers globals (`DurableObject`, `WebSocketPair`) inside `src/engine/`.
   - All transitions must be pure functions `(state, action) -> { state, events }` backed by seeded PRNG (`wall.ts`) so client single-player, server RoomDO, and deterministic replay share identical behavior.
2. **Taiwan 16-Tile Rules**:
   - Total deck = 144 tiles (108 suits + 16 winds + 12 dragons + 8 flowers).
   - Hand size = 16 tiles (17 tiles when winning: 5 melds + 1 pair, `requiredMelds = 5 - openMeldCount`).
   - Reserved wall = 16 tiles (8 stacks) by default.
3. **Anti-cheat Perspective Projection**:
   - `RoomDO` holds authoritative `RoundState`; clients only receive seat-projected state and `projectEventsForSeat(events, seat)`. Reconnect and live broadcasts must use the same projection. Regression tests must cover serialized packets, idle WebSocket hibernation and reconnect before auto-play. Never leak `wall`, `rngSeed`, or other players' concealed hand/kong `TileId`s before `round_over`.
4. **Frontend & Visual Style**:
   - React + PixiJS 2.5D table, 100% original Japanese-anime-inspired visual assets (no copyrighted third-party assets or logos).
