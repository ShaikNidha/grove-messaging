import { eq, sql } from 'drizzle-orm';
import { loadEnv } from '../src/config/env.js';
import { createDb } from '../src/db/client.js';
import { users } from '../src/db/schema.js';
import { hashPassword } from '../src/lib/password.js';

/** Idempotently ensures the first admin exists, from SEED_ADMIN_* env. Safe to run repeatedly. */
async function seedAdmin(): Promise<void> {
  const config = loadEnv();
  if (!config.SEED_ADMIN_EMAIL || !config.SEED_ADMIN_PASSWORD || !config.SEED_ADMIN_NAME) {
    throw new Error('SEED_ADMIN_EMAIL, SEED_ADMIN_NAME, and SEED_ADMIN_PASSWORD must be set');
  }
  const { db, pool } = createDb(config);
  const email = config.SEED_ADMIN_EMAIL.toLowerCase();

  const existing = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(sql`lower(${users.email})`, email))
    .limit(1);

  if (existing[0]) {
    // eslint-disable-next-line no-console
    console.log(`Admin ${email} already exists — nothing to do.`);
  } else {
    const passwordHash = await hashPassword(config.SEED_ADMIN_PASSWORD);
    await db.insert(users).values({
      name: config.SEED_ADMIN_NAME,
      email: config.SEED_ADMIN_EMAIL,
      passwordHash,
      role: 'admin',
    });
    // eslint-disable-next-line no-console
    console.log(`Seeded admin ${email}.`);
  }
  await pool.end();
}

seedAdmin()
  .then(() => process.exit(0))
  .catch((err) => {
    // eslint-disable-next-line no-console
    console.error('Seed failed:', err);
    process.exit(1);
  });
