// Frontend scheduling helpers. The browser's own zone IS the user's zone, so we build local
// Date objects and serialize to a UTC ISO instant — tz-correct without extra libraries.

export function authorTz(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

export interface Preset {
  key: string;
  label: string;
  at: Date;
}

/** Day-aware presets computed from now, suppressing nonsensical ones. */
export function presets(now = new Date()): Preset[] {
  const out: Preset[] = [];
  const mk = (base: Date, h: number, m = 0) => {
    const d = new Date(base);
    d.setHours(h, m, 0, 0);
    return d;
  };

  // This evening 6pm — only if it's still before ~4pm
  if (now.getHours() < 16) out.push({ key: 'evening', label: 'This evening', at: mk(now, 18) });

  // Tomorrow morning 9am
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  out.push({ key: 'tomorrow', label: 'Tomorrow morning', at: mk(tomorrow, 9) });

  // Next Monday 9am (or "Monday morning")
  const monday = new Date(now);
  const daysUntilMon = ((1 - now.getDay() + 7) % 7) || 7; // always next Monday, never today
  monday.setDate(now.getDate() + daysUntilMon);
  out.push({ key: 'monday', label: 'Monday morning', at: mk(monday, 9) });

  return out.filter((p) => p.at.getTime() > now.getTime() + 60_000);
}

/** Build a local Date from a yyyy-mm-dd + HH:MM (both in the browser's local zone). */
export function localDateTime(dateStr: string, timeStr: string): Date | null {
  const [y, mo, da] = dateStr.split('-').map(Number);
  const [h, mi] = timeStr.split(':').map(Number);
  if ([y, mo, da, h, mi].some((n) => Number.isNaN(n))) return null;
  const d = new Date();
  d.setFullYear(y!, mo! - 1, da!);
  d.setHours(h!, mi!, 0, 0);
  return d;
}

const fmt = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
const fmtTime = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const tzAbbr = () => {
  const parts = new Intl.DateTimeFormat(undefined, { timeZoneName: 'short' }).formatToParts(new Date());
  return parts.find((p) => p.type === 'timeZoneName')?.value ?? '';
};

export function formatInstant(iso: string): string {
  const d = new Date(iso);
  return `${fmt.format(d)} · ${fmtTime.format(d)} ${tzAbbr()}`;
}

export function formatTimeShort(iso: string): string {
  return `${fmtTime.format(new Date(iso))}`;
}
