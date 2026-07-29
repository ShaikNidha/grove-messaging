import type { Express } from 'express';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Db } from '../../src/db/client.js';

/**
 * User search (§4.2) — the entry point to starting a direct conversation.
 * Coverage measurement put users.repo.ts at 29%, which meant the prefix match, the
 * self-exclusion and the limit were all unverified.
 *
 * Every test tags its fixtures with a random prefix, so a query can only ever match
 * users this test created — the integration database is shared and never truncated.
 */
const TEST_DB = process.env.TEST_DATABASE_URL;
const d = TEST_DB ? describe : describe.skip;

d('user search API', () => {
  let app: Express;

  // Lowercase deliberately: the register schema lowercases emails, so a tag with any
  // uppercase character would make the email equality assertions below fail.
  const tag = () => `zq${Math.random().toString(36).slice(2, 8)}`;
  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

  async function makeUser(name: string, email: string) {
    const res = await request(app).post('/api/v1/auth/register').send({ name, email, password: 'password123' });
    return { token: res.body.accessToken as string, id: res.body.user.id as string };
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_DB!;
    process.env.JWT_ACCESS_SECRET ??= 'test-secret-test-secret-test-secret-123456';
    process.env.ADMIN_INVITE_SECRET ??= 'test-invite-test-invite-test-invite-123456';
    // Several fixtures per test; the default 20-per-window auth cap would trip.
    process.env.AUTH_RATE_LIMIT_MAX ??= '1000';
    const { loadEnv } = await import('../../src/config/env.js');
    const { createDb } = await import('../../src/db/client.js');
    const { runMigrations } = await import('../../src/db/migrate.js');
    const { createApp } = await import('../../src/app.js');
    await runMigrations();
    const { db }: { db: Db } = createDb(loadEnv());
    app = createApp({ config: loadEnv(), db });
  });

  it('requires authentication', async () => {
    const res = await request(app).get('/api/v1/users').query({ q: 'anyone' });
    expect(res.status).toBe(401);
  });

  it('matches a name prefix and excludes the requester', async () => {
    const t = tag();
    const me = await makeUser(`${t}Self`, `${t}self@example.com`);
    await makeUser(`${t}Other`, `${t}other@example.com`);

    const res = await request(app).get('/api/v1/users').set(auth(me.token)).query({ q: t });
    expect(res.status).toBe(200);
    const names = (res.body.users as { id: string; name: string }[]).map((u) => u.name);
    expect(names).toContain(`${t}Other`);
    expect(names).not.toContain(`${t}Self`);
    expect(res.body.users.map((u: { id: string }) => u.id)).not.toContain(me.id);
  });

  it('matches an email prefix', async () => {
    const t = tag();
    const me = await makeUser('Searcher', `${t}me@example.com`);
    await makeUser('Findable By Email', `${t}target@example.com`);

    const res = await request(app).get('/api/v1/users').set(auth(me.token)).query({ q: `${t}target` });
    expect(res.status).toBe(200);
    expect(res.body.users).toHaveLength(1);
    expect(res.body.users[0].email).toBe(`${t}target@example.com`);
  });

  it('never exposes a password hash', async () => {
    const t = tag();
    const me = await makeUser(`${t}Viewer`, `${t}viewer@example.com`);
    await makeUser(`${t}Subject`, `${t}subject@example.com`);

    const res = await request(app).get('/api/v1/users').set(auth(me.token)).query({ q: `${t}Subject` });
    expect(res.status).toBe(200);
    expect(res.body.users[0]).toEqual({
      id: expect.any(String),
      name: `${t}Subject`,
      email: `${t}subject@example.com`,
    });
  });

  it('honours the limit parameter', async () => {
    const t = tag();
    const me = await makeUser('Limiter', `${t}me@example.com`);
    await makeUser(`${t}A`, `${t}a@example.com`);
    await makeUser(`${t}B`, `${t}b@example.com`);
    await makeUser(`${t}C`, `${t}c@example.com`);

    const res = await request(app).get('/api/v1/users').set(auth(me.token)).query({ q: t, limit: 2 });
    expect(res.status).toBe(200);
    expect(res.body.users).toHaveLength(2);
  });

  it('returns an empty list when nothing matches', async () => {
    const me = await makeUser('Lonely', `${tag()}lonely@example.com`);
    const res = await request(app).get('/api/v1/users').set(auth(me.token)).query({ q: tag() });
    expect(res.status).toBe(200);
    expect(res.body.users).toEqual([]);
  });

  it('rejects a missing query with 400', async () => {
    const me = await makeUser('NoQuery', `${tag()}noq@example.com`);
    const res = await request(app).get('/api/v1/users').set(auth(me.token));
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('rejects a limit above the permitted maximum with 400', async () => {
    const me = await makeUser('BigLimit', `${tag()}big@example.com`);
    const res = await request(app).get('/api/v1/users').set(auth(me.token)).query({ q: 'anyone', limit: 500 });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
});
