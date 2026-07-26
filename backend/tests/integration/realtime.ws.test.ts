import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Express } from 'express';
import request from 'supertest';
import WebSocket from 'ws';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { RealtimeHub } from '../../src/realtime/hub.js';

const TEST_DB = process.env.TEST_DATABASE_URL;
const d = TEST_DB ? describe : describe.skip;

d('realtime WebSocket', () => {
  let app: Express;
  let server: Server;
  let hub: RealtimeHub;
  let port: number;

  const unique = () => `ws_${Date.now()}_${Math.random().toString(36).slice(2)}@example.com`;

  async function makeUser() {
    const res = await request(app).post('/api/v1/auth/register').send({ name: 'U', email: unique(), password: 'password123' });
    return { token: res.body.accessToken as string, id: res.body.user.id as string };
  }

  function connect(token: string): Promise<WebSocket> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://localhost:${port}/ws`, ['grove', token]);
      ws.on('message', (data) => {
        if (JSON.parse(data.toString()).type === 'ready') resolve(ws);
      });
      ws.on('error', reject);
      setTimeout(() => reject(new Error('ready timeout')), 3000);
    });
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_DB!;
    process.env.JWT_ACCESS_SECRET ??= 'test-secret-test-secret-test-secret-123456';
    process.env.ADMIN_INVITE_SECRET ??= 'test-invite-test-invite-test-invite-123456';
    const { loadEnv } = await import('../../src/config/env.js');
    const { createDb } = await import('../../src/db/client.js');
    const { runMigrations } = await import('../../src/db/migrate.js');
    const { createApp } = await import('../../src/app.js');
    const { RealtimeHub } = await import('../../src/realtime/hub.js');
    const { attachWsServer } = await import('../../src/realtime/ws-server.js');
    await runMigrations();
    const { db } = createDb(loadEnv());
    hub = new RealtimeHub();
    app = createApp({ config: loadEnv(), db, hub });
    server = createServer(app);
    attachWsServer(server, hub);
    await new Promise<void>((r) => server.listen(0, r));
    port = (server.address() as AddressInfo).port;
  });

  afterAll(() => {
    server?.close();
  });

  it('delivers a new message to a connected member in < 1s, with a single echo to the sender', async () => {
    const a = await makeUser();
    const b = await makeUser();
    const conv = (
      await request(app).post('/api/v1/conversations/direct').set({ Authorization: `Bearer ${a.token}` }).send({ userId: b.id })
    ).body.conversationId as string;

    const wsA = await connect(a.token);
    const wsB = await connect(b.token);

    let aEchoes = 0;
    wsA.on('message', (data) => {
      if (JSON.parse(data.toString()).type === 'new-message') aEchoes += 1;
    });

    const t0 = Date.now();
    const received = new Promise<{ body: string; ms: number }>((resolve) => {
      wsB.on('message', (data) => {
        const e = JSON.parse(data.toString());
        if (e.type === 'new-message') resolve({ body: e.payload.message.body, ms: Date.now() - t0 });
      });
    });

    await request(app).post(`/api/v1/conversations/${conv}/messages`).set({ Authorization: `Bearer ${a.token}` }).field('body', 'ping');

    const got = await received;
    await new Promise((r) => setTimeout(r, 300));

    expect(got.body).toBe('ping');
    expect(got.ms).toBeLessThan(1000);
    expect(aEchoes).toBe(1); // sender gets exactly one echo — no double

    wsA.close();
    wsB.close();
  });

  // M3's headline feature: a client that missed messages while disconnected catches up by seq,
  // and the same message arriving twice (backfill + a racing socket frame) renders once.
  it('reconnect backfill returns exactly the missed messages, by seq', async () => {
    const a = await makeUser();
    const b = await makeUser();
    const conv = (
      await request(app).post('/api/v1/conversations/direct').set({ Authorization: `Bearer ${a.token}` }).send({ userId: b.id })
    ).body.conversationId as string;

    await request(app).post(`/api/v1/conversations/${conv}/messages`).set({ Authorization: `Bearer ${a.token}` }).field('body', 'seen');
    // B reads history and notes its high-water seq, then "goes offline".
    const seen = (await request(app).get(`/api/v1/conversations/${conv}/messages`).set({ Authorization: `Bearer ${b.token}` })).body
      .messages as { seq: number }[];
    const highWater = Math.max(...seen.map((m) => m.seq));

    // Three messages arrive while B is away.
    for (const t of ['missed-1', 'missed-2', 'missed-3']) {
      await request(app).post(`/api/v1/conversations/${conv}/messages`).set({ Authorization: `Bearer ${a.token}` }).field('body', t);
    }

    const backfill = await request(app)
      .get(`/api/v1/conversations/${conv}/messages/backfill?after_seq=${highWater}`)
      .set({ Authorization: `Bearer ${b.token}` });
    expect(backfill.status).toBe(200);
    const bodies = (backfill.body.messages as { body: string; seq: number }[]).map((m) => m.body);
    expect(bodies).toEqual(['missed-1', 'missed-2', 'missed-3']); // exactly the gap, in seq order
    const seqs = (backfill.body.messages as { seq: number }[]).map((m) => m.seq);
    expect(seqs.every((s) => s > highWater)).toBe(true);
    expect([...seqs]).toEqual([...seqs].sort((x, y) => x - y));
  });

  it('a message delivered live AND returned by backfill dedupes to one by id', async () => {
    const a = await makeUser();
    const b = await makeUser();
    const conv = (
      await request(app).post('/api/v1/conversations/direct').set({ Authorization: `Bearer ${a.token}` }).send({ userId: b.id })
    ).body.conversationId as string;

    const wsB = await connect(b.token);
    const live = new Promise<{ id: string; seq: number }>((resolve) => {
      wsB.on('message', (data) => {
        const e = JSON.parse(data.toString());
        if (e.type === 'new-message') resolve(e.payload.message);
      });
    });

    await request(app).post(`/api/v1/conversations/${conv}/messages`).set({ Authorization: `Bearer ${a.token}` }).field('body', 'raced');
    const viaSocket = await live;

    // The same message also comes back via backfill from BEFORE it existed — the classic race.
    const viaBackfill = (
      await request(app)
        .get(`/api/v1/conversations/${conv}/messages/backfill?after_seq=0`)
        .set({ Authorization: `Bearer ${b.token}` })
    ).body.messages as { id: string }[];

    const matching = viaBackfill.filter((m) => m.id === viaSocket.id);
    expect(matching).toHaveLength(1);
    // Identical id from both paths is what makes client-side dedupe-by-id correct.
    expect(matching[0]!.id).toBe(viaSocket.id);
    wsB.close();
  });

  it('rejects a WebSocket upgrade with no/invalid token', async () => {
    await expect(
      new Promise((resolve, reject) => {
        const ws = new WebSocket(`ws://localhost:${port}/ws`, ['grove', 'not-a-valid-token']);
        ws.on('open', () => reject(new Error('should not open')));
        ws.on('error', () => resolve('rejected'));
        ws.on('unexpected-response', () => resolve('rejected'));
      }),
    ).resolves.toBe('rejected');
  });
});
