import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import type { Db } from '../../db/client.js';
import { requireAuth } from '../../middleware/require-auth.js';
import { validate } from '../../middleware/validate.js';
import type { RealtimeHub } from '../../realtime/hub.js';
import { REACTION_KEYS } from './reactions.constants.js';
import { ReactionsService } from './reactions.service.js';

const params = z.object({ id: z.string().uuid(), messageId: z.string().uuid() });
const body = z.object({ key: z.enum(REACTION_KEYS) }); // invalid/absent → ZodError → 400

/**
 * Reactions are the cheapest write in the system and trivially loopable (a held-down click);
 * in a 500-member broadcast one toggle is 500 socket writes. User-keyed, not IP-keyed.
 */
const reactionLimiter = rateLimit({
  windowMs: 60_000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.user?.id ?? req.ip ?? 'anon',
  handler: (_req, res) => {
    res.status(429).json({ error: { code: 'RATE_LIMITED', message: 'Slow down a moment' } });
  },
});

/** Mounted at /api/v1/conversations/:id/messages/:messageId/reactions */
export function reactionsRouter(db: Db, hub?: RealtimeHub): Router {
  const r = Router({ mergeParams: true });
  const service = new ReactionsService(db, hub);

  r.use(requireAuth, reactionLimiter);

  r.put('/', validate({ params, body }), (req, res, next) => {
    service
      .react(req.user!.id, req.params.id as string, req.params.messageId as string, req.body.key)
      .then(() => res.status(204).end())
      .catch(next);
  });

  // No :key segment — one reaction per person, so there's only ever one to remove.
  r.delete('/', validate({ params }), (req, res, next) => {
    service
      .unreact(req.user!.id, req.params.id as string, req.params.messageId as string)
      .then(() => res.status(204).end())
      .catch(next);
  });

  return r;
}
