import { z } from 'zod';
import { config } from '../../config/env.js';
import { isValidIanaZone } from '../../lib/time.js';

export const scheduleSchema = z
  .object({
    body: z.string().trim().min(1).max(4000),
    scheduledFor: z.string().datetime({ offset: true }), // ISO-8601 with Z/offset — an absolute instant
    authorTz: z.string().max(64).refine(isValidIanaZone, 'invalid IANA timezone'),
    clientMsgId: z.string().uuid().optional(),
  })
  .superRefine((v, ctx) => {
    const t = Date.parse(v.scheduledFor);
    const now = Date.now();
    if (t <= now + 30_000) {
      ctx.addIssue({ code: 'custom', message: 'scheduledFor must be in the future', path: ['scheduledFor'] });
    } else if (t > now + config.SCHEDULE_MAX_DAYS * 86_400_000) {
      ctx.addIssue({ code: 'custom', message: 'scheduledFor is too far ahead', path: ['scheduledFor'] });
    }
  });
export type ScheduleInput = z.infer<typeof scheduleSchema>;

export const listQuerySchema = z.object({
  conversationId: z.string().uuid().optional(),
  status: z.enum(['pending', 'sent', 'canceled', 'skipped', 'failed']).default('pending'),
});

export const conversationIdParam = z.object({ id: z.string().uuid() });
export const scheduledIdParam = z.object({ id: z.string().uuid() });
