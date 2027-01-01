import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PLAYER_NAME,
  RECONNECT_BASE_DELAY_MS,
  RECONNECT_MAX_ATTEMPTS,
  RECONNECT_MAX_DELAY_MS,
  createStoredSession,
  decideReconnect,
  isFatalJoinErrorCode,
  normalizeSessionName,
  parseStoredSession,
  reconnectDelayMs,
  resolveManualReconnectSession,
  shouldResetReconnectAttemptsOnMessage,
} from '../../src/client/onlineConnection';

describe('online connection recovery helpers', () => {
  it('validates and normalizes stored session payloads', () => {
    expect(
      parseStoredSession(
        JSON.stringify({
          roomCode: 'abc123',
          token: ' tok-1 ',
          name: '玩家',
          characterId: 'lin-qinghe',
        }),
      ),
    ).toEqual({
      roomCode: 'ABC123',
      token: ' tok-1 ',
      name: '玩家',
      characterId: 'lin-qinghe',
    });

    expect(parseStoredSession(null)).toBeNull();
    expect(parseStoredSession('')).toBeNull();
    expect(parseStoredSession('{')).toBeNull();
    expect(parseStoredSession('null')).toBeNull();
    expect(parseStoredSession('[]')).toBeNull();
    expect(parseStoredSession(JSON.stringify({ roomCode: 'ABC123', token: 't' }))).toBeNull();
    expect(
      parseStoredSession(
        JSON.stringify({
          roomCode: 123,
          token: 't',
          name: 'n',
          characterId: 'c',
        }),
      ),
    ).toBeNull();
    expect(
      parseStoredSession(
        JSON.stringify({
          roomCode: '   ',
          token: 't',
          name: 'n',
          characterId: 'c',
        }),
      ),
    ).toBeNull();
    expect(
      parseStoredSession(
        JSON.stringify({
          roomCode: 'ABC123',
          token: '',
          name: 'n',
          characterId: 'c',
        }),
      ),
    ).toBeNull();
  });

  it('normalizes blank player names to the server default when storing or parsing sessions', () => {
    expect(DEFAULT_PLAYER_NAME).toBe('雀士');
    expect(normalizeSessionName('')).toBe('雀士');
    expect(normalizeSessionName('   \t  ')).toBe('雀士');
    expect(normalizeSessionName('  小美  ')).toBe('小美');
    expect(normalizeSessionName('一二三四五六七八九十十一十二十三十四')).toHaveLength(16);

    const storedFromBlankName = createStoredSession({
      roomCode: 'abc123',
      token: 'tok-blank',
      name: '   ',
      characterId: 'lin-qinghe',
    });
    expect(storedFromBlankName).toEqual({
      roomCode: 'ABC123',
      token: 'tok-blank',
      name: '雀士',
      characterId: 'lin-qinghe',
    });
    expect(parseStoredSession(JSON.stringify(storedFromBlankName))).toEqual(storedFromBlankName);
    expect(
      parseStoredSession(
        JSON.stringify({
          roomCode: 'ABC123',
          token: 'tok-legacy',
          name: '',
          characterId: 'lin-qinghe',
        }),
      ),
    ).toEqual({
      roomCode: 'ABC123',
      token: 'tok-legacy',
      name: '雀士',
      characterId: 'lin-qinghe',
    });
    expect(
      parseStoredSession(
        JSON.stringify({
          roomCode: 'ABC123',
          token: 'tok-legacy',
          name: ' \t ',
          characterId: 'lin-qinghe',
        }),
      ),
    ).toEqual({
      roomCode: 'ABC123',
      token: 'tok-legacy',
      name: '雀士',
      characterId: 'lin-qinghe',
    });
  });

  it('applies bounded exponential backoff for reconnect attempts', () => {
    expect(reconnectDelayMs(-3)).toBe(RECONNECT_BASE_DELAY_MS);
    expect(reconnectDelayMs(Number.NaN)).toBe(RECONNECT_BASE_DELAY_MS);
    expect(reconnectDelayMs(0)).toBe(RECONNECT_BASE_DELAY_MS);
    expect(reconnectDelayMs(0.9)).toBe(RECONNECT_BASE_DELAY_MS);
    expect(reconnectDelayMs(1)).toBe(RECONNECT_BASE_DELAY_MS * 2);
    expect(reconnectDelayMs(2)).toBe(RECONNECT_BASE_DELAY_MS * 4);
    expect(reconnectDelayMs(10)).toBe(RECONNECT_MAX_DELAY_MS);
    expect(reconnectDelayMs(1000)).toBe(RECONNECT_MAX_DELAY_MS);
  });

  it('only reconnects when the stored session matches and the leave was not manual', () => {
    const stored = { roomCode: 'ABC123' };

    expect(
      decideReconnect({
        attempt: 0,
        manualLeave: true,
        roomCode: 'abc123',
        stored,
      }),
    ).toEqual({ kind: 'stop' });

    expect(
      decideReconnect({
        attempt: 0,
        manualLeave: false,
        roomCode: 'abc123',
        stored: null,
      }),
    ).toEqual({ kind: 'stop' });

    expect(
      decideReconnect({
        attempt: 0,
        manualLeave: false,
        roomCode: 'abc123',
        stored: { roomCode: 'OTHER1' },
      }),
    ).toEqual({ kind: 'stop' });

    expect(
      decideReconnect({
        attempt: 0,
        manualLeave: false,
        roomCode: 'abc123',
        stored,
      }),
    ).toEqual({
      kind: 'retry',
      delayMs: RECONNECT_BASE_DELAY_MS,
      nextAttempt: 1,
    });

    expect(
      decideReconnect({
        attempt: 3,
        manualLeave: false,
        roomCode: 'ABC123',
        stored: { roomCode: 'abc123' },
      }),
    ).toEqual({
      kind: 'retry',
      delayMs: RECONNECT_BASE_DELAY_MS * 8,
      nextAttempt: 4,
    });

    expect(
      decideReconnect({
        attempt: RECONNECT_MAX_ATTEMPTS - 1,
        manualLeave: false,
        roomCode: 'ABC123',
        stored,
      }),
    ).toEqual({
      kind: 'retry',
      delayMs: RECONNECT_MAX_DELAY_MS,
      nextAttempt: RECONNECT_MAX_ATTEMPTS,
    });

    expect(
      decideReconnect({
        attempt: RECONNECT_MAX_ATTEMPTS,
        manualLeave: false,
        roomCode: 'ABC123',
        stored,
      }),
    ).toEqual({ kind: 'exhausted' });
  });

  it('resets reconnect attempts when a waiting room joins via welcome or room messages', () => {
    expect(
      shouldResetReconnectAttemptsOnMessage({
        t: 'welcome',
        room: { phase: 'waiting' },
      }),
    ).toBe(true);
    expect(
      shouldResetReconnectAttemptsOnMessage({
        t: 'room',
        room: { phase: 'waiting' },
      }),
    ).toBe(true);
    expect(
      shouldResetReconnectAttemptsOnMessage({
        t: 'room',
        room: { phase: 'playing' },
      }),
    ).toBe(false);
    expect(
      shouldResetReconnectAttemptsOnMessage({
        t: 'room',
        room: { phase: 'round_over' },
      }),
    ).toBe(false);
    expect(
      shouldResetReconnectAttemptsOnMessage({
        t: 'welcome',
        room: { phase: 'playing' },
      }),
    ).toBe(false);
    expect(shouldResetReconnectAttemptsOnMessage({ t: 'state' })).toBe(true);
    expect(shouldResetReconnectAttemptsOnMessage({ t: 'pong' })).toBe(false);
    expect(shouldResetReconnectAttemptsOnMessage({ t: 'error' })).toBe(false);
  });

  it('keeps the stored player token for manual recovery after retries are exhausted', () => {
    const stored = parseStoredSession(
      JSON.stringify({
        roomCode: 'abc123',
        token: 'player-token-42',
        name: '玩家',
        characterId: 'lin-qinghe',
      }),
    );
    expect(stored).not.toBeNull();

    expect(
      decideReconnect({
        attempt: RECONNECT_MAX_ATTEMPTS,
        manualLeave: false,
        roomCode: 'ABC123',
        stored,
      }),
    ).toEqual({ kind: 'exhausted' });

    const retained = resolveManualReconnectSession(stored, 'abc123');
    expect(retained).toEqual({
      roomCode: 'ABC123',
      token: 'player-token-42',
      name: '玩家',
      characterId: 'lin-qinghe',
    });
    expect(retained?.token).toBe('player-token-42');

    expect(resolveManualReconnectSession(null, 'ABC123')).toBeNull();
    expect(resolveManualReconnectSession(stored, 'OTHER1')).toBeNull();
    expect(resolveManualReconnectSession(stored, '')).toBeNull();
  });

  it('classifies fatal join errors', () => {
    expect(isFatalJoinErrorCode('ROOM_IN_PROGRESS')).toBe(true);
    expect(isFatalJoinErrorCode('ROOM_FULL')).toBe(true);
    expect(isFatalJoinErrorCode('SESSION_REPLACED')).toBe(true);
    expect(isFatalJoinErrorCode('INVALID_ACTION')).toBe(false);
    expect(isFatalJoinErrorCode('')).toBe(false);
  });
});
