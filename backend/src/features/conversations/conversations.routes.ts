import { Router } from 'express';
import type { Db } from '../../db/client.js';
import { requireAuth } from '../../middleware/require-auth.js';
import { validate } from '../../middleware/validate.js';
import type { RealtimeHub } from '../../realtime/hub.js';
import type { StorageProvider } from '../../storage/storage.js';
import { messagesRouter } from '../messages/messages.routes.js';
import {
  addMembersSchema,
  conversationIdParams,
  createBroadcastSchema,
  createDirectSchema,
  createGroupSchema,
  memberParams,
  renameSchema,
} from './conversations.schemas.js';
import { ConversationsService } from './conversations.service.js';

export function conversationsRouter(db: Db, hub?: RealtimeHub, storage?: StorageProvider): Router {
  const r = Router();
  const service = new ConversationsService(db, hub, storage);

  r.use(requireAuth);

  // Messages live under their conversation.
  r.use('/:id/messages', messagesRouter(db, hub, storage));

  r.post('/direct', validate({ body: createDirectSchema }), (req, res, next) => {
    service
      .createDirect(req.user!.id, req.body.userId)
      .then(({ id, created }) => res.status(created ? 201 : 200).json({ conversationId: id }))
      .catch(next);
  });

  r.post('/group', validate({ body: createGroupSchema }), (req, res, next) => {
    service
      .createGroup(req.user!.id, req.body.name, req.body.memberIds)
      .then((id) => res.status(201).json({ conversationId: id }))
      .catch(next);
  });

  r.post('/broadcast', validate({ body: createBroadcastSchema }), (req, res, next) => {
    service
      .createBroadcast(req.user!.id, req.user!.role, req.body.name, req.body.memberIds)
      .then((id) => res.status(201).json({ conversationId: id }))
      .catch(next);
  });

  r.get('/', (req, res, next) => {
    service
      .list(req.user!.id)
      .then((conversations) => res.json({ conversations }))
      .catch(next);
  });

  r.get('/:id', validate({ params: conversationIdParams }), (req, res, next) => {
    service
      .get(req.user!.id, req.params.id as string)
      .then((conversation) => res.json({ conversation }))
      .catch(next);
  });

  // Per-user pin to the top of MY sidebar. Idempotent both ways.
  r.put('/:id/pin', validate({ params: conversationIdParams }), (req, res, next) => {
    service
      .setPinned(req.user!.id, req.params.id as string, true)
      .then(() => res.status(204).end())
      .catch(next);
  });

  r.delete('/:id/pin', validate({ params: conversationIdParams }), (req, res, next) => {
    service
      .setPinned(req.user!.id, req.params.id as string, false)
      .then(() => res.status(204).end())
      .catch(next);
  });

  r.patch('/:id', validate({ params: conversationIdParams, body: renameSchema }), (req, res, next) => {
    service
      .rename(req.user!.id, req.params.id as string, req.body.name)
      .then(() => res.status(204).end())
      .catch(next);
  });

  r.delete('/:id', validate({ params: conversationIdParams }), (req, res, next) => {
    service
      .remove(req.user!.id, req.params.id as string)
      .then(() => res.status(204).end())
      .catch(next);
  });

  r.post('/:id/members', validate({ params: conversationIdParams, body: addMembersSchema }), (req, res, next) => {
    service
      .addMembers(req.user!.id, req.params.id as string, req.body.userIds)
      .then(() => res.status(204).end())
      .catch(next);
  });

  r.delete('/:id/members/:userId', validate({ params: memberParams }), (req, res, next) => {
    service
      .removeMember(req.user!.id, req.params.id as string, req.params.userId as string)
      .then(() => res.status(204).end())
      .catch(next);
  });

  return r;
}
