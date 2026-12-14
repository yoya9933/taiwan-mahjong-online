// Real local Wrangler HTTP/WebSocket smoke test, deliberately without heartbeats.
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';

const origin = 'http://127.0.0.1:8787';
let healthy = false;
let replaySharing = false;
for (let i = 0; i < 60; i++) {
  try {
    const response = await fetch(origin + '/api/health', { signal: AbortSignal.timeout(1000) });
    if (response.ok) {
      const health = await response.json();
      if (health.ok) { healthy = true; replaySharing = health.replaySharing; break; }
    }
  } catch {}
  await sleep(500);
}
assert(healthy, 'Worker did not start');
const created = await fetch(origin + '/api/rooms', { method: 'POST' });
assert.equal(created.status, 201);
let { roomCode } = await created.json();
const sockets = [];

async function openSocket() {
  const ws = new WebSocket(origin.replace('http:', 'ws:') + '/api/rooms/' + roomCode + '/ws');
  sockets.push(ws);
  const inbox = [];
  ws.addEventListener('message', (event) => inbox.push(JSON.parse(event.data)));
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
    setTimeout(() => reject(new Error('Socket open timed out')), 10_000).unref();
  });
  return { ws, inbox };
}

async function join(name) {
  const { ws, inbox } = await openSocket();
  const send = (message) => ws.send(JSON.stringify(message));
  async function waitFor(predicate, timeout = 8000) {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      const failure = inbox.find((message) => message.t === 'error');
      if (failure) throw new Error(JSON.stringify(failure));
      const match = inbox.findIndex(predicate);
      if (match !== -1) return inbox.splice(match, 1)[0];
      await sleep(20);
    }
    throw new Error('Expected WebSocket frame not received: ' + JSON.stringify(inbox.slice(-2)));
  }
  send({ t: 'join', name, characterId: 'lin-qinghe' });
  const welcome = await waitFor(message => message.t === 'welcome');
  return { send, waitFor, token: welcome.token, seat: welcome.seat, name: welcome.seat === null ? name : welcome.room.seats[welcome.seat].name };
}
try {
  const host = await join('Host');
  // Fill the remaining capacity with silent sockets; legitimate joins
  // must be admitted without evicting the already seated host.
  const silent = [];
  for (let i = 0; i < 15; i++) silent.push((await openSocket()).ws);
  const guest = await join('');
  assert.equal(guest.name, '雀士');
  assert.notEqual(guest.seat, host.seat);
  for (const socket of silent) socket.close();
  console.log('PASS: join succeeds at connection cap, empty nickname falls back');
  guest.send({ t: 'ready', ready: true });
  await host.waitFor(message => message.t === 'room' && message.room.seats[guest.seat].ready);
  await sleep(32_000);
  host.send({ t: 'start_match' });
  const a = await host.waitFor(message => message.t === 'state');
  const b = await guest.waitFor(message => message.t === 'state');
  assert.equal(a.room.phase, 'playing');
  assert.equal(a.view.viewerSeat, host.seat);
  assert.equal(b.view.viewerSeat, guest.seat);
  assert.equal(a.replay, null);
  assert.equal(b.replay, null);
  assert.equal(b.view.players[host.seat].hand, undefined);
  const discard = a.view.legalActions.find(action => action.type === 'discard');
  assert(discard, 'Host has a legal discard');
  console.log('PASS: start after 32 seconds idle, per-seat state isolation');
  const thinkingStarted = Date.now();
  guest.send({ t: 'stamp', stampId: 'nice' });
  const hostStamp = await host.waitFor(message => message.t === 'stamp');
  const guestStamp = await guest.waitFor(message => message.t === 'stamp');
  assert.deepEqual(hostStamp, { t: 'stamp', seat: guest.seat, stampId: 'nice' });
  assert.deepEqual(guestStamp, hostStamp);
  console.log('PASS: two-way public table stamp, no private fields');
  const watcher = await join('Watcher');
  assert.equal(watcher.seat, null);
  const spectatorState = await watcher.waitFor(message => message.t === 'state');
  assert.equal(spectatorState.view.spectator, true);
  assert.deepEqual(spectatorState.view.hand, []);
  assert.deepEqual(spectatorState.view.legalActions, []);
  assert(spectatorState.view.players.every(player => player.hand === undefined));
  assert.equal(spectatorState.replay, null);
  console.log('PASS: live spectator receives no private hands or legal actions');
  await sleep(Math.max(0, 12_000 - (Date.now() - thinkingStarted)));
  host.send({ t: 'action', seq: a.seq, action: discard });
  await host.waitFor(message => message.t === 'state' && message.events.some(
    event => event.type === 'tile_discarded' && event.seat === host.seat && event.tile === discard.tile,
  ));
  console.log('PASS: valid discard after 12 seconds thinking');

  if (replaySharing) {
    // Complete a real four-human round without waiting for AI alarms.
    for (const socket of sockets) socket.close();
    const fresh = await fetch(origin + '/api/rooms', { method: 'POST' });
    assert.equal(fresh.status, 201);
    roomCode = (await fresh.json()).roomCode;
    const players = [];
    for (let i = 0; i < 4; i++) players.push(await join('private-nickname-' + i));
    const leader = players[0];
    for (const player of players.slice(1)) player.send({ t: 'ready', ready: true });
    await leader.waitFor(m => m.t === 'room' && m.room.seats.every(s => s.ready));
    leader.send({ t: 'start_match' });
    const shareUrl = origin + '/api/rooms/' + roomCode + '/replay?round=1';
    const auth = { Authorization: 'Bearer ' + leader.token };
    let frames = await Promise.all(players.map(p => p.waitFor(m => m.t === 'state')));
    const premature = await fetch(shareUrl, { method: 'POST', headers: auth });
    assert.equal(premature.status, 409);
    let steps = 0;
    while (frames[0].view.phase !== 'round_over') {
      assert(++steps < 400, 'Round did not terminate');
      const idx = frames.findIndex(frame => frame.view.legalActions.length > 0);
      assert(idx >= 0, 'No legal player actions');
      const legal = frames[idx].view.legalActions;
      const chosen = legal.find(a => a.type === 'win_self' || a.type === 'win_discard')
        ?? legal.find(a => a.type === 'pass') ?? legal.find(a => a.type === 'discard') ?? legal[0];
      const seq = frames[idx].seq;
      players[idx].send({ t: 'action', seq, action: chosen });
      frames = await Promise.all(players.map(p => p.waitFor(m => m.t === 'state' && m.seq > seq)));
    }
    assert.equal((await fetch(shareUrl, { method: 'POST' })).status, 403);
    const response = await fetch(shareUrl, { method: 'POST', headers: auth });
    assert.equal(response.status, 200);
    const { id } = await response.json();
    assert.match(id, /^[a-f0-9]{32}$/);
    const second = await fetch(shareUrl, { method: 'POST', headers: auth });
    assert.equal((await second.json()).id, id);
    const publicResponse = await fetch(origin + '/api/replays/' + id);
    assert.equal(publicResponse.status, 200);
    const record = await publicResponse.json();
    assert.equal(record.seed, frames[0].replay.seed);
    assert.deepEqual(record.actions, frames[0].replay.actions);
    assert.deepEqual(record.settlement, frames[0].settlement);
    assert.equal(record.roomCode, undefined);
    assert(!JSON.stringify(record).includes('private-nickname-'));
    assert(!JSON.stringify(record).includes(leader.token));
    console.log('PASS: real completed round shared through local D1; private names and tokens omitted');
  } else {
    console.log('SKIP: local D1 not bound');
  }
} finally {
  for (const socket of sockets) socket.close();
}
