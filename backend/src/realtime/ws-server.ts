import type { Server } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import { config } from '../config/env.js';
import { verifyAccessToken } from '../lib/jwt.js';
import { encode } from './events.js';
import type { RealtimeHub } from './hub.js';

const MARKER = 'grove';

/**
 * Attaches the WS server to the HTTP server at /ws.
 * Auth: the access token is passed as a Sec-WebSocket-Protocol value (never the query string,
 * which would leak into logs). The JWT is verified during the HTTP upgrade; failure closes with 4401.
 */
export function attachWsServer(server: Server, hub: RealtimeHub): () => void {
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (req, socket, head) => {
    if (!req.url || !req.url.startsWith('/ws')) {
      socket.destroy();
      return;
    }
    const offered = (req.headers['sec-websocket-protocol'] ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const token = offered.find((p) => p !== MARKER);

    let userId: string;
    try {
      userId = verifyAccessToken(token ?? '').sub;
    } catch {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, userId);
    });
  });

  wss.on('connection', (ws: WebSocket, userId: string) => {
    hub.add(userId, ws);
    ws.send(encode({ type: 'ready' }));
    ws.on('pong', () => hub.markAlive(ws));
    ws.on('close', () => hub.remove(userId, ws));
    ws.on('error', () => hub.remove(userId, ws));
  });

  const interval = setInterval(() => hub.heartbeat(), config.WS_HEARTBEAT_MS);

  return () => {
    clearInterval(interval);
    wss.close();
  };
}
