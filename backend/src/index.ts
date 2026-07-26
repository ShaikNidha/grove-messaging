import { createServer } from 'node:http';
import { createApp } from './app.js';
import { loadEnv } from './config/env.js';
import { createDb } from './db/client.js';
import { MessagesService } from './features/messages/messages.service.js';
import { ScheduledService } from './features/scheduled/scheduled.service.js';
import { RealtimeHub } from './realtime/hub.js';
import { attachWsServer } from './realtime/ws-server.js';
import { startScheduler } from './scheduler/scheduler.js';
import { LocalDiskStorage } from './storage/local-disk-storage.js';

async function main(): Promise<void> {
  const config = loadEnv();
  const { db } = createDb(config);
  const hub = new RealtimeHub();
  const storage = new LocalDiskStorage(config.UPLOAD_DIR);
  const app = createApp({ config, db, hub, storage });
  const server = createServer(app);
  attachWsServer(server, hub);

  // M7: scheduled-message delivery ticker (in-process, single-node).
  const scheduled = new ScheduledService(db, new MessagesService(db, hub, storage));
  startScheduler(scheduled);

  server.listen(config.PORT, () => {
    console.log(`Grove backend listening on :${config.PORT} (${config.NODE_ENV})`);
  });
}

main().catch((err) => {
  console.error('Fatal boot error:', err);
  process.exit(1);
});
