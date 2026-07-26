import { useState } from 'react';
import { formatInstant } from './schedule-time.js';
import { useCancelScheduled, useScheduled } from './hooks.js';

/** The per-conversation "waiting to send" shelf, docked above the composer. All-olive, never gold. */
export function ScheduledShelf({ conversationId }: { conversationId: string }) {
  const { data: pending = [] } = useScheduled(conversationId);
  const cancel = useCancelScheduled(conversationId);
  const [open, setOpen] = useState(false);

  const items = pending.filter((p) => p.status === 'pending');
  if (items.length === 0) return null;

  const next = items[0];

  return (
    <div className="border-t border-cream-300 bg-olive-50 text-text-primary">
      <button
        className="w-full flex items-center gap-2 px-4 py-2 text-left"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
      >
        <span className="text-olive-600">🕑</span>
        <span className="text-sm text-text-secondary">
          {items.length} scheduled · next {next ? formatInstant(next.scheduledFor) : ''}
        </span>
        <span className="ml-auto text-text-muted">{open ? '▾' : '▸'}</span>
      </button>
      {open && (
        <ul className="px-4 pb-2 flex flex-col gap-1">
          {items.map((it) => (
            <li key={it.id} className="flex items-center gap-3 text-sm py-1">
              <span className="font-mono text-xs text-text-secondary whitespace-nowrap">
                {formatInstant(it.scheduledFor)}
              </span>
              <span className="text-text-muted truncate flex-1">{it.body}</span>
              <button
                className="text-danger text-xs hover:underline shrink-0"
                onClick={() => cancel.mutate(it.id)}
                disabled={cancel.isPending}
              >
                Cancel
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
