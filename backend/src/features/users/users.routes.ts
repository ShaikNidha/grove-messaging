import { Router } from 'express';
import type { Db } from '../../db/client.js';
import { requireAuth } from '../../middleware/require-auth.js';
import { validate } from '../../middleware/validate.js';
import { UsersRepo } from './users.repo.js';
import { searchQuerySchema } from './users.schemas.js';

export function usersRouter(db: Db): Router {
  const r = Router();
  const repo = new UsersRepo(db);

  r.get('/', requireAuth, validate({ query: searchQuerySchema }), (req, res, next) => {
    const { q, limit } = req.query as unknown as { q: string; limit: number };
    repo
      .search(q, req.user!.id, limit)
      .then((users) => res.json({ users }))
      .catch(next);
  });

  return r;
}
