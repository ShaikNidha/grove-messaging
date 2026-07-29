import { eq } from 'drizzle-orm';
import type { Express } from 'express';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Db } from '../../src/db/client.js';
import { adminInvites, users } from '../../src/db/schema.js';

/**
 * The admin invite lifecycle (§4.1 "Admin provisioning"): create → redeem → use.
 *
 * This is the only path in the system that can mint an admin, so its failure modes
 * matter more than most — an invite that redeems twice, survives its expiry, or is
 * reachable by a non-admin is a privilege escalation, not a bug in a side feature.
 * Coverage measurement put auth.service.ts at 59%, and this was the missing half.
 */
const TEST_DB = process.env.TEST_DATABASE_URL;
const d = TEST_DB ? describe : describe.skip;

d('admin invites API', () => {
  let app: Express;
  let db: Db;

  const unique = () => `inv_${Date.now()}_${Math.random().toString(36).slice(2)}@example.com`;
  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

  async function makeUser() {
    const res = await request(app)
      .post('/api/v1/auth/register')
      .send({ name: 'U', email: unique(), password: 'password123' });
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

  /** Creates an invite and lifts the raw token back out of the redeem URL. */
  async function createInvite(adminToken: string, email = unique()) {
    const res = await request(app)
      .post('/api/v1/auth/admin/invites')
      .set(auth(adminToken))
      .send({ name: 'Invited Admin', email });
    const token = String(res.body.redeemUrl ?? '').split('token=')[1] ?? '';
    return { res, email, token, invitedId: res.body.user?.id as string | undefined };
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_DB!;
    process.env.JWT_ACCESS_SECRET ??= 'test-secret-test-secret-test-secret-123456';
    process.env.ADMIN_INVITE_SECRET ??= 'test-invite-test-invite-test-invite-123456';
    // Every test here mints its own admin, which costs a register plus a login. The
    // default IP-keyed cap of 20 auth calls per window would trip partway through
    // the file and produce 429s that look like assertion failures.
    process.env.AUTH_RATE_LIMIT_MAX ??= '1000';
    const { loadEnv } = await import('../../src/config/env.js');
    const { createDb } = await import('../../src/db/client.js');
    const { runMigrations } = await import('../../src/db/migrate.js');
    const { createApp } = await import('../../src/app.js');
    await runMigrations();
    ({ db } = createDb(loadEnv()));
    app = createApp({ config: loadEnv(), db });
  });

  it('rejects an unauthenticated invite attempt with 401', async () => {
    const res = await request(app).post('/api/v1/auth/admin/invites').send({ name: 'X', email: unique() });
    expect(res.status).toBe(401);
  });

  it('rejects a non-admin invite attempt with 403, naming the role requirement', async () => {
    const user = await makeUser();
    const res = await request(app)
      .post('/api/v1/auth/admin/invites')
      .set(auth(user.token))
      .send({ name: 'X', email: unique() });
    expect(res.status).toBe(403);
    expect(res.body.error.message).toMatch(/admin/i);
  });

  it('creates an admin-role user who cannot log in until the invite is redeemed', async () => {
    const admin = await makeAdmin();
    const { res, email } = await createInvite(admin.token);

    expect(res.status).toBe(201);
    expect(res.body.user.role).toBe('admin');
    expect(res.body.user.email).toBe(email);
    expect(res.body.redeemUrl).toContain('token=');
    // The account exists but its password hash is an unusable placeholder, so no
    // password — including the one a caller might guess — opens it.
    const login = await request(app).post('/api/v1/auth/login').send({ email, password: 'password123' });
    expect(login.status).toBe(401);
    expect(login.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('never returns the raw invite token in the response body beyond the redeem URL', async () => {
    const admin = await makeAdmin();
    const { res, token } = await createInvite(admin.token);
    expect(token.length).toBeGreaterThan(20);
    // The token belongs in the link only — not loose on the user object.
    expect(JSON.stringify(res.body.user)).not.toContain(token);
  });

  it('redeems the invite, sets the password, and grants working admin power', async () => {
    const admin = await makeAdmin();
    const { email, token } = await createInvite(admin.token);

    const redeem = await request(app)
      .post('/api/v1/auth/admin/invites/redeem')
      .send({ token, password: 'newadminpass1' });
    expect(redeem.status).toBe(200);
    expect(redeem.body.user.role).toBe('admin');
    expect(redeem.body.accessToken).toBeTruthy();
    const setCookie = (redeem.headers['set-cookie'] ?? []) as unknown as string[];
    expect(setCookie.join(';')).toContain('refresh_token');

    // The password now works...
    const login = await request(app).post('/api/v1/auth/login').send({ email, password: 'newadminpass1' });
    expect(login.status).toBe(200);

    // ...and the role is real, not just a claim: broadcasts are admin-only.
    const member = await makeUser();
    const broadcast = await request(app)
      .post('/api/v1/conversations/broadcast')
      .set(auth(login.body.accessToken))
      .send({ name: 'From the new admin', memberIds: [member.id] });
    expect(broadcast.status).toBe(201);
  });

  it('refuses to redeem the same invite twice', async () => {
    const admin = await makeAdmin();
    const { token } = await createInvite(admin.token);

    expect((await request(app).post('/api/v1/auth/admin/invites/redeem').send({ token, password: 'firstpass123' })).status).toBe(200);

    const second = await request(app)
      .post('/api/v1/auth/admin/invites/redeem')
      .send({ token, password: 'secondpass123' });
    expect(second.status).toBe(401);
    expect(second.body.error.code).toBe('INVALID_INVITE');
  });

  it('rejects an unknown invite token', async () => {
    const res = await request(app)
      .post('/api/v1/auth/admin/invites/redeem')
      .send({ token: 'not-a-real-invite-token', password: 'whateverpass1' });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_INVITE');
  });

  it('rejects an invite whose expiry has passed', async () => {
    const admin = await makeAdmin();
    const { token, invitedId } = await createInvite(admin.token);

    await db
      .update(adminInvites)
      .set({ expiresAt: new Date(Date.now() - 60_000) })
      .where(eq(adminInvites.userId, invitedId!));

    const res = await request(app)
      .post('/api/v1/auth/admin/invites/redeem')
      .send({ token, password: 'expiredpass123' });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_INVITE');
  });

  it('refuses to invite an email that is already registered', async () => {
    const admin = await makeAdmin();
    const existing = unique();
    await request(app).post('/api/v1/auth/register').send({ name: 'Taken', email: existing, password: 'password123' });

    const { res } = await createInvite(admin.token, existing);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('EMAIL_TAKEN');
  });

  it('rejects a redeem password below the minimum length', async () => {
    const admin = await makeAdmin();
    const { token } = await createInvite(admin.token);

    const res = await request(app).post('/api/v1/auth/admin/invites/redeem').send({ token, password: 'short' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
});
