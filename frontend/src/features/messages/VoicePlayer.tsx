import { useEffect, useRef, useState } from 'react';
import type { Attachment } from './api.js';
import { attachmentUrl } from './attachment-url.js';

function fmt(ms: number): string {
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

const SPEEDS = [1, 1.5, 2] as const;

/** Custom olive/gold voice-message player (LOCKED_PLAN §A.5 + M6a). Played portion = gold, rest = olive. */
export function VoicePlayer({ a }: { a: Attachment }) {
  const isOptimistic = a.id.startsWith('tmp-');
  const peaks = a.waveformPeaks && a.waveformPeaks.length ? a.waveformPeaks : [40, 80, 60, 100, 70, 50, 90, 60];
  const durationMs = a.durationMs ?? 0;

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [posMs, setPosMs] = useState(0);
  const [speedIdx, setSpeedIdx] = useState(0);

  useEffect(() => {
    if (isOptimistic) return;
    let active = true;
    attachmentUrl(a.id)
      .then((u) => active && setUrl(u))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [a.id, isOptimistic]);

  function toggle() {
    const el = audioRef.current;
    if (!el) return;
    if (playing) el.pause();
    else void el.play();
  }
  function cycleSpeed() {
    const next = (speedIdx + 1) % SPEEDS.length;
    setSpeedIdx(next);
    if (audioRef.current) audioRef.current.playbackRate = SPEEDS[next]!;
  }
  function seekToFraction(frac: number) {
    const el = audioRef.current;
    if (!el || !el.duration || !isFinite(el.duration)) return;
    el.currentTime = Math.max(0, Math.min(1, frac)) * el.duration;
  }

  const total = audioRef.current?.duration && isFinite(audioRef.current.duration)
    ? audioRef.current.duration * 1000
    : durationMs;
  const progress = total > 0 ? Math.min(1, posMs / total) : 0;
  const playedBars = Math.round(progress * peaks.length);

  return (
    <div className="voice-player mt-1 flex items-center gap-2.5 bg-surface border border-border rounded-md px-3 py-2 max-w-[280px]">
      <button
        type="button"
        onClick={toggle}
        disabled={isOptimistic}
        aria-label={playing ? 'Pause voice message' : 'Play voice message'}
        className="w-8 h-8 shrink-0 grid place-items-center rounded-full text-olive-600 hover:bg-olive-100 disabled:opacity-50"
      >
        {playing ? '⏸' : '▶'}
      </button>

      <div
        role="slider"
        aria-label="Seek"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(progress * 100)}
        aria-valuetext={`${fmt(posMs)} of ${fmt(total)}`}
        tabIndex={0}
        className="flex-1 flex items-end gap-[2px] h-8 cursor-pointer outline-none"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          seekToFraction((e.clientX - r.left) / r.width);
        }}
        onKeyDown={(e) => {
          const el = audioRef.current;
          if (!el) return;
          if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); toggle(); }
          else if (e.key === 'ArrowRight') el.currentTime = Math.min(el.duration || 0, el.currentTime + 5);
          else if (e.key === 'ArrowLeft') el.currentTime = Math.max(0, el.currentTime - 5);
        }}
      >
        {peaks.map((p, i) => (
          <span
            key={i}
            className="flex-1 rounded-sm"
            style={{
              height: `${Math.max(12, (p / 255) * 100)}%`,
              background: i < playedBars ? 'var(--accent)' : 'var(--olive-300, #B0BA88)',
            }}
          />
        ))}
      </div>

      <span className="text-xs font-mono text-text-muted tabular-nums shrink-0">
        {fmt(posMs > 0 ? posMs : durationMs)}
      </span>
      <button
        type="button"
        onClick={cycleSpeed}
        className="text-[11px] font-mono text-text-muted hover:text-text-secondary shrink-0"
        aria-label="Playback speed"
      >
        {SPEEDS[speedIdx]}×
      </button>

      {url && (
        <audio
          ref={audioRef}
          src={url}
          preload="metadata"
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => { setPlaying(false); setPosMs(0); }}
          onTimeUpdate={(e) => setPosMs(e.currentTarget.currentTime * 1000)}
        />
      )}
    </div>
  );
}
