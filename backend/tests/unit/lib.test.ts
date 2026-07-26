import { describe, expect, it } from 'vitest';

// Ensure env required by config loads during tests.
process.env.JWT_ACCESS_SECRET ??= 'test-secret-test-secret-test-secret-123456';
process.env.ADMIN_INVITE_SECRET ??= 'test-invite-test-invite-test-invite-123456';
process.env.DATABASE_URL ??= 'postgres://grove:grove@localhost:5432/grove';

const { signAccessToken, verifyAccessToken } = await import('../../src/lib/jwt.js');
const { hashPassword, verifyPassword } = await import('../../src/lib/password.js');
const { randomToken, sha256hex } = await import('../../src/lib/crypto.js');

describe('jwt', () => {
  it('round-trips valid claims', () => {
    const token = signAccessToken({ sub: 'u1', role: 'admin' });
    const claims = verifyAccessToken(token);
    expect(claims.sub).toBe('u1');
    expect(claims.role).toBe('admin');
  });

  it('rejects a tampered token', () => {
    const token = signAccessToken({ sub: 'u1', role: 'user' });
    expect(() => verifyAccessToken(token + 'x')).toThrow();
  });
});

describe('password', () => {
  it('hashes and verifies', async () => {
    const hash = await hashPassword('correct horse battery');
    expect(hash).not.toContain('correct horse');
    expect(await verifyPassword('correct horse battery', hash)).toBe(true);
    expect(await verifyPassword('wrong', hash)).toBe(false);
  });
});

describe('crypto', () => {
  it('sha256hex is deterministic and 64 hex chars', () => {
    const a = sha256hex('token');
    const b = sha256hex('token');
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
  });

  it('randomToken is unique', () => {
    expect(randomToken()).not.toBe(randomToken());
  });
});
