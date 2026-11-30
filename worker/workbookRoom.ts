import { DurableObject } from 'cloudflare:workers';
import type { SsePresenceEvent, SseUpdateEvent } from '../shared/types.ts';
import { CORS_HEADERS, WorkerWorkbookCore } from './workbookCore.ts';

export interface WorkerEnv {
  WORKBOOK_ROOM: DurableObjectNamespace<WorkbookRoom>;
  ASSETS?: Fetcher;
}

export class WorkbookRoom extends DurableObject<WorkerEnv> {
  private readonly core: WorkerWorkbookCore;

  constructor(ctx: DurableObjectState, env: WorkerEnv) {
    super(ctx, env);

    // Lightweight ping/pong auto-response keeps sockets alive without waking DO billing
    this.ctx.setWebSocketAutoResponse(
      new WebSocketRequestResponsePair('ping', 'pong'),
    );

    this.core = new WorkerWorkbookCore({
      exec: (query, ...bindings) => this.ctx.storage.sql.exec(query, ...bindings),
      transactionSync: (fn) => this.ctx.storage.transactionSync(fn),
    });
  }

  private getOnlineCount(): number {
    return Math.max(1, this.ctx.getWebSockets().length);
  }

  private broadcastPayload(payload: SsePresenceEvent | SseUpdateEvent): void {
    const serialized = JSON.stringify(payload);
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(serialized);
      } catch {
        try {
          ws.close(1011, 'Send failed');
        } catch {
          // ignore
        }
      }
    }
  }

  private broadcastPresence(): void {
    this.broadcastPayload({
      type: 'presence',
      onlineCount: this.getOnlineCount(),
    });
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    if (url.pathname === '/api/ws') {
      const upgradeHeader = request.headers.get('Upgrade');
      if (!upgradeHeader || upgradeHeader.toLowerCase() !== 'websocket') {
        return new Response('Expected WebSocket upgrade', {
          status: 426,
          headers: CORS_HEADERS,
        });
      }

      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.ctx.acceptWebSocket(server);
      this.broadcastPresence();

      return new Response(null, {
        status: 101,
        webSocket: client,
      });
    }

    return this.core.handleApiRequest(request, {
      getOnlineCount: () => this.getOnlineCount(),
      broadcastUpdate: (event) => this.broadcastPayload(event),
    });
  }

  webSocketMessage(_ws: WebSocket, _message: string | ArrayBuffer): void {
    // Handled via setWebSocketAutoResponse('ping', 'pong'); ignore any other client frames
  }

  webSocketClose(_ws: WebSocket): void {
    this.broadcastPresence();
  }

  webSocketError(_ws: WebSocket): void {
    this.broadcastPresence();
  }
}
