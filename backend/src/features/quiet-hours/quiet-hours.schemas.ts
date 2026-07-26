import { z } from 'zod';
import { isValidIanaZone } from '../../lib/time.js';

export const quietHoursSchema = z
  .object({
    enabled: z.boolean(),
    startMinute: z.number().int().min(0).max(1439),
    endMinute: z.number().int().min(0).max(1439),
    timezone: z.string().max(64).refine(isValidIanaZone, 'invalid IANA timezone'),
  })
  .refine((v) => !v.enabled || v.startMinute !== v.endMinute, {
    message: 'start and end must differ when enabled',
    path: ['endMinute'],
  });
export type QuietHoursInput = z.infer<typeof quietHoursSchema>;
