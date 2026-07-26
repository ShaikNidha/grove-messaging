import { and, ilike, ne, or, sql } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import { users } from '../../db/schema.js';

export class UsersRepo {
  constructor(private readonly db: Db) {}

  /** Prefix search on name/email, excluding the requester. Minimal fields only. */
  search(query: string, excludeUserId: string, limit: number) {
    const like = `${query}%`;
    return this.db
      .select({ id: users.id, name: users.name, email: users.email })
      .from(users)
      .where(
        and(
          ne(users.id, excludeUserId),
          or(ilike(users.name, like), ilike(sql`${users.email}`, like)),
        ),
      )
      .limit(limit);
  }
}
