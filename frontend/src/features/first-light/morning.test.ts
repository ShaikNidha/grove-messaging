import { describe, expect, it } from 'vitest';
import { isMorningArrival, morningEpochKey } from './morning.js';
import { greeting, waitedLine } from './greeting.js';

const quiet = (endMinute: number, timezone = 'America/New_York') => ({
  enabled: true,
  startMinute: 22 * 60,
  endMinute,
  timezone,
});

describe('isMorningArrival — quiet-hours aware', () => {
  // Window ends 07:00 NY. The grace window is 2h, so 07:00–09:00 local is "morning".
  it('is true just after the quiet window ends, and false well before/after', () => {
    const q = quiet(7 * 60);
    // 2026-07-20 is EDT (UTC-4): 07:05 local = 11:05Z
    expect(isMorningArrival(q, new Date('2026-07-20T11:05:00Z'))).toBe(true);
    // 08:55 local = 12:55Z — still inside the 2h grace
    expect(isMorningArrival(q, new Date('2026-07-20T12:55:00Z'))).toBe(true);
    // 09:30 local = 13:30Z — grace elapsed
    expect(isMorningArrival(q, new Date('2026-07-20T13:30:00Z'))).toBe(false);
    // 06:30 local = 10:30Z — still inside quiet hours, hasn't ended yet
    expect(isMorningArrival(q, new Date('2026-07-20T10:30:00Z'))).toBe(false);
  });

  it('respects the user’s timezone, not the machine’s', () => {
    // Same instant, two users. 11:05Z is 07:05 in NY but 21:05 in Sydney.
    const instant = new Date('2026-07-20T11:05:00Z');
    expect(isMorningArrival(quiet(7 * 60, 'America/New_York'), instant)).toBe(true);
    expect(isMorningArrival(quiet(7 * 60, 'Australia/Sydney'), instant)).toBe(false);
  });

  it('falls back to civil morning [05:00,11:00) when quiet hours are off', () => {
    const off = { enabled: false, startMinute: 0, endMinute: 0, timezone: 'UTC' };
    const at = (h: number) => {
      const d = new Date();
      d.setHours(h, 0, 0, 0);
      return d;
    };
    expect(isMorningArrival(off, at(8))).toBe(true);
    expect(isMorningArrival(off, at(4))).toBe(false);
    expect(isMorningArrival(off, at(15))).toBe(false);
  });

  it('handles a quiet window ending after midnight (wrap) without breaking', () => {
    const q = quiet(1 * 60); // ends 01:00 local
    // 01:30 NY = 05:30Z — inside grace
    expect(isMorningArrival(q, new Date('2026-07-20T05:30:00Z'))).toBe(true);
    // 23:00 NY = 03:00Z next day — not within 2h AFTER a 01:00 end
    expect(isMorningArrival(q, new Date('2026-07-21T03:00:00Z'))).toBe(false);
  });
});

describe('morningEpochKey — the once-per-morning gate', () => {
  it('is stable within a local day and changes across it', () => {
    const q = quiet(7 * 60);
    const morning = new Date('2026-07-20T11:05:00Z'); // 07:05 NY
    const evening = new Date('2026-07-20T23:00:00Z'); // 19:00 NY, same local day
    const nextDay = new Date('2026-07-21T11:05:00Z'); // 07:05 NY next day
    expect(morningEpochKey(q, morning)).toBe(morningEpochKey(q, evening));
    expect(morningEpochKey(q, nextDay)).not.toBe(morningEpochKey(q, morning));
  });

  it('uses the user’s zone, so a UTC-day rollover does not split their morning', () => {
    // 02:00Z on the 21st is still the 20th in NY (22:00 EDT).
    const q = quiet(7 * 60);
    const lateNY = new Date('2026-07-21T02:00:00Z');
    const earlierSameNYDay = new Date('2026-07-20T18:00:00Z'); // 14:00 EDT on the 20th
    expect(morningEpochKey(q, lateNY)).toBe(morningEpochKey(q, earlierSameNYDay));
  });
});

describe('greeting + waitedLine copy', () => {
  it('greets by first name and adapts to time of day', () => {
    const q = quiet(7 * 60);
    expect(greeting('Maya Brenner', q, new Date('2026-07-20T11:05:00Z'))).toBe('Good morning, Maya.');
    const off = { enabled: false, startMinute: 0, endMinute: 0, timezone: 'UTC' };
    const at = (h: number) => {
      const d = new Date();
      d.setHours(h, 0, 0, 0);
      return d;
    };
    expect(greeting('Sam', off, at(14))).toBe('Good afternoon, Sam.');
    expect(greeting('Sam', off, at(21))).toBe('Good evening, Sam.');
  });

  it('falls back gracefully on an empty name', () => {
    const off = { enabled: false, startMinute: 0, endMinute: 0, timezone: 'UTC' };
    expect(greeting('   ', off, new Date())).toContain('there');
  });

  it('waitedLine pluralises and never shames on zero', () => {
    expect(waitedLine(0, 0)).toBe('You’re all caught up — enjoy the quiet.');
    expect(waitedLine(1, 1)).toBe('1 note waited quietly for you, across 1 conversation.');
    expect(waitedLine(7, 3)).toBe('7 notes waited quietly for you, across 3 conversations.');
  });
});
