import type { Db } from '../../db/client.js';
import { isWithinQuietHours, nextQuietHoursEnd } from '../../lib/time.js';
import { QuietHoursRepo } from './quiet-hours.repo.js';
import type { QuietHoursInput } from './quiet-hours.schemas.js';

export class QuietHoursService {
  private readonly repo: QuietHoursRepo;
  constructor(db: Db) {
    this.repo = new QuietHoursRepo(db);
  }

  async get(userId: string): Promise<QuietHoursInput> {
    const r = await this.repo.getEffective(userId);
    return { enabled: r.enabled, startMinute: r.startMinute, endMinute: r.endMinute, timezone: r.timezone };
  }

  save(userId: string, input: QuietHoursInput) {
    return this.repo.upsert(userId, input);
  }

  /** ISO instant of the user's next quiet-hours end if they're quiet RIGHT NOW, else null. */
  async quietUntil(userId: string, now = new Date()): Promise<string | null> {
    const r = await this.repo.getEffective(userId);
    if (!r.enabled) return null;
    if (!isWithinQuietHours(now, r.startMinute, r.endMinute, r.timezone)) return null;
    const end = nextQuietHoursEnd(now, r.startMinute, r.endMinute, r.timezone);
    return end ? end.toISOString() : null;
  }
}
