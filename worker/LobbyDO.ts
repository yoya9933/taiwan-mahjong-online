import { DurableObject } from 'cloudflare:workers';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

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
      const existing = (await this.ctx.storage.get<Record<string, number>>('rooms')) ?? {};
      const now = Date.now();
      // Prune rooms older than 6 hours
      for (const [code, createdAt] of Object.entries(existing)) {
        if (now - createdAt > 6 * 3600 * 1000) {
          delete existing[code];
        }
      }

      let code = generateRoomCode();
      for (let attempts = 0; attempts < 10 && existing[code]; attempts++) {
        code = generateRoomCode();
      }
      if (existing[code]) return Response.json({ error: 'Room code unavailable' }, { status: 503 });
      existing[code] = now;
      await this.ctx.storage.put('rooms', existing);

      return Response.json({ roomCode: code });
    }

    if (request.method === 'GET' && url.pathname.startsWith('/exists/')) {
      const code = url.pathname.slice('/exists/'.length).toUpperCase();
      const existing = (await this.ctx.storage.get<Record<string, number>>('rooms')) ?? {};
      return Response.json({ exists: Boolean(existing[code] && Date.now() - existing[code] <= 6 * 3600 * 1000) });
    }

    return Response.json({ ok: true, component: 'LobbyDO' });
  }
}
