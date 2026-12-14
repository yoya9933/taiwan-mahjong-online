import { DurableObject } from 'cloudflare:workers';
import type { S2CMessage } from '../src/shared/protocol';
import { MAX_MESSAGE_BYTES, parseClientMessage } from './validateMessage';
import { RoomController, type PersistedRoomData } from './roomController';
import type { Env } from './index';
import { createPublicReplay, storePublicReplay } from './replays';

const STORAGE_KEY = 'room_data';
const MAX_CONNECTIONS = 16;
const MESSAGE_LIMIT = 60;
const MESSAGE_WINDOW_MS = 10_000;

export class RoomDO extends DurableObject<Env> {
  private sharing: { round: number; promise: Promise<string> } | null = null;
  private controller: RoomController | null = null;
  private sockets = new Map<string, WebSocket>();

  private async ensureController(roomCode?: string): Promise<RoomController> {
    if (this.controller) return this.controller;

    const stored = await this.ctx.storage.get<PersistedRoomData>(STORAGE_KEY);
    const code = stored?.roomCode ?? roomCode ?? 'UNKNOWN';

    // Re-hydrate hibernated sockets
    for (const ws of this.ctx.getWebSockets()) {
      const tags = this.ctx.getTags(ws);
      if (tags.length > 0 && ws.readyState === WebSocket.OPEN) {
        this.sockets.set(tags[0], ws);
      }
    }

    this.controller = new RoomController(
      code,
      {
        send: (clientId: string, msg: S2CMessage) => {
          const ws = this.sockets.get(clientId);
          if (!ws) return;
          try {
            ws.send(JSON.stringify(msg));
          } catch {
            // Socket closed; will be cleaned up in webSocketClose
          }
        },
        scheduleAlarm: (atTimestampMs: number) => {
          void this.ctx.storage.setAlarm(atTimestampMs);
        },
        now: () => Date.now(),
        randomToken: () => crypto.randomUUID(),
        randomSeed: () => Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) => byte.toString(16).padStart(2, '0')).join(''),
      },
      stored ?? null,
      new Set(this.sockets.keys()),
    );

    return this.controller;
  }

  private async persist(): Promise<void> {
    if (!this.controller) return;
    await this.ctx.storage.put(STORAGE_KEY, this.controller.exportState());
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const codeParam = url.searchParams.get('code')?.toUpperCase() || undefined;
    const ctrl = await this.ensureController(codeParam);

    if (request.method === 'POST' && url.pathname === '/init') {
      await this.persist();
      return Response.json({ ok: true, room: ctrl.getSnapshot() });
    }

    if (request.method === 'GET' && url.pathname === '/info') {
      return Response.json({ ok: true, room: ctrl.getSnapshot() });
    }

    if (request.method === 'POST' && url.pathname === '/share-replay') {
      const data = ctrl.exportState();
      const token = request.headers.get('Authorization')?.match(/^Bearer ([^ ]{1,128})$/)?.[1];
      if (!token || !data.seats.some(s => s.kind === 'human' && s.token === token)) {
        return Response.json({ error: '只有本局玩家可以分享牌譜' }, { status: 403 });
      }
      const expected = Number(url.searchParams.get('round'));
      if (expected !== data.roundNumber || data.phase !== 'round_over' || data.roundState?.phase !== 'round_over' || !data.settlement) {
        return Response.json({ error: '只能分享目前已結算的牌局' }, { status: 409 });
      }
      const db = this.env.REPLAYS;
      if (!db) return Response.json({ error: '雲端牌譜尚未啟用' }, { status: 503 });
      if (data.sharedReplayId) return Response.json({ id: data.sharedReplayId });
      try {
        if (this.sharing?.round !== expected) {
          const id = crypto.randomUUID().replaceAll('-', '');
          const record = createPublicReplay(data, id, Date.now());
          if (!record) return Response.json({ error: '牌局尚未結算' }, { status: 409 });
          const promise = storePublicReplay(db, record, data.rulePreset).then(async () => {
            if (data.roundNumber === expected && data.phase === 'round_over') {
              data.sharedReplayId = id;
              await this.persist();
            }
            return id;
          });
          this.sharing = { round: expected, promise };
        }
        const current = this.sharing;
        try {
          return Response.json({ id: await current.promise });
        } finally {
          if (this.sharing === current) this.sharing = null;
        }
      } catch {
        return Response.json({ error: '暫時無法分享牌譜，請稍後再試' }, { status: 503 });
      }
    }

    if (request.headers.get('Upgrade')?.toLowerCase() === 'websocket') {
      const activeSockets = this.ctx.getWebSockets().filter(ws => ws.readyState === WebSocket.OPEN);
      if (activeSockets.length >= MAX_CONNECTIONS) {
        // At most four sockets own seats. Reclaim an unjoined connection
        // rather than letting silent sockets prevent a legitimate join.
        const data = ctrl.exportState();
        const seatedIds = new Set([...data.seats.map(seat => seat.clientId), ...(data.spectatorClientIds ?? [])]);
        const unjoined = activeSockets.find(ws => !seatedIds.has(this.ctx.getTags(ws)[0]));
        if (!unjoined) {
          return Response.json({ error: '房間連線數已達上限' }, { status: 429 });
        }
        unjoined.close(1008, 'Join required');
        this.sockets.delete(this.ctx.getTags(unjoined)[0]);
      }
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      const clientId = crypto.randomUUID();
      this.ctx.acceptWebSocket(server, [clientId]);
      this.sockets.set(clientId, server);
      return new Response(null, { status: 101, webSocket: client });
    }

    return Response.json({ ok: true, room: ctrl.getSnapshot() });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const tags = this.ctx.getTags(ws);
    const clientId = tags[0];
    if (!clientId || ws.readyState !== WebSocket.OPEN) return;

    // Attach the limiter to the socket so it survives Durable Object hibernation.
    const now = Date.now();
    const previous = ws.deserializeAttachment() as { start: number; count: number } | null;
    const budget = previous && now - previous.start < MESSAGE_WINDOW_MS
      ? { start: previous.start, count: previous.count + 1 }
      : { start: now, count: 1 };
    ws.serializeAttachment(budget);
    if (budget.count > MESSAGE_LIMIT) {
      ws.close(1008, 'Rate limit');
      return;
    }
    if (typeof message !== 'string') {
      ws.close(1003, 'Text frames only');
      return;
    }
    if (message.length > MAX_MESSAGE_BYTES || new TextEncoder().encode(message).byteLength > MAX_MESSAGE_BYTES) {
      ws.close(1009, 'Message too large');
      return;
    }

    try {
      const parsed = parseClientMessage(message);
      if (!parsed) throw new Error('Invalid message');
      const ctrl = await this.ensureController();
      this.sockets.set(clientId, ws);
      ctrl.handleMessage(clientId, parsed);
      // Heartbeats have no game-state side effects.
      if (parsed.t !== 'ping') await this.persist();
    } catch {
      try {
        ws.send(
          JSON.stringify({
            t: 'error',
            code: 'BAD_MESSAGE',
            message: '訊息格式錯誤',
          } satisfies S2CMessage),
        );
      } catch {
        // Ignore
      }
    }
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    const tags = this.ctx.getTags(ws);
    const clientId = tags[0];
    if (!clientId) return;
    const ctrl = await this.ensureController();
    this.sockets.delete(clientId);
    ctrl.handleDisconnect(clientId);
    await this.persist();
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.webSocketClose(ws);
  }

  async alarm(): Promise<void> {
    const ctrl = await this.ensureController();
    ctrl.handleAlarm();
    await this.persist();
  }
}
