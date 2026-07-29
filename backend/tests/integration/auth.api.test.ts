import type { Express } from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * Integration tests for the auth lifecycle + mandated error paths (§4.1, §5).
 * Requires a Postgres reachable at TEST_DATABASE_URL. When that env var is unset
 * (e.g. Docker not yet installed) the whole suite self-skips so the unit run stays green.
 */
const TEST_DB = process.env.TEST_DATABASE_URL;
const d = TEST_DB ? describe : describe.skip;

d('auth API', () => {
  let app: Express;

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_DB!;
    process.env.JWT_ACCESS_SECRET ??= 'test-secret-test-secret-test-secret-123456';
    process.env.ADMIN_INVITE_SECRET ??= 'test-invite-test-invite-test-invite-123456';
    // Several register/login calls per test; the default IP-keyed cap of 20 per
    // window would trip partway through the file and read as an assertion failure.
    process.env.AUTH_RATE_LIMIT_MAX ??= '1000';
    const { loadEnv } = await import('../../src/config/env.js');
    const { createDb } = await import('../../src/db/client.js');
    const { runMigrations } = await import('../../src/db/migrate.js');
    const { createApp } = await import('../../src/app.js');
    await runMigrations();
    const { db } = createDb(loadEnv());
    app = createApp({ config: loadEnv(), db });
  });

  afterAll(async () => {
    // pool cleanup handled per-process; integration DB is disposable
  });

  const uniqueEmail = () => `user_${Date.now()}_${Math.random().toString(36).slice(2)}@example.com`;

  it('registers → returns access token + sets refresh cookie, role is user', async () => {
    const res = await request(app)
      .post('/api/v1/auth/register')
      .send({ name: 'A', email: uniqueEmail(), password: 'password123' });
    expect(res.status).toBe(201);
    expect(res.body.user.role).toBe('user');
    expect(res.body.accessToken).toBeTruthy();
    const setCookie = (res.headers['set-cookie'] ?? []) as unknown as string[];
    expect(setCookie.join(';')).toContain('refresh_token');
  });

  it('rejects duplicate email with 409', async () => {
    const email = uniqueEmail();
    await request(app).post('/api/v1/auth/register').send({ name: 'A', email, password: 'password123' });
    const res = await request(app).post('/api/v1/auth/register').send({ name: 'B', email, password: 'password123' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('EMAIL_TAKEN');
  });

  it('rejects wrong password with 401 (generic)', async () => {
    const email = uniqueEmail();
    await request(app).post('/api/v1/auth/register').send({ name: 'A', email, password: 'password123' });
    const res = await request(app).post('/api/v1/auth/login').send({ email, password: 'wrongwrong' });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('protected route without token → 401', async () => {
    const res = await request(app).get('/api/v1/auth/me');
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: expect.objectContaining({ code: expect.any(String) }) });
  });

  it('refresh rotates the token and the old cookie stops working', async () => {
    const email = uniqueEmail();
    const reg = await request(app).post('/api/v1/auth/register').send({ name: 'A', email, password: 'password123' });
    const cookies = (reg.headers['set-cookie'] ?? []) as unknown as string[];
    const cookieHeader = cookies.join('; ');
    const r1 = await request(app).post('/api/v1/auth/refresh').set('Cookie', cookieHeader);
    expect(r1.status).toBe(200);
    // reusing the now-rotated original cookie must fail (401) and kill the family
    const reuse = await request(app).post('/api/v1/auth/refresh').set('Cookie', cookieHeader);
    expect(reuse.status).toBe(401);
  });

  it('returns the current user from /me for a valid access token', async () => {
    const email = uniqueEmail();
    const reg = await request(app)
      .post('/api/v1/auth/register')
      .send({ name: 'Named Person', email, password: 'password123' });

    const res = await request(app).get('/api/v1/auth/me').set({ Authorization: `Bearer ${reg.body.accessToken}` });
    expect(res.status).toBe(200);
    expect(res.body.user).toEqual({
      id: reg.body.user.id,
      name: 'Named Person',
      email,
      role: 'user',
    });
  });

  it('revokes the refresh token server-side on logout, not just in the browser', async () => {
    const reg = await request(app)
      .post('/api/v1/auth/register')
      .send({ name: 'A', email: uniqueEmail(), password: 'password123' });
    const cookieHeader = ((reg.headers['set-cookie'] ?? []) as unknown as string[]).join('; ');

    const out = await request(app).post('/api/v1/auth/logout').set('Cookie', cookieHeader);
    expect(out.status).toBe(204);

    // §4.1: revoked server-side, so replaying the very same cookie cannot mint a
    // new access token even though the client still holds it.
    const afterLogout = await request(app).post('/api/v1/auth/refresh').set('Cookie', cookieHeader);
    expect(afterLogout.status).toBe(401);
    expect(afterLogout.body.error.code).toBe('INVALID_REFRESH');
  });

  it('treats logout with no refresh cookie as a no-op', async () => {
    const res = await request(app).post('/api/v1/auth/logout');
    expect(res.status).toBe(204);
  });
});
