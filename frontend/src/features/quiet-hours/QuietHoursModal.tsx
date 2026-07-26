import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { getQuietHours, hhmmToMinutes, minutesToHHMM, saveQuietHours, type QuietHours } from './api.js';

export function QuietHoursModal({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const { data } = useQuery<QuietHours>({ queryKey: ['quiet-hours'], queryFn: getQuietHours });
  const [form, setForm] = useState<QuietHours | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (data && !form) setForm(data);
  }, [data, form]);

  if (!form) return null;

  const overnight = form.startMinute > form.endMinute;
  const equalWhenOn = form.enabled && form.startMinute === form.endMinute;

  async function save() {
    if (!form) return;
    setBusy(true);
    setError(null);
    try {
      await saveQuietHours(form);
      await qc.invalidateQueries({ queryKey: ['quiet-hours'] });
      onClose();
    } catch {
      setError('Couldn’t save your quiet hours — try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center px-4" style={{ background: 'rgba(35,43,22,.55)' }}>
      <div className="w-full max-w-md bg-surface-raised rounded-lg shadow-e2 p-6">
        <h2 className="font-display text-2xl mb-1">Quiet hours</h2>
        <p className="text-sm text-text-secondary mb-5">
          Set the hours you’d like to step back. We’ll hold your notifications until you return — nothing is lost, and
          nothing pings.
        </p>

        <label className="flex items-center justify-between py-2">
          <span className="text-sm text-text-primary">Turn on quiet hours</span>
          <input
            type="checkbox"
            checked={form.enabled}
            onChange={(e) => setForm({ ...form, enabled: e.target.checked })}
            className="w-5 h-5 accent-olive-600"
          />
        </label>

        <div className="grid grid-cols-2 gap-3 mt-2">
          <label className="flex flex-col gap-1">
            <span className="text-xs text-text-secondary">From</span>
            <input
              type="time"
              value={minutesToHHMM(form.startMinute)}
              onChange={(e) => setForm({ ...form, startMinute: hhmmToMinutes(e.target.value) })}
              className="bg-bg border border-border-strong rounded-md px-3 py-2 text-sm"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs text-text-secondary">To</span>
            <input
              type="time"
              value={minutesToHHMM(form.endMinute)}
              onChange={(e) => setForm({ ...form, endMinute: hhmmToMinutes(e.target.value) })}
              className="bg-bg border border-border-strong rounded-md px-3 py-2 text-sm"
            />
          </label>
        </div>
        {overnight && <p className="text-xs text-text-muted mt-1">Overnight — ends the next morning.</p>}

        <label className="flex flex-col gap-1 mt-3">
          <span className="text-xs text-text-secondary">Time zone</span>
          <input
            value={form.timezone}
            onChange={(e) => setForm({ ...form, timezone: e.target.value })}
            className="bg-bg border border-border-strong rounded-md px-3 py-2 text-sm font-mono"
          />
        </label>

        <p className="text-xs text-text-muted mt-4">
          Messages still arrive during quiet hours — only your notifications rest. You can send anytime.
        </p>
        {equalWhenOn && <p className="text-xs text-danger mt-2">Choose a start and end that differ.</p>}
        {error && <p className="text-xs text-danger mt-2">{error}</p>}

        <div className="flex justify-end gap-2 mt-5">
          <button
            className="rounded-md border border-border-strong px-4 py-2 text-sm text-text-secondary hover:bg-olive-50"
            onClick={onClose}
          >
            Cancel
          </button>
          <button className="btn-gold" onClick={save} disabled={busy || equalWhenOn}>
            {busy ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  );
}
