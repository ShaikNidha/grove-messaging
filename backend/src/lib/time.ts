/**
 * Zone-correct time helpers using only Intl (Node 20 ships full-ICU). No moment/luxon.
 *
 * Two invariants (M7 plan §0, §3):
 *  - instant → wall-clock is TOTAL and DST-safe (every real instant has one local time).
 *  - wall-clock → instant is where DST gap/overlap must be handled — done via a two-pass
 *    offset refinement below.
 * Quiet-hours windows are half-open [startMin, endMin), minute granularity.
 */

export interface WallClock {
  year: number;
  month: number; // 1-12
  day: number;
  hour: number;
  minute: number;
  second?: number;
}

/** Offset of `tz` at `instant`, in ms: (wall-clock-read-as-UTC) - actualUTC. NY summer → -14_400_000. */
export function getTzOffsetMs(instant: Date, tz: string): number {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const map: Record<string, number> = {};
  for (const p of dtf.formatToParts(instant)) {
    if (p.type !== 'literal') map[p.type] = Number(p.value);
  }
  const asUTC = Date.UTC(map.year!, map.month! - 1, map.day!, map.hour! % 24, map.minute!, map.second!);
  return asUTC - instant.getTime();
}

/** Local minutes-of-day (0..1439) the wall clock in `tz` shows at `instant`. */
export function localMinutesOfDay(instant: Date, tz: string): number {
  const d = new Date(instant.getTime() + getTzOffsetMs(instant, tz));
  return d.getUTCHours() * 60 + d.getUTCMinutes();
}

/** Local calendar date (in `tz`) at `instant`. */
export function localDateParts(instant: Date, tz: string): { year: number; month: number; day: number } {
  const d = new Date(instant.getTime() + getTzOffsetMs(instant, tz));
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
}

/**
 * Wall-clock in `tz` → the UTC instant it denotes.
 * DST gap (nonexistent time): forward-shifts into valid time. Overlap: first (earlier) occurrence.
 */
export function localTimeToUtcInstant(wall: WallClock, tz: string): Date {
  const asUTC = Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second ?? 0);
  let offset = getTzOffsetMs(new Date(asUTC), tz);
  let instant = asUTC - offset;
  offset = getTzOffsetMs(new Date(instant), tz); // refine across a possible DST boundary
  instant = asUTC - offset;
  return new Date(instant);
}

/** True iff the wall clock in `tz` at `nowUtc` is inside the half-open window [startMin, endMin). */
export function isWithinQuietHours(nowUtc: Date, startMin: number, endMin: number, tz: string): boolean {
  if (startMin === endMin) return false; // zero-length = disabled
  const m = localMinutesOfDay(nowUtc, tz);
  return startMin < endMin ? m >= startMin && m < endMin : m >= startMin || m < endMin;
}

/**
 * The next instant ≥ nowUtc when the window ENDS (local clock next reads endMin).
 * Correct across midnight + DST. Returns null if disabled. Call when isWithinQuietHours === true.
 */
export function nextQuietHoursEnd(nowUtc: Date, startMin: number, endMin: number, tz: string): Date | null {
  if (startMin === endMin) return null;
  const eh = Math.floor(endMin / 60);
  const em = endMin % 60;
  const today = localDateParts(nowUtc, tz);
  let end = localTimeToUtcInstant({ year: today.year, month: today.month, day: today.day, hour: eh, minute: em }, tz);
  if (end.getTime() <= nowUtc.getTime()) {
    const next = new Date(Date.UTC(today.year, today.month - 1, today.day + 1)); // rollover-safe
    end = localTimeToUtcInstant(
      { year: next.getUTCFullYear(), month: next.getUTCMonth() + 1, day: next.getUTCDate(), hour: eh, minute: em },
      tz,
    );
  }
  return end;
}

/** Whether a string is a valid IANA timezone (for Zod validation). */
export function isValidIanaZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}
