import { DurableObject } from 'cloudflare:workers';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

// Numeric timestamps are legacy allocations whose DO name was the public code.
type Rooms = Record<string, number | { createdAt: number; objectName: string }>;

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
      // Prune rooms older than 6 hours
      for (const [code, allocation] of Object.entries(existing)) {
        const createdAt = typeof allocation === 'number' ? allocation : allocation.createdAt;
        if (now - createdAt > 6 * 3600 * 1000) {
          delete existing[code];
        }
      }

      let code = generateRoomCode();
      for (let attempts = 0; attempts < 10 && existing[code]; attempts++) {
        code = generateRoomCode();
      }
      if (existing[code]) return Response.json({ error: '房號分配失敗' }, { status: 503 });
      // A recycled invitation code must never re-open a previous table.
      const objectName = crypto.randomUUID();
      existing[code] = { createdAt: now, objectName };
      await this.ctx.storage.put('rooms', existing);

      return Response.json({ roomCode: code, objectName });
    }

    if (request.method === 'GET' && url.pathname.startsWith('/exists/')) {
      const code = url.pathname.slice('/exists/'.length).toUpperCase();
      const existing = (await this.ctx.storage.get<Rooms>('rooms')) ?? {};
      const allocation = existing[code];
      return Response.json({
        exists: Boolean(allocation),
        objectName: typeof allocation === 'number' ? code : allocation?.objectName,
      });
    }

    return Response.json({ ok: true, component: 'LobbyDO' });
  }
}
