import { useState } from 'react';
import type { PublicUser } from '../auth/api.js';
import { searchUsers, type FoundUser } from '../users/api.js';
import { conversationPreview, type ConversationRow } from './api.js';
import { useConversations, useCreateChannel, useCreateDirect, useSetPinned } from './hooks.js';

function initials(name: string | null): string {
  if (!name) return '?';
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase() || '?';
}

// Deterministic olive-band tint (the "one grove, not a rainbow" rule).
function avatarColor(seed: string): string {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return `hsl(${60 + (h % 30)} 22% 42%)`;
}

type Compose = null | 'direct' | 'group' | 'broadcast';

export function ConversationSidebar(props: {
  me: PublicUser;
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const { data: conversations = [] } = useConversations();
  const [compose, setCompose] = useState<Compose>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [rowMenu, setRowMenu] = useState<string | null>(null);
  const setPinned = useSetPinned();

  // The server already returns pinned-first; split for the section labels.
  const pinned = conversations.filter((c) => c.pinnedAt !== null);
  const rest = conversations.filter((c) => c.pinnedAt === null);

  const renderRow = (c: ConversationRow) => {
    const unread = c.unreadCount > 0;
    const active = c.id === props.selectedId;
    const isChannel = c.type !== 'direct';
    const isPinned = c.pinnedAt !== null;
    const openMenu = rowMenu === c.id;
    return (
      // P1: a wrapper, not a button — row actions must be SIBLINGS of the row button
      // (nesting a control inside a <button> is invalid HTML and unreachable by AT).
      <div
        key={c.id}
        className="relative group"
        onContextMenu={(e) => {
          e.preventDefault();
          setRowMenu(openMenu ? null : c.id);
        }}
      >
        <button
          onClick={() => props.onSelect(c.id)}
          className={`w-full relative grid grid-cols-[38px_1fr_auto] gap-2.5 items-center text-left px-3 py-2 rounded-md transition-colors ${
            active ? 'bg-white/15' : 'hover:bg-white/10'
          }`}
        >
          {unread && <span className="absolute left-0.5 top-2 bottom-2 w-[3px] rounded bg-gold-500" aria-hidden />}
          <span
            className="w-[38px] h-[38px] rounded-full grid place-items-center text-sm font-semibold text-cream-50"
            style={{ background: avatarColor(c.otherUserId ?? c.id) }}
          >
            {isChannel ? <span className="opacity-80">#</span> : initials(c.title)}
          </span>
          <span className="min-w-0">
            <span className={`block truncate text-sm ${unread ? 'font-bold' : 'font-medium'}`}>
              {c.title ?? 'Conversation'}
              {c.type === 'broadcast' && <span className="ml-1 opacity-70">📣</span>}
            </span>
            <span className="block truncate text-xs text-cream-50/70">{conversationPreview(c)}</span>
          </span>
          {unread && (
            <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-gold-600 text-olive-950 text-xs font-bold grid place-items-center font-mono group-hover:invisible">
              {c.unreadCount}
            </span>
          )}
        </button>

        {/* Sibling of the row button — reachable, valid, and scales to future row actions. */}
        <button
          aria-label="Conversation options"
          aria-haspopup="menu"
          aria-expanded={openMenu}
          onClick={() => setRowMenu(openMenu ? null : c.id)}
          className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 grid place-items-center rounded-full text-cream-50/70 hover:bg-white/15 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity"
        >
          ⋯
        </button>
        {openMenu && (
          <div
            role="menu"
            className="absolute right-2 top-full z-20 bg-surface-raised text-text-primary rounded-md shadow-e2 py-1 w-40"
          >
            <MenuItem
              label={isPinned ? 'Unpin' : 'Pin to top'}
              onClick={() => {
                setPinned.mutate({ id: c.id, pinned: !isPinned });
                setRowMenu(null);
              }}
            />
          </div>
        )}
      </div>
    );
  };

  return (
    <aside className="w-72 flex flex-col bg-gradient-to-b from-olive-600 to-olive-700 text-cream-50 min-h-0">
      <div className="px-4 h-14 flex items-center justify-between border-b border-gold-500/35 relative">
        <span className="font-display text-lg">Messages</span>
        <button
          className="rounded-full bg-white/10 hover:bg-white/20 border border-cream-50/20 w-7 h-7 grid place-items-center text-lg leading-none"
          title="New conversation"
          onClick={() => setMenuOpen((v) => !v)}
        >
          +
        </button>
        {menuOpen && (
          <div className="absolute right-3 top-12 z-10 bg-surface-raised text-text-primary rounded-md shadow-e2 py-1 w-44">
            <MenuItem label="New direct message" onClick={() => { setCompose('direct'); setMenuOpen(false); }} />
            <MenuItem label="New group" onClick={() => { setCompose('group'); setMenuOpen(false); }} />
            {props.me.role === 'admin' && (
              <MenuItem label="New broadcast" onClick={() => { setCompose('broadcast'); setMenuOpen(false); }} />
            )}
          </div>
        )}
      </div>

      {compose && <ComposePanel kind={compose} onClose={() => setCompose(null)} onOpened={props.onSelect} />}

      <div className="flex-1 overflow-auto p-2 flex flex-col gap-0.5 min-h-0">
        {conversations.length === 0 && (
          <p className="text-cream-50/70 text-sm px-3 py-4">No conversations yet. Tap + to start one.</p>
        )}
        {/* Pinned first, under a quiet caps label reusing First Light's section treatment so
            the sidebar and the morning letter speak one sectioning language. Headers only
            appear when pins exist — never an empty labelled section. */}
        {pinned.length > 0 && (
          <>
            <div className="px-3 pt-2 pb-1 text-[11px] font-semibold tracking-[.14em] uppercase text-cream-50/70">
              Pinned
            </div>
            {pinned.map((c) => renderRow(c))}
            <div className="border-b border-cream-50/15 mb-1 mt-1" />
            <div className="px-3 pb-1 text-[11px] font-semibold tracking-[.14em] uppercase text-cream-50/70">
              Recent
            </div>
          </>
        )}
        {rest.map((c) => renderRow(c))}
      </div>
    </aside>
  );
}

function MenuItem(props: { label: string; onClick: () => void }) {
  return (
    <button className="w-full text-left px-3 py-2 text-sm hover:bg-olive-50" onClick={props.onClick}>
      {props.label}
    </button>
  );
}

function ComposePanel(props: { kind: 'direct' | 'group' | 'broadcast'; onClose: () => void; onOpened: (id: string) => void }) {
  const { kind } = props;
  const isChannel = kind !== 'direct';
  const [q, setQ] = useState('');
  const [results, setResults] = useState<FoundUser[]>([]);
  const [picked, setPicked] = useState<FoundUser[]>([]);
  const [name, setName] = useState('');
  const createDirect = useCreateDirect();
  const createChannel = useCreateChannel();

  async function onChange(value: string) {
    setQ(value);
    setResults(await searchUsers(value));
  }

  function toggle(u: FoundUser) {
    if (kind === 'direct') {
      createDirect.mutateAsync(u.id).then((id) => {
        props.onOpened(id);
        props.onClose();
      });
      return;
    }
    setPicked((prev) => (prev.some((p) => p.id === u.id) ? prev.filter((p) => p.id !== u.id) : [...prev, u]));
  }

  async function createNow() {
    if (!name.trim() || picked.length === 0) return;
    const id = await createChannel.mutateAsync({ kind: kind as 'group' | 'broadcast', name: name.trim(), memberIds: picked.map((p) => p.id) });
    props.onOpened(id);
    props.onClose();
  }

  return (
    <div className="mx-2 mt-2 mb-1 rounded-md bg-surface-raised text-text-primary p-2 shadow-e2">
      <div className="text-xs font-semibold text-text-muted px-1 pb-1 uppercase tracking-wide">
        {kind === 'direct' ? 'New direct message' : kind === 'group' ? 'New group' : 'New broadcast'}
      </div>
      {isChannel && (
        <input
          className="w-full mb-1 bg-bg border border-border-strong rounded-md px-3 py-2 text-sm"
          placeholder={kind === 'group' ? 'Group name' : 'Broadcast name'}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      )}
      {isChannel && picked.length > 0 && (
        <div className="flex flex-wrap gap-1 mb-1">
          {picked.map((p) => (
            <span key={p.id} className="text-xs bg-olive-100 text-olive-700 rounded-full px-2 py-0.5">
              {p.name} ×
            </span>
          ))}
        </div>
      )}
      <input
        autoFocus
        className="w-full bg-bg border border-border-strong rounded-md px-3 py-2 text-sm"
        placeholder="Search people…"
        value={q}
        onChange={(e) => onChange(e.target.value)}
      />
      <div className="mt-1 max-h-44 overflow-auto">
        {results.map((u) => {
          const on = picked.some((p) => p.id === u.id);
          return (
            <button
              key={u.id}
              className={`w-full text-left px-3 py-2 rounded text-sm hover:bg-olive-50 ${on ? 'bg-olive-100' : ''}`}
              onClick={() => toggle(u)}
            >
              <span className="font-medium">{u.name}</span> {on && <span className="text-gold-700">✓</span>}
              <span className="block text-xs text-text-muted">{u.email}</span>
            </button>
          );
        })}
      </div>
      {isChannel && (
        <button className="btn-gold w-full mt-2 text-sm" disabled={!name.trim() || picked.length === 0} onClick={createNow}>
          Create {kind}
        </button>
      )}
    </div>
  );
}
