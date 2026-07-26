import { and, eq } from 'drizzle-orm';
import type { Express } from 'express';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Db } from '../../src/db/client.js';
import { conversationMembers } from '../../src/db/schema.js';

const TEST_DB = process.env.TEST_DATABASE_URL;
const d = TEST_DB ? describe : describe.skip;

d('conversation pinning API', () => {
  let app: Express;
  let db: Db;

  const unique = () => `pin_${Date.now()}_${Math.random().toString(36).slice(2)}@example.com`;
  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

  async function makeUser() {
    const res = await request(app).post('/api/v1/auth/register').send({ name: 'U', email: unique(), password: 'password123' });
    return { token: res.body.accessToken as string, id: res.body.user.id as string };
  }
  const directWith = async (t: string, id: string) =>
    (await request(app).post('/api/v1/conversations/direct').set(auth(t)).send({ userId: id })).body.conversationId as string;
  const say = async (t: string, conv: string, body: string) =>
    request(app).post(`/api/v1/conversations/${conv}/messages`).set(auth(t)).field('body', body);
  const list = async (t: string) => (await request(app).get('/api/v1/conversations').set(auth(t))).body.conversations as
    { id: string; pinnedAt: string | null; lastSeq: number | null }[];
  const pin = (t: string, conv: string) => request(app).put(`/api/v1/conversations/${conv}/pin`).set(auth(t));
  const unpin = (t: string, conv: string) => request(app).delete(`/api/v1/conversations/${conv}/pin`).set(auth(t));

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_DB!;
    process.env.JWT_ACCESS_SECRET ??= 'test-secret-test-secret-test-secret-123456';
    process.env.ADMIN_INVITE_SECRET ??= 'test-invite-test-invite-test-invite-123456';
    process.env.AUTH_RATE_LIMIT_MAX = '1000'; // this suite registers many users from one IP
    const { loadEnv } = await import('../../src/config/env.js');
    const { createDb } = await import('../../src/db/client.js');
    const { runMigrations } = await import('../../src/db/migrate.js');
    const { createApp } = await import('../../src/app.js');
    await runMigrations();
    ({ db } = createDb(loadEnv()));
    app = createApp({ config: loadEnv(), db });
  });

  it('lifts a pinned conversation above a MORE RECENT one, and restores order on unpin', async () => {
    const me = await makeUser();
    const older = await makeUser();
    const newer = await makeUser();
    const cOld = await directWith(me.token, older.id);
    const cNew = await directWith(me.token, newer.id);
    await say(me.token, cOld, 'older'); // lower seq
    await say(me.token, cNew, 'newer'); // higher seq → normally first

    const before = await list(me.token);
    expect(before[0]!.id).toBe(cNew); // recency wins by default

    expect((await pin(me.token, cOld)).status).toBe(204);
    const after = await list(me.token);
    expect(after[0]!.id).toBe(cOld); // pinned beats recency
    expect(after[0]!.pinnedAt).not.toBeNull();
    expect(after[1]!.id).toBe(cNew);

    expect((await unpin(me.token, cOld)).status).toBe(204);
    const restored = await list(me.token);
    expect(restored[0]!.id).toBe(cNew); // recency again
    expect(restored.find((c) => c.id === cOld)!.pinnedAt).toBeNull();
  });

  it('is PER-USER: my pin does not reorder anyone else’s list', async () => {
    const a = await makeUser();
    const b = await makeUser();
    const other = await makeUser();
    const shared = await directWith(a.token, b.id);
    const bOther = await directWith(b.token, other.id);
    await say(a.token, shared, 'first'); // shared gets the lower seq
    await say(b.token, bOther, 'second'); // b's other conversation is newer

    expect((await pin(a.token, shared)).status).toBe(204);

    // A sees it pinned and first
    const aList = await list(a.token);
    expect(aList[0]!.id).toBe(shared);
    // B is a member of the same conversation but sees no pin and unchanged (recency) order
    const bList = await list(b.token);
    expect(bList.find((c) => c.id === shared)!.pinnedAt).toBeNull();
    expect(bList[0]!.id).toBe(bOther);
  });

  it('re-PUT is idempotent — pinnedAt does NOT change (COALESCE, not now())', async () => {
    const a = await makeUser();
    const b = await makeUser();
    const conv = await directWith(a.token, b.id);
    await pin(a.token, conv);
    const first = (await list(a.token)).find((c) => c.id === conv)!.pinnedAt;
    expect(first).not.toBeNull();

    await new Promise((r) => setTimeout(r, 25)); // ensure now() would differ
    expect((await pin(a.token, conv)).status).toBe(204);
    const second = (await list(a.token)).find((c) => c.id === conv)!.pinnedAt;
    expect(second).toBe(first); // a double-tap must not silently reorder the pinned group
  });

  it('unpinning something not pinned is a no-op 204 (idempotent both ways)', async () => {
    const a = await makeUser();
    const b = await makeUser();
    const conv = await directWith(a.token, b.id);
    expect((await unpin(a.token, conv)).status).toBe(204);
    expect((await list(a.token)).find((c) => c.id === conv)!.pinnedAt).toBeNull();
  });

  it('a non-member cannot pin (404, no existence oracle)', async () => {
    const a = await makeUser();
    const b = await makeUser();
    const outsider = await makeUser();
    const conv = await directWith(a.token, b.id);
    expect((await pin(outsider.token, conv)).status).toBe(404);
    expect((await unpin(outsider.token, conv)).status).toBe(404);
  });

  it('leaving a conversation drops the pin with the membership row', async () => {
    const owner = await makeUser();
    const member = await makeUser();
    const conv = (
      await request(app).post('/api/v1/conversations/group').set(auth(owner.token)).send({ name: 'G', memberIds: [member.id] })
    ).body.conversationId as string;

    expect((await pin(member.token, conv)).status).toBe(204);
    // member leaves (removes self)
    expect(
      (await request(app).delete(`/api/v1/conversations/${conv}/members/${member.id}`).set(auth(member.token))).status,
    ).toBe(204);

    const left = await db
      .select()
      .from(conversationMembers)
      .where(and(eq(conversationMembers.conversationId, conv), eq(conversationMembers.userId, member.id)));
    expect(left).toHaveLength(0); // pin cannot be orphaned — it lives on the membership row
  });

  it('list order is DETERMINISTIC across fetches for message-less conversations (the c.id tie-break)', async () => {
    const me = await makeUser();
    const x = await makeUser();
    const y = await makeUser();
    await directWith(me.token, x.id); // no messages
    await directWith(me.token, y.id); // no messages → both tie on lastSeq IS NULL

    const a = (await list(me.token)).map((c) => c.id);
    const b = (await list(me.token)).map((c) => c.id);
    const c = (await list(me.token)).map((c) => c.id);
    expect(a).toEqual(b);
    expect(b).toEqual(c); // without the tie-break Postgres may reorder these between fetches
  });
});
