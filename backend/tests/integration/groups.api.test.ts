import { eq } from 'drizzle-orm';
import type { Express } from 'express';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Db } from '../../src/db/client.js';
import { users } from '../../src/db/schema.js';

const TEST_DB = process.env.TEST_DATABASE_URL;
const d = TEST_DB ? describe : describe.skip;

d('groups + broadcast API', () => {
  let app: Express;
  let db: Db;

  const unique = () => `g_${Date.now()}_${Math.random().toString(36).slice(2)}@example.com`;
  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

  async function makeUser() {
    const res = await request(app).post('/api/v1/auth/register').send({ name: 'U', email: unique(), password: 'password123' });
    return { token: res.body.accessToken as string, id: res.body.user.id as string };
  }
  async function makeAdmin() {
    const u = await makeUser();
    await db.update(users).set({ role: 'admin' }).where(eq(users.id, u.id));
    // re-login so the JWT carries role:admin
    const email = (await db.select({ email: users.email }).from(users).where(eq(users.id, u.id))).at(0)!.email;
    const res = await request(app).post('/api/v1/auth/login').send({ email, password: 'password123' });
    return { token: res.body.accessToken as string, id: u.id };
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_DB!;
    process.env.JWT_ACCESS_SECRET ??= 'test-secret-test-secret-test-secret-123456';
    process.env.ADMIN_INVITE_SECRET ??= 'test-invite-test-invite-test-invite-123456';
    const { loadEnv } = await import('../../src/config/env.js');
    const { createDb } = await import('../../src/db/client.js');
    const { runMigrations } = await import('../../src/db/migrate.js');
    const { createApp } = await import('../../src/app.js');
    await runMigrations();
    ({ db } = createDb(loadEnv()));
    app = createApp({ config: loadEnv(), db });
  });

  it('creates a group; a member can post, all can read', async () => {
    const owner = await makeUser();
    const m1 = await makeUser();
    const res = await request(app).post('/api/v1/conversations/group').set(auth(owner.token)).send({ name: 'Team', memberIds: [m1.id] });
    expect(res.status).toBe(201);
    const conv = res.body.conversationId;
    await request(app).post(`/api/v1/conversations/${conv}/messages`).set(auth(m1.token)).field('body', 'hi team');
    const hist = await request(app).get(`/api/v1/conversations/${conv}/messages`).set(auth(owner.token));
    expect(hist.body.messages.map((x: { body: string }) => x.body)).toEqual(['hi team']);
  });

  it('non-owner cannot rename or delete (403)', async () => {
    const owner = await makeUser();
    const m1 = await makeUser();
    const conv = (await request(app).post('/api/v1/conversations/group').set(auth(owner.token)).send({ name: 'T', memberIds: [m1.id] })).body.conversationId;
    expect((await request(app).patch(`/api/v1/conversations/${conv}`).set(auth(m1.token)).send({ name: 'X' })).status).toBe(403);
    expect((await request(app).delete(`/api/v1/conversations/${conv}`).set(auth(m1.token))).status).toBe(403);
  });

  it('a member cannot remove another member (403)', async () => {
    const owner = await makeUser();
    const m1 = await makeUser();
    const m2 = await makeUser();
    const conv = (await request(app).post('/api/v1/conversations/group').set(auth(owner.token)).send({ name: 'T', memberIds: [m1.id, m2.id] })).body.conversationId;
    const res = await request(app).delete(`/api/v1/conversations/${conv}/members/${m2.id}`).set(auth(m1.token));
    expect(res.status).toBe(403);
  });

  it('owner removes a member → that member is cut off (404)', async () => {
    const owner = await makeUser();
    const m1 = await makeUser();
    const conv = (await request(app).post('/api/v1/conversations/group').set(auth(owner.token)).send({ name: 'T', memberIds: [m1.id] })).body.conversationId;
    const rm = await request(app).delete(`/api/v1/conversations/${conv}/members/${m1.id}`).set(auth(owner.token));
    expect(rm.status).toBe(204);
    const read = await request(app).get(`/api/v1/conversations/${conv}/messages`).set(auth(m1.token));
    expect(read.status).toBe(404);
  });

  it('non-admin cannot create a broadcast (403); admin can, and non-admins are read-only', async () => {
    const user = await makeUser();
    const admin = await makeAdmin();
    const member = await makeUser();

    expect((await request(app).post('/api/v1/conversations/broadcast').set(auth(user.token)).send({ name: 'News', memberIds: [member.id] })).status).toBe(403);

    const conv = (await request(app).post('/api/v1/conversations/broadcast').set(auth(admin.token)).send({ name: 'News', memberIds: [member.id] })).body.conversationId;
    // admin (owner) can post
    expect((await request(app).post(`/api/v1/conversations/${conv}/messages`).set(auth(admin.token)).field('body', 'announcement')).status).toBe(201);
    // non-admin member is read-only
    const blocked = await request(app).post(`/api/v1/conversations/${conv}/messages`).set(auth(member.token)).field('body', 'me too');
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('READ_ONLY');
    // but they CAN read
    expect((await request(app).get(`/api/v1/conversations/${conv}/messages`).set(auth(member.token))).body.messages.length).toBe(1);
  });

  it('a member added after messages reads the FULL history (no partial/late-join)', async () => {
    const owner = await makeUser();
    const early = await makeUser();
    const late = await makeUser();
    const conv = (await request(app).post('/api/v1/conversations/group').set(auth(owner.token)).send({ name: 'T', memberIds: [early.id] })).body.conversationId;
    await request(app).post(`/api/v1/conversations/${conv}/messages`).set(auth(owner.token)).field('body', 'before you joined');
    // add the late member
    expect((await request(app).post(`/api/v1/conversations/${conv}/members`).set(auth(owner.token)).send({ userIds: [late.id] })).status).toBe(204);
    const hist = await request(app).get(`/api/v1/conversations/${conv}/messages`).set(auth(late.token));
    expect(hist.body.messages.map((x: { body: string }) => x.body)).toEqual(['before you joined']);
  });

  it('deleting a conversation cascades messages (members lose access)', async () => {
    const owner = await makeUser();
    const m1 = await makeUser();
    const conv = (await request(app).post('/api/v1/conversations/group').set(auth(owner.token)).send({ name: 'T', memberIds: [m1.id] })).body.conversationId;
    await request(app).post(`/api/v1/conversations/${conv}/messages`).set(auth(owner.token)).field('body', 'gone soon');
    expect((await request(app).delete(`/api/v1/conversations/${conv}`).set(auth(owner.token))).status).toBe(204);
    expect((await request(app).get(`/api/v1/conversations/${conv}/messages`).set(auth(m1.token))).status).toBe(404);
  });
});
