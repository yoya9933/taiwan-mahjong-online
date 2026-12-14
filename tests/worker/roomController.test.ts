import { describe, expect, it } from 'vitest';
import type { S2CMessage } from '../../src/shared/protocol';
import { RoomController, type RoomHostAdapter } from '../../worker/roomController';

interface TestHarness {
  controller: RoomController;
  messages: Map<string, S2CMessage[]>;
  getNow: () => number;
  advanceToAlarm: () => boolean;
  getLastState: (clientId: string) => Extract<S2CMessage, { t: 'state' }> | undefined;
  getLastWelcome: (clientId: string) => Extract<S2CMessage, { t: 'welcome' }> | undefined;
  getErrors: (clientId: string) => Extract<S2CMessage, { t: 'error' }>[];
}

function createHarness(roomCode = 'AB12CD'): TestHarness {
  let nowMs = 1_700_000_000_000;
  let nextAlarmMs: number | null = null;
  let tokenSeq = 1;
  const messages = new Map<string, S2CMessage[]>();

  const adapter: RoomHostAdapter = {
    send(clientId, msg) {
      let arr = messages.get(clientId);
      if (!arr) {
        arr = [];
        messages.set(clientId, arr);
      }
      arr.push(msg);
    },
    scheduleAlarm(atTimestampMs) {
      nextAlarmMs = atTimestampMs;
    },
    now() {
      return nowMs;
    },
    randomToken() {
      return `tok-${tokenSeq++}`;
    },
  };

  const controller = new RoomController(roomCode, adapter);

  return {
    controller,
    messages,
    getNow: () => nowMs,
    advanceToAlarm() {
      if (nextAlarmMs === null) return false;
      nowMs = Math.max(nowMs, nextAlarmMs);
      nextAlarmMs = null;
      controller.handleAlarm();
      return true;
    },
    getLastState(clientId) {
      const arr = messages.get(clientId) ?? [];
      for (let i = arr.length - 1; i >= 0; i--) {
        const m = arr[i];
        if (m.t === 'state') return m;
      }
      return undefined;
    },
    getLastWelcome(clientId) {
      const arr = messages.get(clientId) ?? [];
      for (let i = arr.length - 1; i >= 0; i--) {
        const m = arr[i];
        if (m.t === 'welcome') return m;
      }
      return undefined;
    },
    getErrors(clientId) {
      return (messages.get(clientId) ?? []).filter(
        (m): m is Extract<S2CMessage, { t: 'error' }> => m.t === 'error',
      );
    },
  };
}

