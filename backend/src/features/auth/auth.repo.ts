import { and, eq, isNull, sql } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import { refreshTokens, users } from '../../db/schema.js';
import type { UserRole } from '../../lib/jwt.js';

export class AuthRepo {
  constructor(private readonly db: Db) {}

  findUserByEmail(email: string) {
    return this.db
      .select()
      .from(users)
      .where(eq(sql`lower(${users.email})`, email.toLowerCase()))
      .limit(1)
      .then((r) => r[0] ?? null);
  }

  findUserById(id: string) {
    return this.db
      .select()
      .from(users)
      .where(eq(users.id, id))
      .limit(1)
      .then((r) => r[0] ?? null);
  }

  createUser(input: { name: string; email: string; passwordHash: string; role: UserRole }) {
    return this.db
      .insert(users)
      .values(input)
      .returning()
      .then((r) => r[0]!);
  }

  insertRefreshToken(input: { userId: string; tokenHash: string; expiresAt: Date }) {
    return this.db
      .insert(refreshTokens)
      .values(input)
      .returning()
      .then((r) => r[0]!);
  }

  findActiveRefreshByHash(tokenHash: string) {
    return this.db
      .select()
      .from(refreshTokens)
      .where(eq(refreshTokens.tokenHash, tokenHash))
      .limit(1)
      .then((r) => r[0] ?? null);
  }

  revokeRefreshById(id: string) {
    return this.db
      .update(refreshTokens)
      .set({ revokedAt: new Date() })
      .where(and(eq(refreshTokens.id, id), isNull(refreshTokens.revokedAt)));
  }

  /** Reuse detection: kill the user's entire active token family. */
  revokeAllActiveForUser(userId: string) {
    return this.db
      .update(refreshTokens)
      .set({ revokedAt: new Date() })
      .where(and(eq(refreshTokens.userId, userId), isNull(refreshTokens.revokedAt)));
  }
}
