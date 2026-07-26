import type { Express } from 'express';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';

const TEST_DB = process.env.TEST_DATABASE_URL;
const d = TEST_DB ? describe : describe.skip;

d('conversations + messages API', () => {
  let app: Express;

  const unique = () => `u_${Date.now()}_${Math.random().toString(36).slice(2)}@example.com`;

  async function makeUser(): Promise<{ token: string; id: string }> {
    const res = await request(app)
      .post('/api/v1/auth/register')
      .send({ name: 'U', email: unique(), password: 'password123' });
    return { token: res.body.accessToken, id: res.body.user.id };
  }
  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_DB!;
    process.env.JWT_ACCESS_SECRET ??= 'test-secret-test-secret-test-secret-123456';
    process.env.ADMIN_INVITE_SECRET ??= 'test-invite-test-invite-test-invite-123456';
    const { loadEnv } = await import('../../src/config/env.js');
    const { createDb } = await import('../../src/db/client.js');
    const { runMigrations } = await import('../../src/db/migrate.js');
    const { createApp } = await import('../../src/app.js');
    await runMigrations();
    const { db } = createDb(loadEnv());
    app = createApp({ config: loadEnv(), db });
  });

  it('direct create-or-reuse returns the SAME conversation, no duplicates', async () => {
    const a = await makeUser();
    const b = await makeUser();
    const first = await request(app).post('/api/v1/conversations/direct').set(auth(a.token)).send({ userId: b.id });
    expect(first.status).toBe(201);
    const second = await request(app).post('/api/v1/conversations/direct').set(auth(a.token)).send({ userId: b.id });
    expect(second.status).toBe(200);
    expect(second.body.conversationId).toBe(first.body.conversationId);
    // reverse direction reuses the same thread too
    const reverse = await request(app).post('/api/v1/conversations/direct').set(auth(b.token)).send({ userId: a.id });
    expect(reverse.body.conversationId).toBe(first.body.conversationId);
  });

  it('rejects a direct conversation with yourself (400)', async () => {
    const a = await makeUser();
    const res = await request(app).post('/api/v1/conversations/direct').set(auth(a.token)).send({ userId: a.id });
    expect(res.status).toBe(400);
  });

  it('sends messages and lists history in seq order', async () => {
    const a = await makeUser();
    const b = await makeUser();
    const conv = (await request(app).post('/api/v1/conversations/direct').set(auth(a.token)).send({ userId: b.id }))
      .body.conversationId as string;

    for (const text of ['one', 'two', 'three']) {
      const r = await request(app).post(`/api/v1/conversations/${conv}/messages`).set(auth(a.token)).field('body', text);
      expect(r.status).toBe(201);
    }
    const hist = await request(app).get(`/api/v1/conversations/${conv}/messages`).set(auth(b.token));
    expect(hist.status).toBe(200);
    const bodies = hist.body.messages.map((m: { body: string }) => m.body);
    expect(bodies).toEqual(['one', 'two', 'three']);
    const seqs = hist.body.messages.map((m: { seq: number }) => m.seq);
    expect(seqs).toEqual([...seqs].sort((x, y) => x - y)); // ascending
  });

  it('non-member cannot read history or post (404, no existence oracle)', async () => {
    const a = await makeUser();
    const b = await makeUser();
    const outsider = await makeUser();
    const conv = (await request(app).post('/api/v1/conversations/direct').set(auth(a.token)).send({ userId: b.id }))
      .body.conversationId as string;

    const read = await request(app).get(`/api/v1/conversations/${conv}/messages`).set(auth(outsider.token));
    expect(read.status).toBe(404);
    const post = await request(app).post(`/api/v1/conversations/${conv}/messages`).set(auth(outsider.token)).field('body', 'hi');
    expect(post.status).toBe(404);
  });

  it('rejects an empty message (400)', async () => {
    const a = await makeUser();
    const b = await makeUser();
    const conv = (await request(app).post('/api/v1/conversations/direct').set(auth(a.token)).send({ userId: b.id }))
      .body.conversationId as string;
    const res = await request(app).post(`/api/v1/conversations/${conv}/messages`).set(auth(a.token)).field('body', '   ');
    expect(res.status).toBe(400);
  });

  it('conversation list shows unread count and last-message preview', async () => {
    const a = await makeUser();
    const b = await makeUser();
    const conv = (await request(app).post('/api/v1/conversations/direct').set(auth(a.token)).send({ userId: b.id }))
      .body.conversationId as string;
    await request(app).post(`/api/v1/conversations/${conv}/messages`).set(auth(a.token)).field('body', 'hello b');

    const list = await request(app).get('/api/v1/conversations').set(auth(b.token));
    expect(list.status).toBe(200);
    const row = list.body.conversations.find((c: { id: string }) => c.id === conv);
    expect(row).toBeTruthy();
    expect(row.lastMessageBody).toBe('hello b');
    expect(row.unreadCount).toBe(1);
  });

  it('names a direct conversation after the counterpart, per viewer, matching the sidebar', async () => {
    const named = async (name: string) => {
      const res = await request(app).post('/api/v1/auth/register').send({ name, email: unique(), password: 'password123' });
      return { token: res.body.accessToken as string, id: res.body.user.id as string };
    };
    const ada = await named('Ada Lovelace');
    const bo = await named('Bo Chen');
    const conv = (await request(app).post('/api/v1/conversations/direct').set(auth(ada.token)).send({ userId: bo.id }))
      .body.conversationId as string;

    // The SAME conversation is titled differently for each viewer — it is named for the other person.
    const asAda = await request(app).get(`/api/v1/conversations/${conv}`).set(auth(ada.token));
    expect(asAda.status).toBe(200);
    expect(asAda.body.conversation.name).toBe('Bo Chen');
    const asBo = await request(app).get(`/api/v1/conversations/${conv}`).set(auth(bo.token));
    expect(asBo.body.conversation.name).toBe('Ada Lovelace');
    expect(asAda.body.conversation.name).not.toBe(asBo.body.conversation.name);

    // The thread header and the sidebar row must never disagree.
    const list = await request(app).get('/api/v1/conversations').set(auth(ada.token));
    const row = list.body.conversations.find((c: { id: string }) => c.id === conv);
    expect(row.title).toBe(asAda.body.conversation.name);
  });

  it('a group keeps its own name for every viewer', async () => {
    const a = await makeUser();
    const b = await makeUser();
    const conv = (
      await request(app).post('/api/v1/conversations/group').set(auth(a.token)).send({ name: 'Project Grove', memberIds: [b.id] })
    ).body.conversationId as string;

    for (const t of [a.token, b.token]) {
      const res = await request(app).get(`/api/v1/conversations/${conv}`).set(auth(t));
      expect(res.body.conversation.name).toBe('Project Grove'); // not overwritten by the DM-naming rule
      expect(res.body.conversation.type).toBe('group');
    }
  });
});
