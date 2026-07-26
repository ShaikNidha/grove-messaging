import { eq } from 'drizzle-orm';
import type { RequestHandler } from 'express';
import type { Db } from '../db/client.js';
import { users } from '../db/schema.js';
import { ForbiddenError, UnauthorizedError } from '../lib/errors.js';

/**
 * Admin gate. Re-reads the CURRENT role from the DB (not just the ~30-min JWT claim),
 * so a demoted admin loses power immediately. Use after requireAuth.
 */
export function requireAdmin(db: Db): RequestHandler {
  return (req, _res, next) => {
    const userId = req.user?.id;
    if (!userId) {
      next(new UnauthorizedError());
      return;
    }
    db.select({ role: users.role })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1)
      .then((rows) => {
        if (rows[0]?.role !== 'admin') {
          next(new ForbiddenError('Admin role required'));
          return;
        }
        next();
      })
      .catch(next);
  };
}
