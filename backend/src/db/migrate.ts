import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { loadEnv } from '../config/env.js';
import { createDb } from './client.js';

/**
 * Applies all pending migrations from ./drizzle. Run by the container entrypoint
 * (migrate-then-start) and by the integration-test harness.
 */
export async function runMigrations(): Promise<void> {
  const config = loadEnv();
  const { db, pool } = createDb(config);
  await migrate(db, { migrationsFolder: './drizzle' });
  await pool.end();
}

// Allow `tsx src/db/migrate.ts` to run it directly.
const invokedDirectly = process.argv[1]?.endsWith('migrate.ts') || process.argv[1]?.endsWith('migrate.js');
if (invokedDirectly) {
  runMigrations()
    .then(() => {
      console.log('Migrations applied.');
      process.exit(0);
    })
    .catch((err) => {
      console.error('Migration failed:', err);
      process.exit(1);
    });
}
