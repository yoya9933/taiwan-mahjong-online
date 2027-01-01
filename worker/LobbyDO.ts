import { DurableObject } from 'cloudflare:workers';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_TTL_MS = 6 * 60 * 60 * 1000;

// Numeric timestamps are legacy allocations whose DO name was the public code.
type Rooms = Record<string, number | { createdAt: number; objectName: string }>;

function pruneExpiredRooms(rooms: Rooms, now: number): boolean {
  let pruned = false;
  for (const [code, allocation] of Object.entries(rooms)) {
    const createdAt = typeof allocation === 'number' ? allocation : allocation.createdAt;
    if (now - createdAt > ROOM_TTL_MS) {
      delete rooms[code];
      pruned = true;
    }
  }
  return pruned;
}

function generateRoomCode(): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += CODE_CHARS[bytes[i] % CODE_CHARS.length];
  }
  return code;
}

export class LobbyDO extends DurableObject {
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === 'POST' && url.pathname === '/allocate') {
      const existing = (await this.ctx.storage.get<Rooms>('rooms')) ?? {};
      const now = Date.now();
      pruneExpiredRooms(existing, now);

      let code = generateRoomCode();
      for (let attempts = 0; attempts < 10 && existing[code]; attempts++) {
        code = generateRoomCode();
      }
      if (existing[code]) return Response.json({ error: '?輯???憭望?' }, { status: 503 });
      // A recycled invitation code must never re-open a previous table.
      const objectName = crypto.randomUUID();
      existing[code] = { createdAt: now, objectName };
      await this.ctx.storage.put('rooms', existing);

      return Response.json({ roomCode: code, objectName });
    }

    if (request.method === 'GET' && url.pathname.startsWith('/exists/')) {
      const code = url.pathname.slice('/exists/'.length).toUpperCase();
      const existing = (await this.ctx.storage.get<Rooms>('rooms')) ?? {};
      if (pruneExpiredRooms(existing, Date.now())) {
        await this.ctx.storage.put('rooms', existing);
      }
      const allocation = existing[code];
      return Response.json({
        exists: Boolean(allocation),
        objectName: typeof allocation === 'number' ? code : allocation?.objectName,
      });
    }

    return Response.json({ ok: true, component: 'LobbyDO' });
  }
}
