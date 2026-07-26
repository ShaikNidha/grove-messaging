import { describe, expect, it } from 'vitest';
import {
  isWithinQuietHours,
  localTimeToUtcInstant,
  nextQuietHoursEnd,
} from '../../src/lib/time.js';

const NY = 'America/New_York';
// A wrap window 18:00 → 09:00 local
const START = 18 * 60; // 1080
const END = 9 * 60; // 540

describe('isWithinQuietHours — wrap-midnight window 18:00→09:00 (NY)', () => {
  // 2026-07-20 is EDT (UTC-4). 23:30 local = 03:30Z next day.
  it('true at 23:30, true at 08:59, FALSE at 09:00 (half-open), false at 09:01', () => {
    expect(isWithinQuietHours(new Date('2026-07-21T03:30:00Z'), START, END, NY)).toBe(true); // 23:30 EDT
    expect(isWithinQuietHours(new Date('2026-07-20T12:59:00Z'), START, END, NY)).toBe(true); // 08:59 EDT
    expect(isWithinQuietHours(new Date('2026-07-20T13:00:00Z'), START, END, NY)).toBe(false); // 09:00 EDT — end exclusive
    expect(isWithinQuietHours(new Date('2026-07-20T13:01:00Z'), START, END, NY)).toBe(false); // 09:01 EDT
  });
  it('same-day window and disabled window', () => {
    expect(isWithinQuietHours(new Date('2026-07-20T18:00:00Z'), 9 * 60, 17 * 60, NY)).toBe(true); // 14:00 EDT ∈ [9,17)
    expect(isWithinQuietHours(new Date('2026-07-20T18:00:00Z'), 600, 600, NY)).toBe(false); // start==end disabled
  });
});

describe('localTimeToUtcInstant — DST', () => {
  it('spring-forward: 2026-03-08 09:00 NY resolves to 13:00Z (EDT), not 14:00Z', () => {
    const inst = localTimeToUtcInstant({ year: 2026, month: 3, day: 8, hour: 9, minute: 0 }, NY);
    expect(inst.toISOString()).toBe('2026-03-08T13:00:00.000Z');
  });
  it('spring-forward gap 02:30 (nonexistent) forward-shifts, does not throw', () => {
    const inst = localTimeToUtcInstant({ year: 2026, month: 3, day: 8, hour: 2, minute: 30 }, NY);
    expect(inst.getTime()).toBeGreaterThan(0); // resolved to a real instant
    expect(Number.isNaN(inst.getTime())).toBe(false);
  });
});

describe('nextQuietHoursEnd', () => {
  it('at 23:30 local rolls to tomorrow 09:00; at 03:00 local uses today 09:00', () => {
    const at2330 = new Date('2026-07-21T03:30:00Z'); // 23:30 EDT on the 20th
    const end1 = nextQuietHoursEnd(at2330, START, END, NY)!;
    expect(end1.toISOString()).toBe('2026-07-21T13:00:00.000Z'); // 09:00 EDT on the 21st

    const at0300 = new Date('2026-07-20T07:00:00Z'); // 03:00 EDT on the 20th
    const end2 = nextQuietHoursEnd(at0300, START, END, NY)!;
    expect(end2.toISOString()).toBe('2026-07-20T13:00:00.000Z'); // 09:00 EDT same day
  });
  it('fall-back day: from inside the repeated hour, end resolves to 09:00 EST (14:00Z)', () => {
    // 2026-11-01 fall-back. 01:30 local occurs twice; 05:30Z is the second (EST, UTC-5 → 00:30? ) — use 06:30Z = 01:30 EST.
    const at0130est = new Date('2026-11-01T06:30:00Z'); // 01:30 EST
    const end = nextQuietHoursEnd(at0130est, START, END, NY)!;
    expect(end.toISOString()).toBe('2026-11-01T14:00:00.000Z'); // 09:00 EST
  });
});
