import { api } from '../../lib/api-client.js';

export interface QuietHours {
  enabled: boolean;
  startMinute: number;
  endMinute: number;
  timezone: string;
}

export function getQuietHours(): Promise<QuietHours> {
  return api<{ quietHours: QuietHours }>('/me/quiet-hours').then((r) => r.quietHours);
}

export function saveQuietHours(input: QuietHours): Promise<QuietHours> {
  return api<{ quietHours: QuietHours }>('/me/quiet-hours', { method: 'PUT', body: input }).then((r) => r.quietHours);
}

export const minutesToHHMM = (m: number) =>
  `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
export const hhmmToMinutes = (s: string) => {
  const [h, m] = s.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};