describe('RoomController (M4 Online Multiplayer)', () => {
  it('supports joining, seat switching, ready check, and host-only start with AI fill-in', () => {
    const h = createHarness('ROOM01');

    h.controller.handleMessage('c1', {
      t: 'join',
      name: '小禾',
      characterId: 'lin-qinghe',
    });
    h.controller.handleMessage('c2', {
      t: 'join',
      name: '小軒',
      characterId: 'chen-yuxuan',
    });

    expect(h.getLastWelcome('c1')?.seat).toBe(0);
    expect(h.getLastWelcome('c2')?.seat).toBe(1);

    // c2 switches to seat 2
    h.controller.handleMessage('c2', { t: 'sit', seat: 2 });
    expect(h.controller.getSnapshot().seats[2].name).toBe('小軒');
    expect(h.controller.getSnapshot().seats[1].kind).toBe('empty');

    // Non-host cannot start match
    h.controller.handleMessage('c2', { t: 'start_match' });
    expect(h.getErrors('c2').some((e) => e.code === 'NOT_HOST')).toBe(true);

    // Host cannot start until c2 is ready
    h.controller.handleMessage('c1', { t: 'start_match' });
    expect(h.getErrors('c1').some((e) => e.code === 'PLAYERS_NOT_READY')).toBe(true);

    // c2 readies up, host starts match -> empty seats 1 and 3 filled with AI bots
    h.controller.handleMessage('c2', { t: 'ready', ready: true });
    h.controller.handleMessage('c1', { t: 'start_match' });

    const snap = h.controller.getSnapshot();
    expect(snap.phase).toBe('playing');
    expect(snap.roundNumber).toBe(1);
    expect(snap.seats[0].kind).toBe('human');
    expect(snap.seats[1].kind).toBe('bot');
    expect(snap.seats[2].kind).toBe('human');
    expect(snap.seats[3].kind).toBe('bot');
  });

  it('enforces anti-cheat seat isolation across connected clients', () => {
    const h = createHarness('SAFE99');

    h.controller.handleMessage('c1', { t: 'join', name: 'A', characterId: 'lin-qinghe' });
    h.controller.handleMessage('c2', { t: 'join', name: 'B', characterId: 'chen-yuxuan' });
    h.controller.handleMessage('c2', { t: 'ready', ready: true });
    h.controller.handleMessage('c1', { t: 'start_match' });

    const s1 = h.getLastState('c1');
    const s2 = h.getLastState('c2');
    expect(s1).toBeDefined();
    expect(s2).toBeDefined();

    expect(s1!.view.viewerSeat).toBe(0);
    expect(s2!.view.viewerSeat).toBe(1);

    // Seat 0 sees its own hand, never Seat 1's concealed hand
    expect(s1!.view.hand.length).toBeGreaterThanOrEqual(16);
    expect(s1!.view.players[1].hand).toBeUndefined();
    expect(s1!.view.players[2].hand).toBeUndefined();

    // Seat 1 sees its own hand, never Seat 0's concealed hand
    expect(s2!.view.hand.length).toBeGreaterThanOrEqual(16);
    expect(s2!.view.players[0].hand).toBeUndefined();
    expect(s2!.view.lastDrawnTile).toBeNull();
  });

  it('rejects stale seq numbers and wrong-seat actions', () => {
    const h = createHarness('SEQ123');

    h.controller.handleMessage('c1', { t: 'join', name: 'Host', characterId: 'lin-qinghe' });
    h.controller.handleMessage('c1', { t: 'start_match' });

    const s1 = h.getLastState('c1')!;
    const tileToDiscard = s1.view.hand[0];

    // Wrong seq
    h.controller.handleMessage('c1', {
      t: 'action',
      seq: s1.seq + 99,
      action: { type: 'discard', seat: 0, tile: tileToDiscard },
    });
    expect(h.getErrors('c1').some((e) => e.code === 'STALE_SEQ')).toBe(true);

    // Wrong seat
    h.controller.handleMessage('c1', {
      t: 'action',
      seq: s1.seq,
      action: { type: 'discard', seat: 1, tile: tileToDiscard },
    });
    expect(h.getErrors('c1').some((e) => e.code === 'WRONG_SEAT')).toBe(true);
  });

  it('reclaims seat on disconnect + token reconnect and delivers state snapshot', () => {
    const h = createHarness('RECON1');

    h.controller.handleMessage('c1', { t: 'join', name: 'Host', characterId: 'lin-qinghe' });
    const token1 = h.getLastWelcome('c1')!.token;
    h.controller.handleMessage('c1', { t: 'start_match' });

    h.controller.handleDisconnect('c1');
    expect(h.controller.getSnapshot().seats[0].connected).toBe(false);

    // Reconnect from a new socket id using the original token
    h.controller.handleMessage('c1-new', {
      t: 'join',
      name: 'Host',
      characterId: 'lin-qinghe',
      token: token1,
    });

    expect(h.controller.getSnapshot().seats[0].connected).toBe(true);
    expect(h.getLastWelcome('c1-new')?.seat).toBe(0);
    expect(h.getLastState('c1-new')?.view.viewerSeat).toBe(0);
  });

  it('auto-plays timeouts and completes a full round to zero-sum settlement + next_round', () => {
    const h = createHarness('FULL01');

    h.controller.handleMessage('c1', { t: 'join', name: 'SoloHuman', characterId: 'lin-qinghe' });
    h.controller.handleMessage('c1', { t: 'start_match' });

    // Drive the entire round using alarm timeouts (human auto-discard/auto-pass + 3 AI bots)
    let steps = 0;
    while (h.controller.getSnapshot().phase === 'playing' && steps < 2500) {
      const fired = h.advanceToAlarm();
      if (!fired) break;
      steps++;
    }

    expect(h.controller.getSnapshot().phase).toBe('round_over');

    const finalState = h.getLastState('c1')!;
    expect(finalState.settlement).not.toBeNull();
    const netSum = finalState.settlement!.netDeltas.reduce((acc, v) => acc + v, 0);
    expect(netSum).toBe(0);

    const totalScore = h.controller
      .getSnapshot()
      .seats.reduce((acc, seat) => acc + seat.score, 0);
    expect(totalScore).toBe(80000);

    // Host advances to round 2
    h.controller.handleMessage('c1', { t: 'next_round' });
    expect(h.controller.getSnapshot().phase).toBe('playing');
    expect(h.controller.getSnapshot().roundNumber).toBe(2);
  });

  it('preserves host clientId mapping across Durable Object hibernation wake-up', () => {
    const h1 = createHarness('HIB001');
    h1.controller.handleMessage('ws-host-1', {
      t: 'join',
      name: '房主',
      characterId: 'lin-qinghe',
    });

    // Simulate DO hibernation: persist state and re-instantiate controller with live socket tag
    const persisted = structuredClone(h1.controller.exportState());
    const messages = new Map<string, S2CMessage[]>();
    const restored = new RoomController(
      'HIB001',
      {
        send(clientId, msg) {
          const list = messages.get(clientId) ?? [];
          list.push(msg);
          messages.set(clientId, list);
        },
        scheduleAlarm() {},
        now: () => 1_700_000_010_000,
        randomToken: () => 'tok-new',
      },
      persisted,
      new Set(['ws-host-1']),
    );

    restored.handleMessage('ws-host-1', { t: 'start_match' });
    expect(restored.getSnapshot().phase).toBe('playing');
    expect(restored.getSnapshot().roundNumber).toBe(1);
  });
});
