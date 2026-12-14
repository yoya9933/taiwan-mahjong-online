import type { PlayerView, Seat, TileId } from '../../engine';

// Only animate a single newly appended public discard. Initial snapshots,
// rewind/reconnect catch-up, and unchanged views must not fabricate a throw.
export function getNewDiscard(previous: PlayerView | null, next: PlayerView): { seat: Seat; tile: TileId } | null {
  if (!previous || previous.viewerSeat !== next.viewerSeat ||
      previous.phase === 'round_over' || next.phase === 'round_over') return null;
  let result: { seat: Seat; tile: TileId } | null = null;
  for (const player of next.players) {
    const before = previous.players[player.seat].discards;
    const after = player.discards;
    if (after.length < before.length || !before.every((id, i) => after[i] === id)) return null;
    if (after.length === before.length) continue;
    if (result || after.length !== before.length + 1) return null;
    result = { seat: player.seat, tile: after[after.length - 1] };
  }
  return result;
}
