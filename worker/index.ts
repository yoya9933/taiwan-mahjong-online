import { LobbyDO } from './LobbyDO';
import { RoomDO } from './RoomDO';
import { readPublicReplay, REPLAY_ID_RE } from './replays';
import packageInfo from '../package.json';

export { LobbyDO, RoomDO };

export interface Env {
  ASSETS: Fetcher;
  ROOMS: DurableObjectNamespace<RoomDO>;
  LOBBY: DurableObjectNamespace<LobbyDO>;
  REPLAYS?: D1Database;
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
        replaySharing: Boolean(env.REPLAYS),
      });
    }

    // Public replay IDs are unguessable and contain no private room information.
    const replayMatch = url.pathname.match(/^\/api\/replays\/([^/]+)$/);
    if (request.method === 'GET' && replayMatch) {
      const id = replayMatch[1];
      if (!REPLAY_ID_RE.test(id)) return Response.json({ error: '牌譜網址無效' }, { status: 404 });
      if (!env.REPLAYS) return Response.json({ error: '雲端牌譜尚未啟用' }, { status: 503 });
      try {
        const replay = await readPublicReplay(env.REPLAYS, id);
        return replay
          ? Response.json(replay, { headers: { 'Cache-Control': 'public, max-age=300' } })
          : Response.json({ error: '找不到此牌譜' }, { status: 404 });
      } catch {
        return Response.json({ error: '暫時無法讀取牌譜' }, { status: 503 });
      }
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
    const roomMatch = url.pathname.match(/^\/api\/rooms\/([A-Za-z0-9]{6})(\/ws|\/replay)?$/);
    if (roomMatch) {
      const code = roomMatch[1].toUpperCase();
      const isWs = roomMatch[2] === '/ws';
      const isShare = roomMatch[2] === '/replay';
      if (isShare && request.method !== 'POST') return new Response(null, { status: 405 });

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
      if (isShare) {
        const shareUrl = new URL(`https://room.internal/share-replay?code=${code}`);
        shareUrl.searchParams.set('round', url.searchParams.get('round') ?? '');
        return roomStub.fetch(new Request(shareUrl, {
          method: 'POST',
          headers: { Authorization: request.headers.get('Authorization') ?? '' },
        }));
      }
      if (isWs) {
        const wsUrl = new URL(`https://room.internal/ws?code=${code}`);
        return roomStub.fetch(new Request(wsUrl, request));
      }

      return roomStub.fetch(`https://room.internal/info?code=${code}`);
    }

    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
