import { Router } from 'express';
import multer from 'multer';
import type { Db } from '../../db/client.js';
import { config } from '../../config/env.js';
import { requireAuth } from '../../middleware/require-auth.js';
import { validate } from '../../middleware/validate.js';
import type { RealtimeHub } from '../../realtime/hub.js';
import type { StorageProvider } from '../../storage/storage.js';
import { reactionsRouter } from '../reactions/reactions.routes.js';
import {
  backfillQuerySchema,
  historyQuerySchema,
  markReadSchema,
  parseWaveform,
  sendMessageSchema,
} from './messages.schemas.js';
import { MessagesService, type UploadedFile } from './messages.service.js';

// Buffer to memory (bounded by the 20MB/5-file limits); magic-byte verified before storage.
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: config.MAX_ATTACHMENT_BYTES, files: 5 } });

export function messagesRouter(db: Db, hub?: RealtimeHub, storage?: StorageProvider): Router {
  const r = Router({ mergeParams: true });
  const service = new MessagesService(db, hub, storage);

  r.use(requireAuth);

  r.post('/', upload.array('files', 5), validate({ body: sendMessageSchema }), (req, res, next) => {
    const conversationId = req.params.id as string;
    const { body, clientMsgId, durationMs, waveform } = req.body as {
      body?: string;
      clientMsgId?: string;
      durationMs?: number;
      waveform?: string;
    };
    const files: UploadedFile[] = ((req.files as Express.Multer.File[] | undefined) ?? []).map((f) => ({
      buffer: f.buffer,
      originalname: f.originalname,
      size: f.size,
    }));
    const voiceMeta = { durationMs, waveformPeaks: parseWaveform(waveform) };
    service
      .send(req.user!.id, conversationId, body, files, clientMsgId, voiceMeta)
      .then((message) => res.status(201).json({ message: { ...message, clientMsgId } }))
      .catch(next);
  });

  r.get('/', validate({ query: historyQuerySchema }), (req, res, next) => {
    const conversationId = req.params.id as string;
    const { before_seq, limit } = req.query as unknown as { before_seq?: number; limit: number };
    service
      .history(req.user!.id, conversationId, limit, before_seq)
      .then((messages) => res.json({ messages }))
      .catch(next);
  });

  r.get('/backfill', validate({ query: backfillQuerySchema }), (req, res, next) => {
    const conversationId = req.params.id as string;
    const { after_seq, limit } = req.query as unknown as { after_seq: number; limit: number };
    service
      .backfill(req.user!.id, conversationId, after_seq, limit)
      .then((messages) => res.json({ messages }))
      .catch(next);
  });

  r.post('/read', validate({ body: markReadSchema }), (req, res, next) => {
    const conversationId = req.params.id as string;
    service
      .markRead(req.user!.id, conversationId, req.body.seq)
      .then(() => res.status(204).end())
      .catch(next);
  });

  // Registered AFTER the literal /backfill and /read routes: Express matches in
  // registration order, so parameterised paths must come last.
  r.use('/:messageId/reactions', reactionsRouter(db, hub));

  return r;
}
