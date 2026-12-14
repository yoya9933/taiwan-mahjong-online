import { DurableObject } from 'cloudflare:workers';
import type { C2SMessage, S2CMessage } from '../src/shared/protocol';
import { RoomController, type PersistedRoomData } from './roomController';

const STORAGE_KEY = 'room_data';

export class RoomDO extends DurableObject {
  private controller: RoomController | null = null;
  private sockets = new Map<string, WebSocket>();

  private async ensureController(roomCode?: string): Promise<RoomController> {
    if (this.controller) return this.controller;

    const stored = await this.ctx.storage.get<PersistedRoomData>(STORAGE_KEY);
    const code = stored?.roomCode ?? roomCode ?? 'UNKNOWN';

    // Re-hydrate hibernated sockets
    const activeClientIds = new Set<string>();
    for (const ws of this.ctx.getWebSockets()) {
      const tags = this.ctx.getTags(ws);
      if (tags.length > 0) {
        this.sockets.set(tags[0], ws);
        activeClientIds.add(tags[0]);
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
      },
      stored ?? null,
      activeClientIds,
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

    if (request.headers.get('Upgrade')?.toLowerCase() === 'websocket') {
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
    if (!clientId) return;

    const ctrl = await this.ensureController();
    this.sockets.set(clientId, ws);

    try {
      const raw = typeof message === 'string' ? message : new TextDecoder().decode(message);
      const parsed = JSON.parse(raw) as C2SMessage;
      ctrl.handleMessage(clientId, parsed);
      await this.persist();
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
    this.sockets.delete(clientId);

    const ctrl = await this.ensureController();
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
