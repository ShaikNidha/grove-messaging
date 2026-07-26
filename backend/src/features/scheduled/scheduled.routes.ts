import { Router } from 'express';
import type { Db } from '../../db/client.js';
import { requireAuth } from '../../middleware/require-auth.js';
import { validate } from '../../middleware/validate.js';
import type { MessagesService } from '../messages/messages.service.js';
import { ScheduledService } from './scheduled.service.js';
import {
  conversationIdParam,
  listQuerySchema,
  scheduleSchema,
  scheduledIdParam,
} from './scheduled.schemas.js';

/** Top-level: GET list, DELETE cancel. Mounted at /api/v1/scheduled-messages. */
export function scheduledRouter(db: Db, messages: MessagesService): Router {
  const r = Router();
  const service = new ScheduledService(db, messages);
  r.use(requireAuth);

  r.get('/', validate({ query: listQuerySchema }), (req, res, next) => {
    const { conversationId, status } = req.query as unknown as {
      conversationId?: string;
      status: 'pending' | 'sent' | 'canceled' | 'skipped' | 'failed';
    };
    service
      .list(req.user!.id, { conversationId, status })
      .then((scheduledMessages) => res.json({ scheduledMessages }))
      .catch(next);
  });

  r.delete('/:id', validate({ params: scheduledIdParam }), (req, res, next) => {
    service
      .cancel(req.user!.id, req.params.id as string)
      .then(() => res.status(204).end())
      .catch(next);
  });

  return r;
}

/** Nested creation: POST /api/v1/conversations/:id/scheduled-messages. */
export function conversationScheduledRouter(db: Db, messages: MessagesService): Router {
  const r = Router({ mergeParams: true });
  const service = new ScheduledService(db, messages);
  r.use(requireAuth);

  r.post('/', validate({ params: conversationIdParam, body: scheduleSchema }), (req, res, next) => {
    service
      .schedule(req.user!.id, req.params.id as string, req.body)
      .then((scheduledMessage) => res.status(201).json({ scheduledMessage }))
      .catch(next);
  });

  return r;
}
