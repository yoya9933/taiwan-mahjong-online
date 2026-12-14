import { describe, expect, it } from 'vitest';
import { createRound, getLegalActions, type GameEvent } from '../../src/engine';
import type { S2CMessage } from '../../src/shared/protocol';
import { RoomController, type RoomHostAdapter } from '../../worker/roomController';

interface TestHarness {
  controller: RoomController;
  messages: Map<string, S2CMessage[]>;
  getNow: () => number;
  advanceTime: (ms: number) => void;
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
      arr.push(JSON.parse(JSON.stringify(msg)) as S2CMessage);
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
    randomSeed() {
      return `private-test-seed-${tokenSeq++}`;
    },
  };

  const controller = new RoomController(roomCode, adapter);

  return {
    controller,
    messages,
    getNow: () => nowMs,
    advanceTime: (ms) => { nowMs += ms; },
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

  it('keeps another player’s countdown unchanged on an unrelated reconnect', () => {
    const h = createHarness();
    const join = { t: 'join', name: 'Player', characterId: 'lin-qinghe' } as const;
    h.controller.handleMessage('a', join);
    h.controller.handleMessage('b', join);
    h.controller.handleMessage('b', { t: 'ready', ready: true });
    h.controller.handleMessage('a', { t: 'start_match' });
    const deadline = h.controller.getSnapshot().turnDeadline;
    expect(deadline).not.toBeNull();
    const token = h.getLastWelcome('b')!.token;
    h.controller.handleDisconnect('b');
    h.controller.handleMessage('b-new', { ...join, token });
    expect(h.controller.getSnapshot().turnDeadline).toBe(deadline);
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
});

describe('room security regression tests', () => {
  const join = { t: 'join', name: 'Player', characterId: 'lin-qinghe' } as const;

  it('does not allocate two seats to one socket and hands over the waiting-room host', () => {
    const h = createHarness();
    h.controller.handleMessage('a', join);
    h.controller.handleMessage('a', join);
    h.controller.handleMessage('b', join);
    expect(h.controller.getSnapshot().seats.filter(s => s.kind === 'human')).toHaveLength(2);
    expect(h.getErrors('a').at(-1)?.code).toBe('ALREADY_JOINED');
    h.controller.handleDisconnect('a');
    expect(h.controller.getSnapshot().seats[0].kind).toBe('empty');
    expect(h.controller.getSnapshot().hostSeat).toBe(1);
    expect(h.controller.getSnapshot().seats[1].ready).toBe(true);
    h.controller.handleMessage('b', { t: 'start_match' });
    expect(h.controller.getSnapshot().phase).toBe('playing');
  });

  it('does not allow a joined connection to take over a second seat by token', () => {
    const h = createHarness();
    h.controller.handleMessage('a', join);
    h.controller.handleMessage('b', join);
    h.controller.handleMessage('a', { ...join, token: h.getLastWelcome('b')!.token });
    expect(h.getErrors('a').at(-1)?.code).toBe('ALREADY_JOINED');
    expect(h.controller.getSnapshot().seats[1].connected).toBe(true);
  });

  it('keeps live socket ownership when restoring persisted room state', () => {
    const h = createHarness();
    h.controller.handleMessage('a', join);
    h.controller.handleMessage('b', join);
    const restored = new RoomController('AB12CD', {
      send() {}, scheduleAlarm() {}, now: h.getNow,
      randomToken: () => 'new-token', randomSeed: () => 'new-seed',
    }, structuredClone(h.controller.exportState()), new Set(['a', 'b']));
    restored.handleMessage('b', { t: 'ready', ready: true });
    expect(restored.getSnapshot().seats[1].ready).toBe(true);
    restored.handleMessage('a', { t: 'start_match' });
    expect(restored.getSnapshot().phase).toBe('playing');
  });

  it('publishes no private seed during play and redacts concealed-kong events in serialized packets', () => {
    const h = createHarness();
    h.controller.handleMessage('a', join);
    h.controller.handleMessage('b', join);
    h.controller.handleMessage('b', { t: 'ready', ready: true });
    h.controller.handleMessage('a', { t: 'start_match' });
    const data = h.controller.exportState();
    expect(data.roundState!.rngSeed).toMatch(/^private-test-seed-/);
    expect(JSON.stringify(h.getLastState('b'))).not.toContain(data.roundState!.rngSeed);
    expect(h.getLastState('b')!.replay).toBeNull();

    // Find a real, legal concealed kong on a deterministically generated opening hand.
    let fixture = createRound({ seed: 'kong-0', dealer: 0 }).state;
    for (let i = 1; i < 5000 && !getLegalActions(fixture, 0).some(a => a.type === 'kong_concealed'); i++) {
      fixture = createRound({ seed: 'kong-' + i, dealer: 0 }).state;
    }
    const action = getLegalActions(fixture, 0).find(a => a.type === 'kong_concealed');
    if (!action || action.type !== 'kong_concealed') throw new Error('No kong fixture found');
    data.roundState = fixture;
    h.controller.handleMessage('a', { t: 'action', seq: data.seq, action });
    const kongEvent = (client: string) => h.getLastState(client)!.events.find(
      (event): event is Extract<GameEvent, { type: 'meld_declared' }> =>
        event.type === 'meld_declared' && event.kind === 'kong_concealed',
    );
    expect(kongEvent('a')?.tiles).toEqual(action.tiles);
    expect(kongEvent('b')?.tiles).toEqual([]);
    expect(h.getLastState('b')!.view.players[0].melds[0].tiles).toEqual([null, null, null, null]);
  });
});

it('restores a human deadline when a disconnected player rejoins before auto-play', () => {
  const h = createHarness();
  const join = { t: 'join', name: 'Host', characterId: 'lin-qinghe' } as const;
  h.controller.handleMessage('a', join);
  const token = h.getLastWelcome('a')!.token;
  h.controller.handleMessage('a', { t: 'start_match' });
  h.controller.handleDisconnect('a');
  expect(h.controller.exportState().botDueAt).not.toBeNull();
  h.controller.handleMessage('a-new', { ...join, token });
  expect(h.controller.exportState().botDueAt).toBeNull();
  expect(h.controller.getSnapshot().turnDeadline).toBeGreaterThan(h.getNow());
  expect(h.advanceToAlarm()).toBe(true);
  expect(h.controller.exportState().seq).toBeGreaterThan(1);
});


describe('table stamp authorization and throttling', () => {
  const join = { t: 'join', name: 'Player', characterId: 'lin-qinghe' } as const;
  const stamp = { t: 'stamp', stampId: 'nice' } as const;
  const sent = (h: TestHarness, id: string) => (h.messages.get(id) ?? []).filter(m => m.t === 'stamp');

  function playingRoom() {
    const h = createHarness();
    h.controller.handleMessage('a', join);
    h.controller.handleMessage('b', join);
    h.controller.handleMessage('b', { t: 'ready', ready: true });
    h.controller.handleMessage('a', { t: 'start_match' });
    return h;
  }

  it('ignores unjoined senders and waiting-room stamps', () => {
    const h = createHarness();
    h.controller.handleMessage('a', join);
    h.controller.handleMessage('a', stamp);
    h.controller.handleMessage('unjoined', stamp);
    expect(sent(h, 'a')).toEqual([]);
    expect(h.controller.exportState().lastStampAt).toBeUndefined();
  });

  it('broadcasts only public fixed-phrase packets without altering play or timers', () => {
    const h = playingRoom();
    const before = structuredClone(h.controller.exportState());
    h.controller.handleMessage('unjoined', stamp);
    h.controller.handleMessage('b', stamp);
    const expected = [{ t: 'stamp', seat: 1, stampId: 'nice' }];
    expect(sent(h, 'a')).toEqual(expected);
    expect(sent(h, 'b')).toEqual(expected);
    expect(sent(h, 'unjoined')).toEqual([]);
    const { lastStampAt, ...after } = h.controller.exportState();
    expect(after).toEqual(before);
    expect(lastStampAt?.[1]).toBe(h.getNow());
  });

  it('limits each seat independently and preserves the cooldown across reconnect', () => {
    const h = playingRoom();
    const token = h.getLastWelcome('b')!.token;
    h.controller.handleMessage('b', stamp);
    h.controller.handleMessage('b', stamp);
    h.controller.handleMessage('a', stamp);
    expect(sent(h, 'a')).toHaveLength(2);
    h.controller.handleDisconnect('b');
    h.controller.handleMessage('b-new', { ...join, token });
    h.controller.handleMessage('b-new', stamp);
    expect(sent(h, 'a')).toHaveLength(2);
    h.advanceTime(2499);
    h.controller.handleMessage('b-new', stamp);
    expect(sent(h, 'a')).toHaveLength(2);
    h.advanceTime(1);
    h.controller.handleMessage('b-new', stamp);
    expect(sent(h, 'a')).toHaveLength(3);
  });

  it('restores the seat cooldown after Durable Object hibernation', () => {
    const h = playingRoom();
    h.controller.handleMessage('a', stamp);
    const received: S2CMessage[] = [];
    const restored = new RoomController('AB12CD', {
      send: (_id, msg) => received.push(msg),
      scheduleAlarm() {}, now: h.getNow,
      randomToken: () => 'unused-token', randomSeed: () => 'unused-seed',
    }, structuredClone(h.controller.exportState()), new Set(['a', 'b']));
    restored.handleMessage('a', stamp);
    expect(received).toHaveLength(0);
    h.advanceTime(2500);
    restored.handleMessage('a', stamp);
    expect(received.filter(m => m.t === 'stamp')).toHaveLength(2);
  });
});


describe('read-only spectator seats', () => {
  const join = { t: 'join', name: 'Player', characterId: 'lin-qinghe' } as const;

  it('admits a fifth visitor without a seat token and publishes no private hand or legal action', () => {
    const h = createHarness();
    for (const client of ['a','b','c','d']) h.controller.handleMessage(client, join);
    h.controller.handleMessage('watcher', join);
    expect(h.getLastWelcome('watcher')?.seat).toBeNull();
    expect(h.getLastWelcome('watcher')?.token).toBe('');
    expect(h.controller.getSnapshot().spectatorCount).toBe(1);
    for (const client of ['b','c','d']) h.controller.handleMessage(client, { t: 'ready', ready: true });
    h.controller.handleMessage('a', { t: 'start_match' });
    const packet = h.getLastState('watcher')!;
    expect(packet.view.spectator).toBe(true);
    expect(packet.view.hand).toEqual([]);
    expect(packet.view.lastDrawnTile).toBeNull();
    expect(packet.view.legalActions).toEqual([]);
    expect(packet.view.players.every(player => player.hand === undefined)).toBe(true);
    expect(packet.replay).toBeNull();
    const before = structuredClone(h.controller.exportState());
    h.controller.handleMessage('watcher', { t: 'action', seq: packet.seq, action: { type: 'discard', seat: 0, tile: 0 } });
    h.controller.handleMessage('watcher', { t: 'stamp', stampId: 'nice' });
    h.controller.handleMessage('watcher', { t: 'start_match' });
    expect(h.getErrors('watcher').every(error => error.code === 'SPECTATOR_READ_ONLY')).toBe(true);
    expect(h.controller.exportState()).toEqual(before);
    h.controller.handleDisconnect('watcher');
    expect(h.controller.getSnapshot().spectatorCount).toBe(0);
  });

  it('redacts all concealed kongs for a live spectator and preserves existing player perspectives', () => {
    const h = createHarness();
    h.controller.handleMessage('a', join);
    h.controller.handleMessage('a', { t: 'start_match' });
    h.controller.handleMessage('watcher', join);
    const data = h.controller.exportState();
    let fixture = createRound({ seed: 'spectator-kong-0', dealer: 0 }).state;
    for (let i = 1; i < 5000 && !getLegalActions(fixture, 0).some(a => a.type === 'kong_concealed'); i++) {
      fixture = createRound({ seed: 'spectator-kong-' + i, dealer: 0 }).state;
    }
    const action = getLegalActions(fixture, 0).find(a => a.type === 'kong_concealed');
    if (!action || action.type !== 'kong_concealed') throw new Error('No kong fixture');
    data.roundState = fixture;
    h.controller.handleMessage('a', { t: 'action', seq: data.seq, action });
    const watcher = h.getLastState('watcher')!;
    expect(watcher.view.players[0].melds[0].tiles).toEqual([null,null,null,null]);
    expect(watcher.events.find(e => e.type === 'meld_declared')).toMatchObject({ tiles: [] });
    expect(h.getLastState('a')!.view.players[0].melds[0].tiles).toEqual(action.tiles);
    expect(watcher.view.pendingClaim?.eligibleSeats ?? []).toEqual([]);
    expect(JSON.stringify(watcher)).not.toContain(fixture.rngSeed);
  });
});
