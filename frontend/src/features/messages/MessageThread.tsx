import { useEffect, useRef, useState } from 'react';
import type { PublicUser } from '../auth/api.js';
import { useConversation } from '../conversations/hooks.js';
import { isVoiceAttachment, type Attachment, type Message, type ReactionKey } from './api.js';
import { ReactionChips, ReactionTray } from './Reactions.js';
import { useReact } from './useReact.js';
import { attachmentUrl } from './attachment-url.js';
import { useMarkRead, useMessages, useSendMessage } from './hooks.js';
import { recordingSupported, useRecorder } from './useRecorder.js';
import { useMessageNav } from './useMessageNav.js';
import { VoicePlayer } from './VoicePlayer.js';
import { ScheduledShelf } from '../scheduled/ScheduledShelf.js';
import { useSchedule } from '../scheduled/hooks.js';
import { authorTz, formatInstant, localDateTime, presets } from '../scheduled/schedule-time.js';

function humanSize(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

function fmt(ms: number): string {
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function MessageThread(props: { conversationId: string; me: PublicUser }) {
  const { conversationId, me } = props;
  const { data: meta } = useConversation(conversationId);
  const { data: messages = [], isLoading } = useMessages(conversationId);
  const send = useSendMessage(conversationId, me.id, me.name);
  const markRead = useMarkRead(conversationId);
  const schedule = useSchedule(conversationId);
  const recorder = useRecorder();
  const nav = useMessageNav();
  const reactMutation = useReact(conversationId, me.name);

  function toggleReaction(m: Message, key: ReactionKey, remove: boolean) {
    if (m.pending) return; // no reacting to a message that hasn't landed yet
    reactMutation.mutate({ messageId: m.id, key, remove });
  }
  const [text, setText] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [scheduledAt, setScheduledAt] = useState<Date | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const canRecord = recordingSupported();

  function sendVoice() {
    if (!recorder.clip) return;
    send.mutate({
      body: '',
      clientMsgId: crypto.randomUUID(),
      files: [recorder.clip.file],
      voice: { durationMs: recorder.clip.durationMs, waveform: recorder.clip.waveform },
    });
    recorder.reset();
  }

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  // Mark-read on view: debounce, advance to the highest real seq seen.
  useEffect(() => {
    const real = messages.filter((m) => !m.pending);
    if (real.length === 0) return;
    const maxSeq = real.reduce((mx, m) => Math.max(mx, m.seq), 0);
    const t = setTimeout(() => markRead.mutate(maxSeq), 700);
    return () => clearTimeout(t);
  }, [conversationId, messages.length, messages, markRead]);

  const isBroadcast = meta?.type === 'broadcast';
  const canPost = !isBroadcast || me.role === 'admin';

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const body = text.trim();
    if (scheduledAt) {
      // Scheduled send is text-only (v1). Ignore any staged files.
      if (!body) return;
      schedule.mutate({ body, scheduledFor: scheduledAt.toISOString(), authorTz: authorTz() });
      setText('');
      setScheduledAt(null);
      return;
    }
    if (!body && files.length === 0) return;
    send.mutate({ body, clientMsgId: crypto.randomUUID(), files });
    setText('');
    setFiles([]);
    if (fileInput.current) fileInput.current.value = '';
  }

  // The server names a DM after the counterpart, so this is their name. Blank (not a placeholder)
  // until meta lands, so the header never flashes the wrong title and then swaps.
  const headerTitle = meta ? (meta.name ?? 'Direct message') : '';
  const headerSub =
    meta?.type === 'broadcast' ? 'Broadcast · read-only for members' : meta?.type === 'group' ? 'Group' : 'Direct message';

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-surface">
      <div className="px-5 h-14 flex items-center border-b border-border shrink-0">
        <div>
          <div className="font-display text-lg leading-tight">
            {meta?.type !== 'direct' && meta && <span className="text-text-muted">#</span>} {headerTitle}
            {isBroadcast && <span className="ml-1">📣</span>}
          </div>
          <div className="text-xs text-text-muted">{headerSub}</div>
        </div>
      </div>

      {/* P3: one tab stop into the log; arrow keys rove between messages. */}
      <div
        ref={nav.listRef}
        onKeyDown={nav.onKeyDown}
        role="log"
        aria-label="Messages"
        tabIndex={0}
        className="flex-1 overflow-auto p-5 flex flex-col gap-3 min-h-0"
      >
        {isLoading && <p className="text-text-muted text-sm">Loading…</p>}
        {!isLoading && messages.length === 0 && (
          <p className="text-text-muted text-sm m-auto font-display text-lg">
            {isBroadcast ? 'No announcements yet.' : 'Say hello — start the conversation.'}
          </p>
        )}
        {messages.map((m) =>
          isBroadcast ? (
            <Letterhead key={m.id} m={m} onToggle={(k, rm) => toggleReaction(m, k, rm)} />
          ) : (
            <Bubble
              key={m.id}
              m={m}
              mine={m.senderId === me.id}
              onToggle={(k, rm) => toggleReaction(m, k, rm)}
            />
          ),
        )}
        <div ref={bottomRef} />
      </div>

      <ScheduledShelf conversationId={conversationId} />

      {meta?.type === 'direct' && meta.counterpartQuietUntil && (
        <div
          role="status"
          className="flex items-center gap-2 px-4 py-2 bg-olive-50 border-t border-cream-300 text-sm text-text-secondary"
        >
          <span>🌙</span>
          <span>
            They’re in focus until {formatInstant(meta.counterpartQuietUntil)}. Your message waits quietly if you send now.
          </span>
          <button
            className="ml-auto text-olive-700 underline underline-offset-2 shrink-0"
            onClick={() => {
              setScheduledAt(new Date(meta.counterpartQuietUntil!));
              setPickerOpen(false);
            }}
          >
            Schedule for then
          </button>
        </div>
      )}

      {!canPost ? (
        <div className="p-3 border-t border-border text-center text-sm text-text-muted">
          Only admins can post in this broadcast channel.
        </div>
      ) : recorder.state === 'recording' ? (
        <div className="p-3 border-t border-border flex items-center gap-3">
          <button type="button" className="text-danger text-sm" onClick={recorder.reset} aria-label="Cancel recording">
            Cancel
          </button>
          <span className="w-2.5 h-2.5 rounded-full bg-danger animate-pulse" aria-hidden />
          <span className="font-mono text-sm text-text-secondary tabular-nums">{fmt(recorder.elapsedMs)}</span>
          <div className="flex-1 flex items-end gap-[2px] h-6" aria-hidden>
            {recorder.livePeaks.map((p, i) => (
              <span key={i} className="flex-1 rounded-sm bg-olive-500" style={{ height: `${Math.max(10, (p / 255) * 100)}%` }} />
            ))}
          </div>
          <button type="button" className="btn-gold" onClick={recorder.stop}>
            Stop
          </button>
        </div>
      ) : recorder.state === 'preview' && recorder.clip ? (
        <div className="p-3 border-t border-border flex items-center gap-3">
          <button type="button" className="text-text-muted hover:text-text-secondary text-sm" onClick={recorder.reset}>
            Re-record
          </button>
          <div className="flex-1">
            <VoicePlayer
              a={{
                id: `tmp-preview`,
                originalFileName: recorder.clip.file.name,
                mimeType: recorder.clip.file.type,
                sizeBytes: recorder.clip.file.size,
                durationMs: recorder.clip.durationMs,
                waveformPeaks: recorder.clip.waveform,
              }}
            />
          </div>
          <button type="button" className="btn-gold" onClick={sendVoice}>
            Send
          </button>
        </div>
      ) : (
        <form onSubmit={submit} className="p-3 border-t border-border flex flex-col gap-2 relative">
          {recorder.error && <p className="text-xs text-danger">{recorder.error}</p>}
          {scheduledAt && (
            <div className="flex">
              <span className="text-xs bg-cream-200 border border-dashed border-border-strong rounded px-2 py-1 font-mono text-text-secondary">
                🕑 {formatInstant(scheduledAt.toISOString())}
                <button type="button" className="ml-2 text-danger" onClick={() => setScheduledAt(null)}>
                  ✕
                </button>
              </span>
            </div>
          )}
          {pickerOpen && (
            <SchedulePicker
              onPick={(d) => {
                setScheduledAt(d);
                setPickerOpen(false);
              }}
              onClose={() => setPickerOpen(false)}
            />
          )}
          {files.length > 0 && !scheduledAt && (
            <div className="flex flex-wrap gap-2">
              {files.map((f, i) => (
                <span key={i} className="text-xs bg-cream-200 border border-cream-400 rounded px-2 py-1">
                  📎 {f.name} · {humanSize(f.size)}
                  <button type="button" className="ml-1 text-danger" onClick={() => setFiles(files.filter((_, j) => j !== i))}>
                    ✕
                  </button>
                </span>
              ))}
            </div>
          )}
          <div className="flex gap-2.5 items-center">
            <button
              type="button"
              className="text-text-muted hover:text-text-secondary text-xl px-1"
              title="Attach files"
              onClick={() => fileInput.current?.click()}
            >
              ＋
            </button>
            <input
              ref={fileInput}
              type="file"
              multiple
              className="hidden"
              accept="image/png,image/jpeg,image/gif,image/webp,application/pdf,.docx,.xlsx,.pptx"
              onChange={(e) => setFiles([...files, ...Array.from(e.target.files ?? [])].slice(0, 5))}
            />
            <input
              className="flex-1 bg-bg border border-border-strong rounded-md px-3 py-2.5 text-sm text-text-primary"
              placeholder={isBroadcast ? 'Post an announcement…' : 'Write a message…  ⏎ to send'}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
            {canRecord && !scheduledAt && (
              <button
                type="button"
                className="text-olive-600 hover:bg-olive-100 rounded-full w-9 h-9 grid place-items-center text-lg"
                title="Record voice message"
                aria-label="Record voice message"
                onClick={recorder.start}
              >
                🎤
              </button>
            )}
            <button
              type="button"
              className={`rounded-full w-9 h-9 grid place-items-center ${
                scheduledAt ? 'text-gold-700 bg-olive-100' : 'text-olive-600 hover:bg-olive-100'
              }`}
              title="Send later"
              aria-label="Send later"
              aria-haspopup="dialog"
              aria-expanded={pickerOpen}
              onClick={() => setPickerOpen((v) => !v)}
            >
              🕑
            </button>
            <button
              type="submit"
              className="btn-gold"
              disabled={scheduledAt ? !text.trim() : !text.trim() && files.length === 0}
            >
              {scheduledAt ? 'Schedule' : isBroadcast ? 'Announce' : 'Send'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

function AttachmentView({ a }: { a: Attachment }) {
  if (isVoiceAttachment(a)) return <VoicePlayer a={a} />;
  const isImage = a.mimeType.startsWith('image/');
  const isOptimistic = a.id.startsWith('tmp-');
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    if (isOptimistic || !isImage) return;
    let active = true;
    attachmentUrl(a.id).then((u) => active && setUrl(u)).catch(() => {});
    return () => {
      active = false;
    };
  }, [a.id, isImage, isOptimistic]);

  async function download() {
    const u = await attachmentUrl(a.id);
    const link = document.createElement('a');
    link.href = u;
    link.download = a.originalFileName;
    link.click();
  }

  if (isImage) {
    return (
      <div className="mt-1 rounded-md overflow-hidden border border-border max-w-[280px]">
        {url ? (
          <img src={url} alt={a.originalFileName} loading="lazy" decoding="async" className="block max-w-full h-auto" />
        ) : (
          <div className="h-32 bg-cream-200 grid place-items-center text-xs text-text-muted">{a.originalFileName}</div>
        )}
      </div>
    );
  }
  return (
    <button
      type="button"
      onClick={download}
      disabled={isOptimistic}
      className="mt-1 flex items-center gap-2 text-left bg-surface border border-border rounded-md px-3 py-2 hover:bg-cream-100"
    >
      <span className="text-lg">📎</span>
      <span>
        <span className="block text-sm text-text-primary">{a.originalFileName}</span>
        <span className="block text-xs text-text-muted">{humanSize(a.sizeBytes)} · download</span>
      </span>
    </button>
  );
}

function SchedulePicker({ onPick, onClose }: { onPick: (d: Date) => void; onClose: () => void }) {
  const [custom, setCustom] = useState(false);
  const [day, setDay] = useState('');
  const [time, setTime] = useState('09:00');
  const options = presets();

  const customDate = custom && day ? localDateTime(day, time) : null;
  const customValid = customDate && customDate.getTime() > Date.now() + 60_000;

  return (
    <div
      role="dialog"
      aria-label="Send later"
      className="absolute bottom-full left-3 mb-2 w-80 bg-surface-raised border border-border rounded-lg shadow-e2 p-2 z-10"
    >
      <div className="font-display text-lg px-2 py-1">Send later</div>
      {!custom &&
        options.map((p) => (
          <button
            key={p.key}
            type="button"
            className="w-full flex items-center justify-between px-3 py-2 rounded hover:bg-olive-50 text-sm"
            onClick={() => onPick(p.at)}
          >
            <span className="text-text-primary">{p.label}</span>
            <span className="font-mono text-xs text-text-muted">{formatInstant(p.at.toISOString())}</span>
          </button>
        ))}
      {!custom ? (
        <button
          type="button"
          className="w-full text-left px-3 py-2 rounded hover:bg-olive-50 text-sm text-text-secondary"
          onClick={() => setCustom(true)}
        >
          Pick a time…
        </button>
      ) : (
        <div className="px-2 py-1 flex flex-col gap-2">
          <div className="flex gap-2">
            <input
              type="date"
              value={day}
              onChange={(e) => setDay(e.target.value)}
              className="flex-1 bg-bg border border-border-strong rounded-md px-2 py-1.5 text-sm"
            />
            <input
              type="time"
              value={time}
              onChange={(e) => setTime(e.target.value)}
              className="bg-bg border border-border-strong rounded-md px-2 py-1.5 text-sm"
            />
          </div>
          {customDate && !customValid && <p className="text-xs text-danger">Pick a time that’s still ahead.</p>}
          <button className="btn-gold text-sm" disabled={!customValid} onClick={() => customDate && onPick(customDate)}>
            Schedule
          </button>
        </div>
      )}
      <button type="button" className="w-full text-center text-xs text-text-muted py-1" onClick={onClose}>
        Cancel
      </button>
    </div>
  );
}

function Bubble({
  m,
  mine,
  onToggle,
}: {
  m: Message;
  mine: boolean;
  onToggle: (key: ReactionKey, remove: boolean) => void;
}) {
  const [trayOpen, setTrayOpen] = useState(false);
  const myReaction = m.reactions.find((r) => r.reactedByMe)?.key ?? null;

  return (
    // P3: focusable target for roving navigation + a stable hook for jump-to-message.
    // The gutter rule: the bubble is capped at 74%, so actions sit in the free margin —
    // Grove never covers what you said.
    <div
      data-msg-id={m.id}
      role="article"
      tabIndex={-1}
      className={`group flex items-start gap-1.5 max-w-[74%] ${mine ? 'self-end flex-row' : 'self-start flex-row-reverse'}`}
    >
      <div className="relative shrink-0 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity mt-1">
        <button
          type="button"
          aria-label="React"
          aria-haspopup="dialog"
          aria-expanded={trayOpen}
          onClick={() => setTrayOpen((v) => !v)}
          className="w-8 h-8 grid place-items-center rounded-full text-olive-600 hover:bg-olive-100"
        >
          🙂
        </button>
        {trayOpen && (
          <ReactionTray
            mine={myReaction}
            onPick={(k) => {
              onToggle(k, myReaction === k);
              setTrayOpen(false);
            }}
            onClose={() => setTrayOpen(false)}
          />
        )}
      </div>

      <div className="min-w-0">
        <div
          className={`px-3 py-2 rounded-md text-sm leading-relaxed ${
            mine
              ? 'bg-cream-200 border border-cream-400 rounded-br-[5px]'
              : 'bg-surface-raised border border-border rounded-bl-[5px]'
          } ${m.pending ? 'opacity-60' : ''}`}
        >
          {!mine && <span className="block text-[11px] font-bold text-text-muted mb-0.5">{m.senderName}</span>}
          {m.body && <span className="text-text-primary whitespace-pre-wrap break-words">{m.body}</span>}
          {m.attachments.map((a) => (
            <AttachmentView key={a.id} a={a} />
          ))}
          {m.failed && <span className="block text-[11px] text-danger mt-1">Not delivered — tap to retry</span>}
        </div>
        <ReactionChips reactions={m.reactions} onToggle={onToggle} align={mine ? 'end' : 'start'} />
      </div>
    </div>
  );
}

function Letterhead({ m, onToggle }: { m: Message; onToggle: (key: ReactionKey, remove: boolean) => void }) {
  const [trayOpen, setTrayOpen] = useState(false);
  const myReaction = m.reactions.find((r) => r.reactedByMe)?.key ?? null;
  return (
    <div
      data-msg-id={m.id}
      role="article"
      tabIndex={-1}
      className={`group self-stretch rounded-lg overflow-hidden border border-border-strong bg-surface-raised shadow-e1 ${m.pending ? 'opacity-60' : ''}`}
    >
      <div className="h-[5px] bg-gradient-to-r from-olive-600 to-olive-700" />
      <div className="p-4">
        <div className="flex items-center gap-2.5 mb-1">
          <span className="w-7 h-7 rounded-full grid place-items-center bg-gradient-to-b from-gold-400 to-gold-600 shadow-gold text-olive-950 text-sm">
            📣
          </span>
          <span className="text-[11px] text-text-muted">
            Announcement from
            <b className="block text-xs text-text-secondary">{m.senderName}</b>
          </span>
        </div>
        {m.body && <p className="text-text-primary text-[15px] leading-relaxed whitespace-pre-wrap break-words">{m.body}</p>}
        {m.attachments.map((a) => (
          <AttachmentView key={a.id} a={a} />
        ))}
        {/* The signature line: acknowledgments gather at the foot of the letter, on the rule. */}
        <div className="mt-3 flex items-center justify-between gap-3 border-t border-border pt-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <ReactionChips reactions={m.reactions} onToggle={onToggle} />
            <div className="relative opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity">
              <button
                type="button"
                aria-label="React"
                aria-haspopup="dialog"
                aria-expanded={trayOpen}
                onClick={() => setTrayOpen((v) => !v)}
                className="w-7 h-7 grid place-items-center rounded-full text-olive-600 hover:bg-olive-100 text-sm"
              >
                🙂
              </button>
              {trayOpen && (
                <ReactionTray
                  mine={myReaction}
                  onPick={(k) => {
                    onToggle(k, myReaction === k);
                    setTrayOpen(false);
                  }}
                  onClose={() => setTrayOpen(false)}
                />
              )}
            </div>
          </div>
          <span className="text-[11px] text-text-muted font-mono whitespace-nowrap">
            Delivered quietly · {new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
          </span>
        </div>
      </div>
    </div>
  );
}
