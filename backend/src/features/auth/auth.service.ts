import { and, eq, isNull } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import { adminInvites, users } from '../../db/schema.js';
import { config } from '../../config/env.js';
import { randomToken, sha256hex } from '../../lib/crypto.js';
import { ConflictError, UnauthorizedError } from '../../lib/errors.js';
import { signAccessToken } from '../../lib/jwt.js';
import { hashPassword, verifyPassword } from '../../lib/password.js';
import { AuthRepo } from './auth.repo.js';
import type { InviteInput, LoginInput, RegisterInput } from './auth.schemas.js';

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
}
export interface PublicUser {
  id: string;
  name: string;
  email: string;
  role: 'user' | 'admin';
}

function toPublic(u: { id: string; name: string; email: string; role: 'user' | 'admin' }): PublicUser {
  return { id: u.id, name: u.name, email: u.email, role: u.role };
}

export class AuthService {
  private readonly repo: AuthRepo;

  constructor(private readonly db: Db) {
    this.repo = new AuthRepo(db);
  }

  private refreshExpiry(): Date {
    return new Date(Date.now() + config.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);
  }

  private async issueTokens(user: { id: string; role: 'user' | 'admin' }): Promise<AuthTokens> {
    const accessToken = signAccessToken({ sub: user.id, role: user.role });
    const refreshToken = randomToken(32);
    await this.repo.insertRefreshToken({
      userId: user.id,
      tokenHash: sha256hex(refreshToken),
      expiresAt: this.refreshExpiry(),
    });
    return { accessToken, refreshToken };
  }

  async register(input: RegisterInput): Promise<{ user: PublicUser; tokens: AuthTokens }> {
    const existing = await this.repo.findUserByEmail(input.email);
    if (existing) throw new ConflictError('Email already registered', 'EMAIL_TAKEN');
    const passwordHash = await hashPassword(input.password);
    // Role is hardcoded — public registration can NEVER mint an admin.
    const user = await this.repo.createUser({
      name: input.name,
      email: input.email,
      passwordHash,
      role: 'user',
    });
    const tokens = await this.issueTokens(user);
    return { user: toPublic(user), tokens };
  }

  async login(input: LoginInput): Promise<{ user: PublicUser; tokens: AuthTokens }> {
    const user = await this.repo.findUserByEmail(input.email);
    // Identical error whether the email is unknown or the password is wrong.
    const genericFail = new UnauthorizedError('Invalid credentials', 'INVALID_CREDENTIALS');
    if (!user) {
      // Still run a hash comparison to reduce timing signal.
      await verifyPassword(input.password, '$2b$12$invalidinvalidinvalidinvalidinvalidinvalidinva');
      throw genericFail;
    }
    const ok = await verifyPassword(input.password, user.passwordHash);
    if (!ok) throw genericFail;
    const tokens = await this.issueTokens(user);
    return { user: toPublic(user), tokens };
  }

  /** Rotate the refresh token. Reuse of an already-revoked token kills the whole active family. */
  async refresh(presented: string | undefined): Promise<AuthTokens> {
    const fail = new UnauthorizedError('Invalid refresh token', 'INVALID_REFRESH');
    if (!presented) throw fail;
    const row = await this.repo.findActiveRefreshByHash(sha256hex(presented));
    if (!row) throw fail;

    if (row.revokedAt || row.expiresAt.getTime() <= Date.now()) {
      // Reuse of a revoked token → revoke every active token for this user.
      if (row.revokedAt) await this.repo.revokeAllActiveForUser(row.userId);
      throw fail;
    }
    const user = await this.repo.findUserById(row.userId);
    if (!user) throw fail;

    await this.repo.revokeRefreshById(row.id);
    return this.issueTokens(user);
  }

  async logout(presented: string | undefined): Promise<void> {
    if (!presented) return; // idempotent
    const row = await this.repo.findActiveRefreshByHash(sha256hex(presented));
    if (row && !row.revokedAt) await this.repo.revokeRefreshById(row.id);
  }

  async me(userId: string): Promise<PublicUser | null> {
    const user = await this.repo.findUserById(userId);
    return user ? toPublic(user) : null;
  }

  /** Admin-only: create an admin user + a one-time hashed invite token. Returns the raw token (for the link). */
  async createAdminInvite(input: InviteInput): Promise<{ user: PublicUser; token: string }> {
    const existing = await this.repo.findUserByEmail(input.email);
    if (existing) throw new ConflictError('Email already registered', 'EMAIL_TAKEN');
    // Unusable placeholder hash until the invite is redeemed.
    const placeholder = await hashPassword(randomToken(16));
    const user = await this.repo.createUser({
      name: input.name,
      email: input.email,
      passwordHash: placeholder,
      role: 'admin',
    });
    const token = randomToken(32);
    await this.db.insert(adminInvites).values({
      userId: user.id,
      tokenHash: sha256hex(token),
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000), // 7-day validity
    });
    return { user: toPublic(user), token };
  }

  /** Redeem an invite: set the admin's password, mark the invite used, issue tokens. */
  async redeemInvite(token: string, password: string): Promise<{ user: PublicUser; tokens: AuthTokens }> {
    const fail = new UnauthorizedError('Invalid or expired invite', 'INVALID_INVITE');
    const rows = await this.db
      .select()
      .from(adminInvites)
      .where(and(eq(adminInvites.tokenHash, sha256hex(token)), isNull(adminInvites.redeemedAt)))
      .limit(1);
    const invite = rows[0];
    if (!invite || invite.expiresAt.getTime() <= Date.now()) throw fail;

    const passwordHash = await hashPassword(password);
    await this.db.update(users).set({ passwordHash }).where(eq(users.id, invite.userId));
    await this.db.update(adminInvites).set({ redeemedAt: new Date() }).where(eq(adminInvites.id, invite.id));

    const user = await this.repo.findUserById(invite.userId);
    if (!user) throw fail;
    const tokens = await this.issueTokens(user);
    return { user: toPublic(user), tokens };
  }
}
