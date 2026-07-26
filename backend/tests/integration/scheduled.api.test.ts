import { eq } from 'drizzle-orm';
import type { Express } from 'express';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Db } from '../../src/db/client.js';
import { scheduledMessages, users } from '../../src/db/schema.js';
import type { ScheduledService } from '../../src/features/scheduled/scheduled.service.js';

const TEST_DB = process.env.TEST_DATABASE_URL;
const d = TEST_DB ? describe : describe.skip;

d('scheduled send + quiet hours API', () => {
  let app: Express;
  let db: Db;
  let scheduled: ScheduledService;

  const unique = () => `s_${Date.now()}_${Math.random().toString(36).slice(2)}@example.com`;
  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
  const future = (mins: number) => new Date(Date.now() + mins * 60_000).toISOString();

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
  const groupWith = async (t: string, ids: string[]) =>
    (await request(app).post('/api/v1/conversations/group').set(auth(t)).send({ name: 'G', memberIds: ids })).body.conversationId as string;

  // Insert an already-due row directly (simulates a schedule whose time has arrived).
  async function insertDue(conversationId: string, senderId: string, body: string) {
    const rows = await db
      .insert(scheduledMessages)
      .values({ conversationId, senderId, body, scheduledFor: new Date(Date.now() - 1000), authorTz: 'UTC' })
      .returning();
    return rows[0]!;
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
    const { MessagesService } = await import('../../src/features/messages/messages.service.js');
    const { ScheduledService } = await import('../../src/features/scheduled/scheduled.service.js');
    await runMigrations();
    ({ db } = createDb(loadEnv()));
    const hub = new RealtimeHub();
    app = createApp({ config: loadEnv(), db, hub });
    scheduled = new ScheduledService(db, new MessagesService(db, hub));
  });

  it('schedules a message and lists it (global + per-conversation)', async () => {
    const a = await makeUser();
    const b = await makeUser();
    const conv = await directWith(a.token, b.id);
    const res = await request(app)
      .post(`/api/v1/conversations/${conv}/scheduled-messages`)
      .set(auth(a.token))
      .send({ body: 'later note', scheduledFor: future(60), authorTz: 'America/New_York' });
    expect(res.status).toBe(201);
    expect(res.body.scheduledMessage.status).toBe('pending');

    const global = await request(app).get('/api/v1/scheduled-messages').set(auth(a.token));
    expect(global.body.scheduledMessages.length).toBe(1);
    const scoped = await request(app).get(`/api/v1/scheduled-messages?conversationId=${conv}`).set(auth(a.token));
    expect(scoped.body.scheduledMessages[0].body).toBe('later note');
    // b (the recipient) does NOT see a's private scheduled message
    const bList = await request(app).get('/api/v1/scheduled-messages').set(auth(b.token));
    expect(bList.body.scheduledMessages.length).toBe(0);
  });

  it('rejects past and too-far times', async () => {
    const a = await makeUser();
    const b = await makeUser();
    const conv = await directWith(a.token, b.id);
    const past = await request(app).post(`/api/v1/conversations/${conv}/scheduled-messages`).set(auth(a.token)).send({ body: 'x', scheduledFor: future(-10), authorTz: 'UTC' });
    expect(past.status).toBe(400);
    const far = await request(app).post(`/api/v1/conversations/${conv}/scheduled-messages`).set(auth(a.token)).send({ body: 'x', scheduledFor: future(60 * 24 * 365 * 100), authorTz: 'UTC' });
    expect(far.status).toBe(400);
  });

  it('non-admin cannot schedule to a broadcast (403); non-member → 404', async () => {
    const admin = await makeAdmin();
    const member = await makeUser();
    const outsider = await makeUser();
    const conv = (await request(app).post('/api/v1/conversations/broadcast').set(auth(admin.token)).send({ name: 'News', memberIds: [member.id] })).body.conversationId;
    expect((await request(app).post(`/api/v1/conversations/${conv}/scheduled-messages`).set(auth(member.token)).send({ body: 'hi', scheduledFor: future(60), authorTz: 'UTC' })).status).toBe(403);
    expect((await request(app).post(`/api/v1/conversations/${conv}/scheduled-messages`).set(auth(outsider.token)).send({ body: 'hi', scheduledFor: future(60), authorTz: 'UTC' })).status).toBe(404);
  });

  it('cancel by sender (204); non-sender (404); already-resolved (409)', async () => {
    const a = await makeUser();
    const b = await makeUser();
    const conv = await directWith(a.token, b.id);
    const sm = (await request(app).post(`/api/v1/conversations/${conv}/scheduled-messages`).set(auth(a.token)).send({ body: 'nope', scheduledFor: future(60), authorTz: 'UTC' })).body.scheduledMessage;
    expect((await request(app).delete(`/api/v1/scheduled-messages/${sm.id}`).set(auth(b.token))).status).toBe(404);
    expect((await request(app).delete(`/api/v1/scheduled-messages/${sm.id}`).set(auth(a.token))).status).toBe(204);
    expect((await request(app).delete(`/api/v1/scheduled-messages/${sm.id}`).set(auth(a.token))).status).toBe(409);
  });

  it('delivers a due message through the normal path (appears with a seq; row → sent)', async () => {
    const a = await makeUser();
    const b = await makeUser();
    const conv = await directWith(a.token, b.id);
    const row = await insertDue(conv, a.id, 'delivered on time');
    const result = await scheduled.deliverDue();
    expect(result.delivered).toBe(1);
    const hist = await request(app).get(`/api/v1/conversations/${conv}/messages`).set(auth(b.token));
    expect(hist.body.messages.at(-1).body).toBe('delivered on time');
    expect(hist.body.messages.at(-1).seq).toBeGreaterThan(0);
    const after = await db.select().from(scheduledMessages).where(eq(scheduledMessages.id, row.id));
    expect(after[0]!.status).toBe('sent');
    expect(after[0]!.sentMessageId).toBeTruthy();
  });

  it('skips delivery if the sender is no longer a member (no message inserted)', async () => {
    const owner = await makeUser();
    const sender = await makeUser();
    const conv = await groupWith(owner.token, [sender.id]);
    const row = await insertDue(conv, sender.id, 'should be skipped');
    await request(app).delete(`/api/v1/conversations/${conv}/members/${sender.id}`).set(auth(owner.token)); // remove sender
    const result = await scheduled.deliverDue();
    expect(result.skipped).toBe(1);
    expect(result.delivered).toBe(0);
    const after = await db.select().from(scheduledMessages).where(eq(scheduledMessages.id, row.id));
    expect(after[0]!.status).toBe('skipped');
  });

  it('is idempotent — re-delivering the same row creates no duplicate message', async () => {
    const a = await makeUser();
    const b = await makeUser();
    const conv = await directWith(a.token, b.id);
    const row = await insertDue(conv, a.id, 'once only');
    await scheduled.deliverDue();
    // force a re-delivery: reset the row to pending & due again
    await db.update(scheduledMessages).set({ status: 'pending', scheduledFor: new Date(Date.now() - 1000) }).where(eq(scheduledMessages.id, row.id));
    await scheduled.deliverDue();
    const hist = await request(app).get(`/api/v1/conversations/${conv}/messages`).set(auth(b.token));
    const count = hist.body.messages.filter((m: { body: string }) => m.body === 'once only').length;
    expect(count).toBe(1); // the partial-unique guard prevented a second insert
  });

  it('quiet hours round-trips and validates', async () => {
    const a = await makeUser();
    const def = await request(app).get('/api/v1/me/quiet-hours').set(auth(a.token));
    expect(def.body.quietHours.enabled).toBe(false);
    const saved = await request(app).put('/api/v1/me/quiet-hours').set(auth(a.token)).send({ enabled: true, startMinute: 1320, endMinute: 420, timezone: 'America/New_York' });
    expect(saved.status).toBe(200);
    expect(saved.body.quietHours.timezone).toBe('America/New_York');
    // invalid tz → 400; equal window while enabled → 400
    expect((await request(app).put('/api/v1/me/quiet-hours').set(auth(a.token)).send({ enabled: true, startMinute: 100, endMinute: 200, timezone: 'Not/AZone' })).status).toBe(400);
    expect((await request(app).put('/api/v1/me/quiet-hours').set(auth(a.token)).send({ enabled: true, startMinute: 500, endMinute: 500, timezone: 'UTC' })).status).toBe(400);
  });
});
