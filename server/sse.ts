import type { ServerResponse } from 'node:http';
import type { SsePresenceEvent, SseUpdateEvent } from '../shared/types.ts';

export class SseHub {
  private readonly clients = new Set<ServerResponse>();
  private readonly heartbeatTimer: NodeJS.Timeout;

  constructor() {
    this.heartbeatTimer = setInterval(() => {
      for (const res of this.clients) {
        try {
          res.write(': heartbeat\n\n');
        } catch {
          this.clients.delete(res);
        }
      }
    }, 25000);
    this.heartbeatTimer.unref();
  }

  addClient(res: ServerResponse): void {
    this.clients.add(res);
    this.broadcastPresence();
  }

  removeClient(res: ServerResponse): void {
    if (this.clients.delete(res)) {
      this.broadcastPresence();
    }
  }

  getOnlineCount(): number {
    return this.clients.size;
  }

  broadcastPresence(): void {
    const event: SsePresenceEvent = {
      type: 'presence',
      onlineCount: this.clients.size,
    };
    this.sendRaw('presence', event);
  }

  broadcastUpdate(event: SseUpdateEvent): void {
    this.sendRaw('workbook_updated', event);
  }

  broadcastReimbursementUpdate(event: {
    version: number;
    updatedAt: string;
    clientId?: string;
    summary: string;
  }): void {
    this.sendRaw('reimbursement_updated', {
      type: 'reimbursement_updated',
      ...event,
      clientId: event.clientId || '',
    });
  }

  private sendRaw(eventName: string, payload: unknown): void {
    const data = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const res of this.clients) {
      try {
        res.write(data);
      } catch {
        this.clients.delete(res);
      }
    }
  }

  closeAll(): void {
    clearInterval(this.heartbeatTimer);
    for (const res of this.clients) {
      try {
        res.end();
      } catch {
        // ignore close errors
      }
    }
    this.clients.clear();
  }
}
