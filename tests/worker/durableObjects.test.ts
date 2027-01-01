import { describe, expect, it, vi } from 'vitest';
import { LobbyDO } from '../../worker/LobbyDO';
import { RoomDO } from '../../worker/RoomDO';
import type { PersistedRoomData } from '../../worker/roomController';
import type { S2CMessage } from '../../src/shared/protocol';

vi.mock('cloudflare:workers', () => ({
  DurableObject: class {
    constructor(readonly ctx: DurableObjectState) {}
  },
}));

function storageHarness(initialSockets: WebSocket[] | null = null) {
  const data = new Map<string, unknown>();
  const sent: S2CMessage[] = [];
  const ws = { send: (s: string) => { sent.push(JSON.parse(s)); } } as WebSocket;
  const sockets = initialSockets ?? [ws];
  const storage = {
    get: async (key: string) => structuredClone(data.get(key)),
    put: vi.fn(async (key: string, value: unknown) => { data.set(key, structuredClone(value)); }),
    delete: vi.fn(async (key: string) => { data.delete(key); }),
    setAlarm: vi.fn(async (_at: number) => {}),
    deleteAlarm: vi.fn(async () => {}),
  };
  const ctx = {
    storage,
    getWebSockets: () => sockets,
    getTags: () => ['client'],
  } as unknown as DurableObjectState;
  return { ctx, data, storage, ws, sent };
}

describe('Durable Object adapters', () => {
  it('resumes the same client, persists a single alarm per transition and never exposes private storage', async () => {
    const { ctx, data, storage, ws, sent } = storageHarness();
    const room = new RoomDO(ctx, {});
    await room.fetch(new Request('https://room/init?code=TABLE1', { method: 'POST' }));
    await room.webSocketMessage(ws, '{');
    expect(sent.at(-1)).toMatchObject({ t: 'error', code: 'BAD_MESSAGE' });
    await room.webSocketMessage(ws, JSON.stringify({ t: 'join', name: 'A', characterId: '' }));
    await room.webSocketMessage(ws, JSON.stringify({ t: 'start_match' }));
    const before = data.get('room_data') as PersistedRoomData;
    expect(storage.setAlarm).toHaveBeenCalledExactlyOnceWith(before.turnDeadline);
    const info = await room.fetch(new Request('https://room/info'));
    const publicRoom = await info.text();
    for (const secret of [before.roundState!.rngSeed, before.seats[0].token!, 'clientId', 'wall', 'hand']) {
      expect(publicRoom).not.toContain(secret);
    }

    storage.setAlarm.mockClear();
    const wake = new RoomDO(ctx, {});
    await wake.webSocketMessage(ws, JSON.stringify({
      t: 'action', seq: before.seq,
      action: { type: 'discard', seat: 0, tile: before.roundState!.lastDrawnTile },
    }));
    const after = data.get('room_data') as PersistedRoomData;
    expect(after.seq).toBe(before.seq + 1);
    expect(storage.setAlarm).toHaveBeenCalledExactlyOnceWith(after.botDueAt);
    await wake.webSocketClose(ws);
    expect((data.get('room_data') as PersistedRoomData).seats[0].connected).toBe(false);
    expect(storage.setAlarm).toHaveBeenCalledTimes(1);
  });

  it('routes legacy rooms by code and gives a recycled code a fresh object', async () => {
    const { ctx, data } = storageHarness();
    const lobby = new LobbyDO(ctx, {});
    const allocate = async () => {
      const response = await lobby.fetch(new Request('https://lobby/allocate', { method: 'POST' }));
      return response.json() as Promise<{ roomCode: string; objectName: string }>;
    };
    const lookup = () => lobby.fetch(new Request('https://lobby/exists/AAAAAA')).then((res) => res.json());
    data.set('rooms', { AAAAAA: Date.now() });
    expect(await lookup()).toEqual({ exists: true, objectName: 'AAAAAA' });
    const random = vi.spyOn(crypto, 'getRandomValues').mockImplementation((bytes) => bytes);
    try {
      const full = await lobby.fetch(new Request('https://lobby/allocate', { method: 'POST' }));
      expect(full.status).toBe(503);
      data.set('rooms', { AAAAAA: 1 });
      const fresh = await allocate();
      expect(fresh.roomCode).toBe('AAAAAA');
      expect(fresh.objectName).not.toBe('AAAAAA');
      expect(await lookup()).toEqual({ exists: true, objectName: fresh.objectName });
    } finally {
      random.mockRestore();
    }
  });

  it('prunes expired room codes on lookup instead of reporting stale existence', async () => {
    const { ctx, data, storage } = storageHarness();
    const lobby = new LobbyDO(ctx, {});
    data.set('rooms', { AAAAAA: Date.now() - 6 * 60 * 60 * 1000 - 1 });
    const res = await lobby.fetch(new Request('https://lobby/exists/AAAAAA'));
    expect(await res.json()).toEqual({ exists: false });
    expect(data.get('rooms')).toEqual({});
    expect(storage.put).toHaveBeenCalled();
  });

  it('schedules and clears idle alarms when a room has no sockets', async () => {
    const { ctx, data, storage } = storageHarness([]);
    const room = new RoomDO(ctx, {});
    await room.fetch(new Request('https://room/init?code=IDLE1', { method: 'POST' }));
    const stored = data.get('room_data') as PersistedRoomData & { lastActivityAt: number };
    expect(storage.setAlarm).toHaveBeenCalledExactlyOnceWith(
      stored.lastActivityAt + 6 * 60 * 60 * 1000,
    );

    data.set('room_data', {
      ...stored,
      lastActivityAt: Date.now() - 6 * 60 * 60 * 1000 - 1,
    });
    storage.setAlarm.mockClear();
    const wake = new RoomDO(ctx, {});
    await wake.alarm();
    expect(data.has('room_data')).toBe(false);
    expect(storage.deleteAlarm).toHaveBeenCalledOnce();
  });
});
