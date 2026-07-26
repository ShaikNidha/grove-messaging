import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { sql } from 'drizzle-orm';
import type { Config } from './config/env.js';
import type { Db } from './db/client.js';
import { attachmentsRouter } from './features/attachments/attachments.routes.js';
import { authRouter } from './features/auth/auth.routes.js';
import { conversationsRouter } from './features/conversations/conversations.routes.js';
import { MessagesService } from './features/messages/messages.service.js';
import { quietHoursRouter } from './features/quiet-hours/quiet-hours.routes.js';
import { conversationScheduledRouter, scheduledRouter } from './features/scheduled/scheduled.routes.js';
import { usersRouter } from './features/users/users.routes.js';
import { errorHandler, notFoundHandler } from './middleware/error.js';
import { requestContext } from './middleware/request-context.js';
import type { RealtimeHub } from './realtime/hub.js';
import type { StorageProvider } from './storage/storage.js';

export interface AppDeps {
  config: Config;
  db: Db;
  hub?: RealtimeHub;
  storage?: StorageProvider;
}

export function createApp({ config, db, hub, storage }: AppDeps): Express {
  const app = express();

  app.use(requestContext);
  app.use(helmet());
  app.use(cors({ origin: config.CORS_ORIGIN, credentials: true }));
  app.use(cookieParser());
  app.use(express.json({ limit: '64kb' }));

  // Ops endpoints (unversioned, unauthenticated).
  app.get('/health', (_req, res) => res.json({ status: 'ok' }));
  app.get('/ready', (_req, res, next) => {
    db.execute(sql`select 1`)
      .then(() => res.json({ status: 'ready' }))
      .catch(() => next());
  });

  // API v1
  const messagesService = new MessagesService(db, hub, storage);

  app.use('/api/v1/auth', authRouter(db));
  app.use('/api/v1/users', usersRouter(db));
  app.use('/api/v1/conversations', conversationsRouter(db, hub, storage));
  app.use('/api/v1/conversations/:id/scheduled-messages', conversationScheduledRouter(db, messagesService));
  app.use('/api/v1/scheduled-messages', scheduledRouter(db, messagesService));
  app.use('/api/v1/me/quiet-hours', quietHoursRouter(db));
  if (storage) app.use('/api/v1/attachments', attachmentsRouter(db, storage));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
