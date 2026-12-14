import { LobbyDO } from './LobbyDO';
import { RoomDO } from './RoomDO';
import packageInfo from '../package.json';

export { LobbyDO, RoomDO };

export interface Env {
  ASSETS: Fetcher;
  ROOMS: DurableObjectNamespace<RoomDO>;
  LOBBY: DurableObjectNamespace<LobbyDO>;
  ROOM_CREATE_LIMIT: { limit(options: { key: string }): Promise<{ success: boolean }> };
}

const ROOM_CODE_RE = /^[A-Z0-9]{6}$/;

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/api/health') {
      return Response.json({
        ok: true,
        game: 'taiwan-mahjong-16',
        version: packageInfo.version,
      });
    }

    // Create a new multiplayer room
    if (request.method === 'POST' && url.pathname === '/api/rooms') {
      const key = request.headers.get('CF-Connecting-IP') ?? 'unknown';
      const { success } = await env.ROOM_CREATE_LIMIT.limit({ key });
      if (!success) return Response.json({ error: '建立房間過於頻繁' }, { status: 429 });

      const lobby = env.LOBBY.get(env.LOBBY.idFromName('global-lobby'));
      const allocRes = await lobby.fetch('https://lobby.internal/allocate', { method: 'POST' });
      if (!allocRes.ok) return Response.json({ error: '暫時無法建立房間' }, { status: 503 });
      const { roomCode } = (await allocRes.json()) as { roomCode: string };

      const roomStub = env.ROOMS.get(env.ROOMS.idFromName(roomCode));
      const init = await roomStub.fetch(`https://room.internal/init?code=${roomCode}`, { method: 'POST' });
      if (!init.ok) return Response.json({ error: '暫時無法建立房間' }, { status: 503 });

      return Response.json({ roomCode }, { status: 201 });
    }

    // Room info or WebSocket upgrade: /api/rooms/:code or /api/rooms/:code/ws
    const roomMatch = url.pathname.match(/^\/api\/rooms\/([A-Za-z0-9]{6})(\/ws)?$/);
    if (roomMatch) {
      const code = roomMatch[1].toUpperCase();
      const isWs = Boolean(roomMatch[2]);

      if (!ROOM_CODE_RE.test(code)) {
        return Response.json({ error: 'Invalid room code' }, { status: 400 });
      }

      const lobby = env.LOBBY.get(env.LOBBY.idFromName('global-lobby'));
      const existsRes = await lobby.fetch(`https://lobby.internal/exists/${code}`);
      const { exists } = (await existsRes.json()) as { exists: boolean };
      if (!exists) {
        return Response.json({ error: '找不到此房間' }, { status: 404 });
      }

      const roomStub = env.ROOMS.get(env.ROOMS.idFromName(code));
      if (isWs) {
        const wsUrl = new URL(`https://room.internal/ws?code=${code}`);
        return roomStub.fetch(new Request(wsUrl, request));
      }

      return roomStub.fetch(`https://room.internal/info?code=${code}`);
    }

    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
