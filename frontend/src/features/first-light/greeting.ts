import type { QuietHours } from '../quiet-hours/api.js';
import { isMorningArrival } from './morning.js';

/** A time-of-day (and quiet-hours) aware greeting for the First Light catch-up. */
export function greeting(name: string, quiet: QuietHours | undefined, now = new Date()): string {
  const first = name.trim().split(/\s+/)[0] || 'there';
  if (isMorningArrival(quiet, now)) return `Good morning, ${first}.`;
  const hour = now.getHours();
  if (hour >= 5 && hour < 12) return `Good morning, ${first}.`;
  if (hour >= 12 && hour < 18) return `Good afternoon, ${first}.`;
  return `Good evening, ${first}.`;
}

/** The calm subline describing what waited. */
export function waitedLine(totalUnread: number, conversationCount: number): string {
  if (totalUnread === 0) return 'You’re all caught up — enjoy the quiet.';
  const notes = totalUnread === 1 ? '1 note' : `${totalUnread} notes`;
  const where = conversationCount === 1 ? '1 conversation' : `${conversationCount} conversations`;
  return `${notes} waited quietly for you, across ${where}.`;
}
