import type { QuietHours } from '../quiet-hours/api.js';

const GRACE_MIN = 120; // "just woke up" window after quiet-hours end

function localMinutesInTz(now: Date, tz: string): number {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(now);
    const h = Number(parts.find((p) => p.type === 'hour')?.value ?? 0) % 24;
    const m = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
    return h * 60 + m;
  } catch {
    return now.getHours() * 60 + now.getMinutes();
  }
}

function localDateInTz(now: Date, tz: string): string {
  try {
    // en-CA gives YYYY-MM-DD
    return new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

const browserTz = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

/** Is this a "morning arrival" — the moment First Light should greet you? */
export function isMorningArrival(quiet: QuietHours | undefined, now = new Date()): boolean {
  if (quiet?.enabled) {
    const m = localMinutesInTz(now, quiet.timezone);
    const sinceEnd = (m - quiet.endMinute + 1440) % 1440;
    return sinceEnd < GRACE_MIN;
  }
  const hour = now.getHours();
  return hour >= 5 && hour < 11;
}

/** A once-per-day key for the current morning (in the user's quiet zone, or browser-local). */
export function morningEpochKey(quiet: QuietHours | undefined, now = new Date()): string {
  const tz = quiet?.enabled ? quiet.timezone : browserTz();
  return localDateInTz(now, tz);
}
