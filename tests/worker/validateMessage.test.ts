import { describe, expect, it } from 'vitest';
import { parseClientMessage } from '../../worker/validateMessage';

describe('WebSocket protocol validation', () => {
  it.each([
    null, [], {}, { t: 'unknown' }, { t: 'join', name: 5, characterId: 'lin-qinghe' },
    { t: 'join', name: 'a', characterId: 'unknown' },
    { t: 'join', name: 'a'.repeat(65), characterId: 'lin-qinghe' },
    { t: 'join', name: '', characterId: 'lin-qinghe', token: '' },
    { t: 'sit', seat: -1 }, { t: 'sit', seat: 4 }, { t: 'sit', seat: '0' },
    { t: 'stamp', stampId: 'arbitrary message' },
    { t: 'stamp', stampId: '__proto__' },
    { t: 'stamp', stampId: 'nice', seat: 1 },
    { t: 'stamp', stampId: 'nice', text: 'injected text' },
    { t: 'ready', ready: 'true' }, { t: 'update_config', rulePreset: 'wrong', botDifficulty: 'easy' },
    { t: 'action', seq: -1, action: { type: 'pass', seat: 0 } },
    { t: 'action', seq: 1, action: { type: 'discard', seat: 0, tile: 144 } },
    { t: 'action', seq: 1, action: { type: 'kong_concealed', seat: 0, tiles: [1, 1, 2, 3] } },
    { t: 'action', seq: 1, action: { type: 'pung', seat: 0, tiles: [1] } },
    { t: 'action', seq: 1, action: { type: 'pass', seat: 0, hidden: 'extra' } },
  ])('rejects invalid input %j', (message) => {
    expect(parseClientMessage(JSON.stringify(message))).toBeNull();
  });

  it('rejects malformed and oversized text', () => {
    expect(parseClientMessage('{')).toBeNull();
    expect(parseClientMessage(' '.repeat(4097))).toBeNull();
    expect(parseClientMessage(' '.repeat(4095) + '中')).toBeNull();
  });

  it('accepts well-shaped messages while leaving game legality to the engine', () => {
    const messages = [
      { t: 'join', name: '雀士', characterId: 'lin-qinghe' },
      { t: 'join', name: '', characterId: 'lin-qinghe' },
      { t: 'sit', seat: 3 }, { t: 'ready', ready: true },
      { t: 'action', seq: 1, action: { type: 'kong_concealed', seat: 0, tiles: [0, 1, 2, 3] } },
      { t: 'ping' },
      { t: 'stamp', stampId: 'nice' },
    ];
    for (const message of messages) expect(parseClientMessage(JSON.stringify(message))).toEqual(message);
  });
});
