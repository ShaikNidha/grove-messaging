import { eq } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import { quietHours, type QuietHoursRow } from '../../db/schema.js';
import type { QuietHoursInput } from './quiet-hours.schemas.js';

const DEFAULTS = { enabled: false, startMinute: 1320, endMinute: 420, timezone: 'UTC' };

export class QuietHoursRepo {
  constructor(private readonly db: Db) {}

  async get(userId: string): Promise<QuietHoursRow | null> {
    const rows = await this.db.select().from(quietHours).where(eq(quietHours.userId, userId)).limit(1);
    return rows[0] ?? null;
  }

  /** Effective settings (defaults if unset). */
  async getEffective(userId: string) {
    return (await this.get(userId)) ?? { userId, updatedAt: new Date(), ...DEFAULTS };
  }

  async upsert(userId: string, input: QuietHoursInput): Promise<void> {
    await this.db
      .insert(quietHours)
      .values({ userId, ...input, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: quietHours.userId,
        set: { ...input, updatedAt: new Date() },
      });
  }
}
