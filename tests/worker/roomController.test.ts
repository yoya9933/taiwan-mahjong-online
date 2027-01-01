import { describe, expect, it, vi } from 'vitest';
import * as ai from '../../src/ai';
import { applyAction, createRound, settleRound, type Seat } from '../../src/engine';
import type { S2CMessage } from '../../src/shared/protocol';
import { RoomController, type RoomHostAdapter } from '../../worker/roomController';

interface TestHarness {
  controller: RoomController;
  messages: Map<string, S2CMessage[]>;
  getNow: () => number;
  advance: (ms: number) => void;
  alarms: number[];
  adapter: RoomHostAdapter;
  advanceToAlarm: () => boolean;
  getLastState: (clientId: string) => Extract<S2CMessage, { t: 'state' }> | undefined;
  getLastWelcome: (clientId: string) => Extract<S2CMessage, { t: 'welcome' }> | undefined;
  getErrors: (clientId: string) => Extract<S2CMessage, { t: 'error' }>[];
}

function createHarness(roomCode = 'AB12CD'): TestHarness {
  let nowMs = 1_700_000_000_000;
  let nextAlarmMs: number | null = null;
  const alarms: number[] = [];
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
      alarms.push(atTimestampMs);
      nextAlarmMs = atTimestampMs;
    },
    cancelAlarm() {
      nextAlarmMs = null;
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
    advance(ms) { nowMs += ms; },
    alarms,
    adapter,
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

function join(controller: RoomController, id: string, token?: string) {
  controller.handleMessage(id, { t: 'join', name: id, characterId: '', token });
}

function startHumans() {
  const h = createHarness();
  for (const id of ['a', 'b', 'c', 'd']) {
    join(h.controller, id);
    h.controller.handleMessage(id, { t: 'ready', ready: true });
  }
  h.controller.handleMessage('a', { t: 'start_match' });
  return h;
}

function openClaims(multi = true) {
  const h = startHumans();
  const data = h.controller.exportState();
  const state = data.roundState!;
  state.config.allowMultiWin = multi;
  // Both b and d wait on 2m to complete 123. c can pung.
  state.players[0].hand = [4];
  state.lastDrawnTile = 4;
  for (const seat of [1, 3] as Seat[]) {
    state.players[seat].hand = [0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]
      .map((k) => 4 * k + seat).concat([108 + seat - 1, 108 + seat]);
  }
  state.players[2].hand = [5, 6, 0, 8, 16, 24, 32, 40, 48, 56, 64, 72, 80, 88, 96, 104];
  const used = new Set(state.players.flatMap((p) => p.hand));
  const spare = state.wall.filter((id) => id < 136 && !used.has(id));
  state.players[0].hand.push(...spare.splice(0, 16));
  state.wall = spare;
  state.wallHead = 0;
  state.wallTail = spare.length - 1;
  for (const p of state.players) p.flowers = [];
  h.controller.handleMessage('a', { t: 'action', seq: data.seq, action: { type: 'discard', seat: 0, tile: 4 } });
  return h;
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
  it('uses the original deadline across disconnect, takeover, stale alarms and wake-up', () => {
    const h = startHumans();
    const token = h.getLastWelcome('a')!.token;
    const { turnDeadline, seq, roundState } = h.controller.exportState();
    h.advance(10000);
    h.controller.handleDisconnect('a');
    const botAt = h.alarms.at(-1)!;
    expect(botAt).toBe(h.getNow() + 600);
    h.controller.handleDisconnect('d');
    expect(h.alarms).toHaveLength(2);
    join(h.controller, 'a2', token);
    expect(h.alarms.at(-1)).toBe(turnDeadline);
    h.advance(600);
    h.controller.handleAlarm();
    expect(h.controller.exportState().seq).toBe(seq);
    const restored = new RoomController('AB12CD', h.adapter,
      structuredClone(h.controller.exportState()), new Set(['a2', 'b', 'c']));
    expect(h.alarms.at(-1)).toBe(turnDeadline);
    h.advance(turnDeadline! - h.getNow());
    const other = roundState!.players[0].hand.find((id) => id !== roundState!.lastDrawnTile)!;
    restored.handleMessage('a2', { t: 'action', seq, action: { type: 'discard', seat: 0, tile: other } });
    restored.handleAlarm();
    expect(restored.exportState().seq).toBe(seq + 1);
    expect(restored.exportState().roundState!.actionLog[0]).toMatchObject({ tile: roundState!.lastDrawnTile });
  });

  it.each([true, false])('orders simultaneous wins by seat, not arrival (multi=%s)', (multi) => {
    const h = openClaims(multi);
    const { seq, turnDeadline } = h.controller.exportState();
    expect(h.getLastState('a')!.view.pendingClaim!.eligibleSeats).toEqual([]);
    expect(h.getLastState('b')!.view.pendingClaim!.eligibleSeats).toEqual([1]);
    h.advance(3000);
    h.controller.handleMessage('d', { t: 'action', seq, action: { type: 'win_discard', seat: 3 } });
    h.controller.handleMessage('d', { t: 'action', seq, action: { type: 'pass', seat: 3 } });
    h.controller.handleMessage('b', { t: 'action', seq: seq - 1, action: { type: 'pass', seat: 1 } });
    expect(h.getErrors('d')[0].code).toBe('STALE_SEQ');
    expect(h.getErrors('b')[0].code).toBe('STALE_SEQ');
    expect(h.getLastState('b')!.view.pendingClaim!.respondedSeats).toEqual([]);
    h.controller.handleMessage('c', { t: 'action', seq, action: { type: 'pung', seat: 2, tiles: [5, 6] } });
    expect(h.controller.getSnapshot().turnDeadline).toBe(turnDeadline);
    expect(h.alarms).toHaveLength(2);
    h.controller.handleMessage('b', { t: 'action', seq, action: { type: 'win_discard', seat: 1 } });
    expect(h.getLastState('b')!.view.result?.winners).toEqual(multi ? [1, 3] : [1]);
    expect(h.getLastState('b')!.settlement!.netDeltas.reduce((a, b) => a + b)).toBe(0);
    expect(h.advanceToAlarm()).toBe(false);
  });

  it('resolves a timed-out claim once, clearing the discard and hiding passes', () => {
    const h = openClaims();
    const { seq } = h.controller.exportState();
    h.controller.handleMessage('c', { t: 'action', seq, action: { type: 'pung', seat: 2, tiles: [6, 5] } });
    h.advanceToAlarm();
    const result = h.getLastState('c')!;
    expect(result.view.turn).toBe(2);
    expect(result.room.lastDiscard).toBeNull();
    expect(result.events.map((e) => e.type)).toEqual(['meld_declared']);
    expect(result.view.players[1].furitenUntilDraw).toBe(false);
    expect(h.getLastState('b')!.view.players[1].furitenUntilDraw).toBe(true);
    expect(result.view.lastDrawnTile).toBeNull();
    expect(result.seq).toBe(seq + 2);
    expect(h.advanceToAlarm()).toBe(true);
    expect(h.controller.exportState().seq).toBe(seq + 3);
  });

  it('keeps concealed kong events, seed and replay private and rejects duplicate seat ownership', () => {
    const h = startHumans();
    const data = h.controller.exportState();
    const state = data.roundState!;
    state.players[0].hand = [0, 1, 2, 3, ...state.players[0].hand.filter((id) => id >= 4).slice(0,13)];
    join(h.controller, 'b', h.getLastWelcome('a')!.token);
    join(h.controller, 'observer');
    expect(h.getErrors('observer')[0].code).toBe('ROOM_IN_PROGRESS');
    expect(h.getLastWelcome('b')!.seat).toBe(1);
    h.controller.handleMessage('a', { t: 'action', seq: data.seq,
      action: { type: 'kong_concealed', seat: 0, tiles: [0, 1, 2, 3] } });
    const other = h.getLastState('b')!;
    expect(other.events[0]).toMatchObject({ kind: 'kong_concealed', tiles: [] });
    expect(other.view.players[0].melds[0].tiles).toEqual([null, null, null, null]);
    expect(h.getLastState('a')!.events[0]).toMatchObject({ tiles: [0, 1, 2, 3] });
    expect(other.replay).toBeNull();
    expect(JSON.stringify(other)).not.toContain(state.rngSeed);
    expect(h.getLastState('observer')).toBeUndefined();
    join(h.controller, 'new-a', h.getLastWelcome('a')!.token);
    expect(h.getErrors('a').at(-1)?.code).toBe('SESSION_REPLACED');
    h.controller.handleDisconnect('a');
    expect(h.controller.getSnapshot().seats[0].connected).toBe(true);
    expect(h.getLastState('new-a')!.view.players[0].melds[0].tiles).toEqual([0, 1, 2, 3]);
  });

  it('replaces a disconnected waiting host and reclaims a full waiting room', () => {
    const h = createHarness();
    for (const id of ['a', 'b', 'c', 'd']) join(h.controller, id);
    h.controller.handleDisconnect('a');
    expect(h.controller.getSnapshot().hostSeat).toBe(1);
    join(h.controller, 'e');
    expect(h.getLastWelcome('e')!.seat).toBe(0);
    expect(h.getLastWelcome('e')!.token).not.toBe(h.getLastWelcome('a')!.token);
    join(h.controller, 'old-a', h.getLastWelcome('a')!.token);
    expect(h.getErrors('old-a')[0].code).toBe('ROOM_FULL');
  });

  it('does not persist arbitrary fields or malformed melds in the replay', () => {
    const h = openClaims();
    const data = h.controller.exportState();
    const seq = data.seq;
    for (const tiles of [null, [{ toString: null }, 5], [6], [5, 5]]) {
      h.controller.handleMessage('c', { t: 'action', seq, action: {
        type: 'pung', seat: 2, tiles: tiles as [number, number],
      } });
    }
    expect(data.seq).toBe(seq);
    const action = { type: 'pung', seat: 2, tiles: [6, 5], extra: 'ignored' } as const;
    h.controller.handleMessage('c', { t: 'action', seq, action: { ...action, tiles: [...action.tiles] } });
    expect(data.roundState!.actionLog.at(-1)).toEqual({ type: 'pung', seat: 2, tiles: [5, 6] });
  });

  it.each(['throw', 'illegal'])('falls back to legal auto-play after bot failure (%s)', (mode) => {
    const h = startHumans();
    const spy = vi.spyOn(ai, 'createHeuristicBot').mockReturnValue({
      difficulty: 'normal',
      chooseAction() {
        if (mode === 'throw') throw new Error('strategy failure');
        return { type: 'pass', seat: 3 };
      },
    });
    try {
      const drawn = h.getLastState('a')!.view.lastDrawnTile;
      h.controller.handleDisconnect('a');
      expect(h.advanceToAlarm()).toBe(true);
      expect(h.controller.exportState().roundState!.actionLog[0]).toEqual({ type: 'discard', seat: 0, tile: drawn });
      expect(h.advanceToAlarm()).toBe(true);
      expect(spy).toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });

  it('transfers the host, restores settlement and replay, and starts exactly one next round', () => {
    const h = startHumans();
    const token = h.getLastWelcome('a')!.token;
    h.controller.handleDisconnect('a');
    for (let i = 0; i < 400 && h.controller.getSnapshot().phase === 'playing'; i++) {
      expect(h.advanceToAlarm()).toBe(true);
    }
    const end = h.getLastState('b')!;
    expect(end.room.hostSeat).toBe(1);
    join(h.controller, 'new-a', token);
    const rejoined = h.getLastState('new-a')!;
    expect(rejoined.replay).toEqual(end.replay);
    expect(rejoined.settlement).toEqual(end.settlement);
    const replay = rejoined.replay!;
    let { state } = createRound({ ...replay, config: rejoined.view.config });
    for (const action of replay.actions) state = applyAction(state, action).state;
    expect(settleRound(state)).toEqual(end.settlement);
    h.controller.handleMessage('new-a', { t: 'next_round' });
    expect(h.getErrors('new-a')[0].code).toBe('NOT_HOST');
    h.controller.handleMessage('b', { t: 'next_round' });
    h.controller.handleMessage('b', { t: 'next_round' });
    const next = h.getLastState('b')!;
    expect(next.room.roundNumber).toBe(2);
    expect(next.replay).toBeNull();
    expect(next.settlement).toBeNull();
    expect(next.seq).toBe(end.seq + 1);
  });
});
