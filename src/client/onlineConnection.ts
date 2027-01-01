import type { RoomSnapshot, S2CMessage } from '../shared/protocol';

export interface StoredSession {
  roomCode: string;
  token: string;
  name: string;
  characterId: string;
}

export const RECONNECT_BASE_DELAY_MS = 1000;
export const RECONNECT_MAX_DELAY_MS = 12000;
export const RECONNECT_MAX_ATTEMPTS = 8;
export const DEFAULT_PLAYER_NAME = '雀士';

const FATAL_JOIN_ERROR_CODES = new Set(['ROOM_IN_PROGRESS', 'ROOM_FULL', 'SESSION_REPLACED']);

export function normalizeSessionName(name: string): string {
  return name.trim().slice(0, 16) || DEFAULT_PLAYER_NAME;
}

export function createStoredSession(params: {
  roomCode: string;
  token: string;
  name: string;
  characterId: string;
}): StoredSession {
  return {
    roomCode: params.roomCode.trim().toUpperCase(),
    token: params.token,
    name: normalizeSessionName(params.name),
    characterId: params.characterId.trim(),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function parseStoredSession(raw: string | null): StoredSession | null {
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(parsed)) return null;
  const { roomCode, token, name, characterId } = parsed;
  if (
    typeof roomCode !== 'string' ||
    typeof token !== 'string' ||
    typeof name !== 'string' ||
    typeof characterId !== 'string'
  ) {
    return null;
  }
  const normalizedRoomCode = roomCode.trim().toUpperCase();
  if (!normalizedRoomCode || !token.trim() || !characterId.trim()) {
    return null;
  }
  return {
    roomCode: normalizedRoomCode,
    token,
    name: normalizeSessionName(name),
    characterId: characterId.trim(),
  };
}

export function isFatalJoinErrorCode(code: string): boolean {
  return FATAL_JOIN_ERROR_CODES.has(code);
}

export function reconnectDelayMs(attempt: number): number {
  const safeAttempt = Number.isFinite(attempt) && attempt > 0 ? Math.floor(attempt) : 0;
  return Math.min(
    RECONNECT_MAX_DELAY_MS,
    RECONNECT_BASE_DELAY_MS * 2 ** Math.min(safeAttempt, 20),
  );
}

export type ReconnectDecision =
  | { kind: 'stop' }
  | { kind: 'retry'; delayMs: number; nextAttempt: number }
  | { kind: 'exhausted' };

export function decideReconnect(params: {
  attempt: number;
  manualLeave: boolean;
  roomCode: string;
  stored: Pick<StoredSession, 'roomCode'> | null;
}): ReconnectDecision {
  if (params.manualLeave) return { kind: 'stop' };
  const normalizedRoomCode = params.roomCode.trim().toUpperCase();
  if (!params.stored || params.stored.roomCode.trim().toUpperCase() !== normalizedRoomCode) {
    return { kind: 'stop' };
  }
  const attempt =
    Number.isFinite(params.attempt) && params.attempt > 0 ? Math.floor(params.attempt) : 0;
  if (attempt >= RECONNECT_MAX_ATTEMPTS) {
    return { kind: 'exhausted' };
  }
  return {
    kind: 'retry',
    delayMs: reconnectDelayMs(attempt),
    nextAttempt: attempt + 1,
  };
}

export function shouldResetReconnectAttemptsOnMessage(message: {
  t: S2CMessage['t'];
  room?: { phase: RoomSnapshot['phase'] };
}): boolean {
  if (message.t === 'state') return true;
  return (message.t === 'welcome' || message.t === 'room') && message.room?.phase === 'waiting';
}

export function resolveManualReconnectSession(
  stored: StoredSession | null,
  expectedRoomCode: string,
): StoredSession | null {
  if (!stored) return null;
  const expected = expectedRoomCode.trim().toUpperCase();
  if (!expected || stored.roomCode.trim().toUpperCase() !== expected) return null;
  return stored;
}
