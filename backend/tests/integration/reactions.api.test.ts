import { eq } from 'drizzle-orm';
import type { Express } from 'express';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Db } from '../../src/db/client.js';
import { users } from '../../src/db/schema.js';

const TEST_DB = process.env.TEST_DATABASE_URL;
const d = TEST_DB ? describe : describe.skip;

d('reactions API', () => {
  let app: Express;
  let db: Db;

  const unique = () => `rx_${Date.now()}_${Math.random().toString(36).slice(2)}@example.com`;
  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

  async function makeUser() {
    const res = await request(app).post('/api/v1/auth/register').send({ name: 'U', email: unique(), password: 'password123' });
    return { token: res.body.accessToken as string, id: res.body.user.id as string };
  }
  async function makeAdmin() {
    const u = await makeUser();
    await db.update(users).set({ role: 'admin' }).where(eq(users.id, u.id));
    const email = (await db.select({ email: users.email }).from(users).where(eq(users.id, u.id))).at(0)!.email;
    const res = await request(app).post('/api/v1/auth/login').send({ email, password: 'password123' });
    return { token: res.body.accessToken as string, id: u.id };
  }
  const directWith = async (t: string, id: string) =>
    (await request(app).post('/api/v1/conversations/direct').set(auth(t)).send({ userId: id })).body.conversationId as string;
  const send = async (t: string, conv: string, body: string) =>
    (await request(app).post(`/api/v1/conversations/${conv}/messages`).set(auth(t)).field('body', body)).body.message;
  const history = async (t: string, conv: string) =>
    (await request(app).get(`/api/v1/conversations/${conv}/messages`).set(auth(t))).body.messages;
  const rxUrl = (conv: string, msg: string) => `/api/v1/conversations/${conv}/messages/${msg}/reactions`;

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_DB!;
    process.env.JWT_ACCESS_SECRET ??= 'test-secret-test-secret-test-secret-123456';
    process.env.ADMIN_INVITE_SECRET ??= 'test-invite-test-invite-test-invite-123456';
    // This suite registers ~22 users from one IP; the real auth limiter (20/window) would
    // start 429-ing partway through. Raise it for the test process only.
    process.env.AUTH_RATE_LIMIT_MAX = '1000';
    const { loadEnv } = await import('../../src/config/env.js');
    const { createDb } = await import('../../src/db/client.js');
    const { runMigrations } = await import('../../src/db/migrate.js');
    const { createApp } = await import('../../src/app.js');
    await runMigrations();
    ({ db } = createDb(loadEnv()));
    app = createApp({ config: loadEnv(), db });
  });

  it('a new message carries reactions: [] in the send ack (proves the insert() path)', async () => {
    const a = await makeUser();
    const b = await makeUser();
    const conv = await directWith(a.token, b.id);
    const msg = await send(a.token, conv, 'hello');
    expect(msg.reactions).toEqual([]);
  });

  it('reacts, aggregates, and is VIEWER-SCOPED (reactedByMe differs per viewer)', async () => {
    const a = await makeUser();
    const b = await makeUser();
    const conv = await directWith(a.token, b.id);
    const msg = await send(a.token, conv, 'ship it');

    expect((await request(app).put(rxUrl(conv, msg.id)).set(auth(a.token)).send({ key: 'check' })).status).toBe(204);

    const asA = (await history(a.token, conv)).at(-1).reactions;
    expect(asA).toHaveLength(1);
    expect(asA[0]).toMatchObject({ key: 'check', emoji: '✅', count: 1, reactedByMe: true });

    const asB = (await history(b.token, conv)).at(-1).reactions;
    expect(asB[0]).toMatchObject({ key: 'check', count: 1, reactedByMe: false });
  });

  it('counts multiple reactors and lists names', async () => {
    const a = await makeUser();
    const b = await makeUser();
    const conv = await directWith(a.token, b.id);
    const msg = await send(a.token, conv, 'team');
    await request(app).put(rxUrl(conv, msg.id)).set(auth(a.token)).send({ key: 'up' });
    await request(app).put(rxUrl(conv, msg.id)).set(auth(b.token)).send({ key: 'up' });
    const rx = (await history(a.token, conv)).at(-1).reactions;
    expect(rx[0]).toMatchObject({ key: 'up', count: 2, reactedByMe: true });
    expect(rx[0].reactedBy).toHaveLength(2);
  });

  it('ONE reaction per person — a second key REPLACES the first', async () => {
    const a = await makeUser();
    const b = await makeUser();
    const conv = await directWith(a.token, b.id);
    const msg = await send(a.token, conv, 'replace me');
    await request(app).put(rxUrl(conv, msg.id)).set(auth(a.token)).send({ key: 'up' });
    await request(app).put(rxUrl(conv, msg.id)).set(auth(a.token)).send({ key: 'celebrate' });
    const rx = (await history(a.token, conv)).at(-1).reactions;
    expect(rx).toHaveLength(1); // not two chips
    expect(rx[0]).toMatchObject({ key: 'celebrate', count: 1 });
  });

  it('re-PUT the same key is an idempotent no-op; DELETE twice is 204 both times', async () => {
    const a = await makeUser();
    const b = await makeUser();
    const conv = await directWith(a.token, b.id);
    const msg = await send(a.token, conv, 'idem');
    await request(app).put(rxUrl(conv, msg.id)).set(auth(a.token)).send({ key: 'up' });
    expect((await request(app).put(rxUrl(conv, msg.id)).set(auth(a.token)).send({ key: 'up' })).status).toBe(204);
    expect((await history(a.token, conv)).at(-1).reactions[0].count).toBe(1);

    expect((await request(app).delete(rxUrl(conv, msg.id)).set(auth(a.token))).status).toBe(204);
    expect((await history(a.token, conv)).at(-1).reactions).toEqual([]);
    // absence is success — never 404
    expect((await request(app).delete(rxUrl(conv, msg.id)).set(auth(a.token))).status).toBe(204);
  });

  it('rejects an unknown reaction key with 400', async () => {
    const a = await makeUser();
    const b = await makeUser();
    const conv = await directWith(a.token, b.id);
    const msg = await send(a.token, conv, 'x');
    expect((await request(app).put(rxUrl(conv, msg.id)).set(auth(a.token)).send({ key: 'rocket' })).status).toBe(400);
    expect((await request(app).put(rxUrl(conv, msg.id)).set(auth(a.token)).send({ key: '👍' })).status).toBe(400);
  });

  it('non-member cannot react (404, no existence oracle)', async () => {
    const a = await makeUser();
    const b = await makeUser();
    const outsider = await makeUser();
    const conv = await directWith(a.token, b.id);
    const msg = await send(a.token, conv, 'private');
    expect((await request(app).put(rxUrl(conv, msg.id)).set(auth(outsider.token)).send({ key: 'up' })).status).toBe(404);
  });

  // RED-first case #1 from the review: the cross-conversation write oracle.
  it('cannot react to a message via a DIFFERENT conversation it belongs to (404)', async () => {
    const a = await makeUser();
    const b = await makeUser();
    const c = await makeUser();
    const convAB = await directWith(a.token, b.id);
    const convAC = await directWith(a.token, c.id);
    const msgInAC = await send(a.token, convAC, 'meant for C');
    // `a` is a member of BOTH conversations, so only the belongs-to check can stop this.
    expect((await request(app).put(rxUrl(convAB, msgInAC.id)).set(auth(a.token)).send({ key: 'up' })).status).toBe(404);
  });

  it('a non-admin member CAN react in a read-only broadcast, but still cannot post', async () => {
    const admin = await makeAdmin();
    const member = await makeUser();
    const conv = (
      await request(app).post('/api/v1/conversations/broadcast').set(auth(admin.token)).send({ name: 'News', memberIds: [member.id] })
    ).body.conversationId;
    const msg = await send(admin.token, conv, 'announcement');

    // acknowledgment ≠ authorship
    expect((await request(app).put(rxUrl(conv, msg.id)).set(auth(member.token)).send({ key: 'check' })).status).toBe(204);
    // posting is still forbidden
    const post = await request(app).post(`/api/v1/conversations/${conv}/messages`).set(auth(member.token)).field('body', 'me too');
    expect(post.status).toBe(403);
    expect(post.body.error.code).toBe('READ_ONLY');
  });

  it('reactions cascade away with their message', async () => {
    const a = await makeUser();
    const b = await makeUser();
    const conv = await directWith(a.token, b.id);
    const msg = await send(a.token, conv, 'doomed');
    await request(app).put(rxUrl(conv, msg.id)).set(auth(a.token)).send({ key: 'up' });
    // No DELETE /messages endpoint exists, so drive the cascade through the db handle.
    const { messages: messagesTable, messageReactions } = await import('../../src/db/schema.js');
    await db.delete(messagesTable).where(eq(messagesTable.id, msg.id));
    const left = await db.select().from(messageReactions).where(eq(messageReactions.messageId, msg.id));
    expect(left).toHaveLength(0);
  });
});
