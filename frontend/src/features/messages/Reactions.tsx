import { useEffect, useRef, useState } from 'react';
import { REACTION_GLYPH, REACTION_KEYS, REACTION_NAME, type Reaction, type ReactionKey } from './api.js';

/** Names + count as one accessible string — serves the aria-label AND the hover popover. */
function describe(r: Reaction): string {
  const names = r.reactedBy.filter((n) => n);
  const mine = r.reactedByMe;
  const shown = names.slice(0, 3).join(', ');
  const extra = r.count - Math.min(names.length, 3);
  const who = [shown, extra > 0 ? `${extra} ${extra === 1 ? 'other' : 'others'}` : '']
    .filter(Boolean)
    .join(' and ');
  const tail = mine ? 'Press to remove yours.' : 'Press to add yours.';
  return `${REACTION_NAME[r.key]} — ${who || r.count}. ${tail}`;
}

/**
 * A reaction chip. My state is carried by a border + count weight + aria-pressed —
 * NOT by fill: olive-100 vs cream-200 differ ~2% in luminance and are identical
 * under deuteranopia (the same "borders are load-bearing" rule as DM bubbles).
 * Never gold: reactions must not multiply Grove's one accent.
 */
function Chip({ r, onToggle }: { r: Reaction; onToggle: () => void }) {
  const [showWho, setShowWho] = useState(false);
  const label = describe(r);
  return (
    <span className="relative inline-flex">
      <button
        type="button"
        aria-pressed={r.reactedByMe}
        aria-label={label}
        onClick={onToggle}
        onMouseEnter={() => setShowWho(true)}
        onMouseLeave={() => setShowWho(false)}
        onFocus={() => setShowWho(true)}
        onBlur={() => setShowWho(false)}
        className={`inline-flex items-center gap-1.5 h-6 px-2 rounded-full transition-colors ${
          r.reactedByMe
            ? 'bg-olive-100 border border-border-strong'
            : 'bg-surface-raised border border-border hover:bg-olive-50'
        }`}
      >
        <span className="text-[14px] leading-none" aria-hidden>
          {r.emoji}
        </span>
        <span
          className={`font-mono text-xs tabular-nums ${
            r.reactedByMe ? 'text-text-secondary font-semibold' : 'text-text-muted'
          }`}
        >
          {r.count}
        </span>
      </button>
      {showWho && r.reactedBy.length > 0 && (
        <span
          role="tooltip"
          className="absolute bottom-full left-0 mb-1 z-20 whitespace-nowrap bg-surface-raised border border-border rounded-md shadow-e2 px-2 py-1 text-xs text-text-secondary"
        >
          {r.reactedBy.slice(0, 4).join(', ')}
          {r.count > Math.min(r.reactedBy.length, 4) && ` +${r.count - Math.min(r.reactedBy.length, 4)} more`}
        </span>
      )}
    </span>
  );
}

export function ReactionChips({
  reactions,
  onToggle,
  align,
}: {
  reactions: Reaction[];
  onToggle: (key: ReactionKey, remove: boolean) => void;
  align?: 'start' | 'end';
}) {
  if (reactions.length === 0) return null; // zero count → zero pixels
  return (
    <div className={`flex flex-wrap gap-1 mt-1 ${align === 'end' ? 'justify-end' : ''}`}>
      {reactions.map((r) => (
        <Chip key={r.key} r={r} onToggle={() => onToggle(r.key, r.reactedByMe)} />
      ))}
    </div>
  );
}

/** The curated tray: one row of six, no search, no labels — the accessible name carries meaning. */
export function ReactionTray({
  mine,
  onPick,
  onClose,
}: {
  mine: ReactionKey | null;
  onPick: (key: ReactionKey) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const first = ref.current?.querySelector<HTMLElement>('button');
    first?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  function onKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    const btns = Array.from(ref.current?.querySelectorAll<HTMLElement>('button') ?? []);
    const i = btns.findIndex((b) => b === document.activeElement);
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft' || e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      const next =
        e.key === 'Home' ? 0 : e.key === 'End' ? btns.length - 1 : e.key === 'ArrowRight' ? i + 1 : i - 1;
      btns[Math.max(0, Math.min(btns.length - 1, next))]?.focus();
    }
  }

  return (
    <div
      ref={ref}
      role="dialog"
      aria-label="React"
      onKeyDown={onKeyDown}
      className="absolute bottom-full mb-1 z-20 flex gap-0.5 bg-surface-raised border border-border rounded-lg shadow-e2 p-1.5"
    >
      {REACTION_KEYS.map((k) => (
        <button
          key={k}
          type="button"
          aria-pressed={mine === k}
          aria-label={REACTION_NAME[k]}
          title={REACTION_NAME[k]}
          onClick={() => onPick(k)}
          className={`w-9 h-9 grid place-items-center rounded-md text-[18px] hover:bg-olive-100 ${
            mine === k ? 'bg-olive-100' : ''
          }`}
        >
          <span aria-hidden>{REACTION_GLYPH[k]}</span>
        </button>
      ))}
    </div>
  );
}
