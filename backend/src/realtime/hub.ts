import type { WebSocket } from 'ws';
import { encode, type ServerEvent } from './events.js';

interface Tracked {
  isAlive: boolean;
  strikes: number; // consecutive backpressure violations
}

/**
 * In-memory fan-out hub: userId → set of live sockets. Single-process (pilot scale).
 * Backpressure and heartbeat both resolve through the client's seq-based REST backfill,
 * so the socket is allowed to be lossy.
 */
export class RealtimeHub {
  private readonly byUser = new Map<string, Set<WebSocket>>();
  private readonly meta = new WeakMap<WebSocket, Tracked>();
  private static readonly BUFFER_LIMIT = 1_000_000; // ~1MB

  add(userId: string, ws: WebSocket): void {
    let set = this.byUser.get(userId);
    if (!set) {
      set = new Set();
      this.byUser.set(userId, set);
    }
    set.add(ws);
    this.meta.set(ws, { isAlive: true, strikes: 0 });
  }

  remove(userId: string, ws: WebSocket): void {
    const set = this.byUser.get(userId);
    if (set) {
      set.delete(ws);
      if (set.size === 0) this.byUser.delete(userId);
    }
  }

  markAlive(ws: WebSocket): void {
    const m = this.meta.get(ws);
    if (m) m.isAlive = true;
  }

  /** Publish one event to a set of users. Serializes the frame once. */
  publishToUsers(userIds: Iterable<string>, event: ServerEvent): void {
    const frame = encode(event);
    for (const userId of userIds) {
      const sockets = this.byUser.get(userId);
      if (!sockets) continue;
      for (const ws of sockets) {
        // Backpressure: terminate a stuck consumer (two consecutive violations); it will
        // reconnect and REST-backfill by seq.
        if (ws.bufferedAmount > RealtimeHub.BUFFER_LIMIT) {
          const m = this.meta.get(ws);
          if (m && ++m.strikes >= 2) {
            ws.terminate();
            continue;
          }
        } else {
          const m = this.meta.get(ws);
          if (m) m.strikes = 0;
        }
        ws.send(frame);
      }
    }
  }

  /** Heartbeat sweep: terminate sockets that missed the previous ping, then ping the rest. */
  heartbeat(): void {
    for (const set of this.byUser.values()) {
      for (const ws of set) {
        const m = this.meta.get(ws);
        if (!m) continue;
        if (!m.isAlive) {
          ws.terminate();
          continue;
        }
        m.isAlive = false;
        ws.ping();
      }
    }
  }
}
