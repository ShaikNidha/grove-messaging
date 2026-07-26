import { useCallback, useRef, useState } from 'react';

const MIME_CANDIDATES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/ogg;codecs=opus',
  'audio/mp4',
];
const MAX_MS = 300_000; // 5:00 hard cap
const PEAK_COUNT = 64;

export function recordingSupported(): boolean {
  return typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
}

export interface RecordedClip {
  file: File;
  durationMs: number;
  waveform: number[];
}

export type RecorderState = 'idle' | 'recording' | 'preview' | 'error';

/** Tap-to-toggle voice recorder with live waveform peaks (one AnalyserNode powers viz + stored peaks). */
export function useRecorder() {
  const [state, setState] = useState<RecorderState>('idle');
  const [error, setError] = useState<string | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [livePeaks, setLivePeaks] = useState<number[]>([]);
  const [clip, setClip] = useState<RecordedClip | null>(null);

  const rec = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const audioCtx = useRef<AudioContext | null>(null);
  const raf = useRef<number | null>(null);
  const startedAt = useRef(0);
  const chunks = useRef<Blob[]>([]);
  const peaks = useRef<number[]>([]);
  const lastPeakAt = useRef(0);

  const cleanup = useCallback(() => {
    if (raf.current) cancelAnimationFrame(raf.current);
    raf.current = null;
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    if (audioCtx.current && audioCtx.current.state !== 'closed') void audioCtx.current.close();
    audioCtx.current = null;
    rec.current = null;
  }, []);

  const stop = useCallback(() => {
    if (rec.current && rec.current.state !== 'inactive') rec.current.stop();
  }, []);

  const start = useCallback(async () => {
    setError(null);
    try {
      const mediaStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      stream.current = mediaStream;
      const mimeType = MIME_CANDIDATES.find((t) => MediaRecorder.isTypeSupported(t));
      const mr = new MediaRecorder(mediaStream, mimeType ? { mimeType, audioBitsPerSecond: 32000 } : undefined);
      rec.current = mr;
      chunks.current = [];
      peaks.current = [];

      // Analyser for the live waveform + stored peaks (one source).
      const ctx = new AudioContext();
      audioCtx.current = ctx;
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      ctx.createMediaStreamSource(mediaStream).connect(analyser);
      const buf = new Uint8Array(analyser.fftSize);
      startedAt.current = performance.now();
      lastPeakAt.current = 0;

      const tick = () => {
        const now = performance.now();
        const el = now - startedAt.current;
        setElapsedMs(el);
        analyser.getByteTimeDomainData(buf);
        let peak = 0;
        for (const v of buf) peak = Math.max(peak, Math.abs(v - 128));
        const norm = Math.round((peak / 128) * 255);
        // sample at ~ MAX/PEAK cadence but keep a live scrolling view too
        if (now - lastPeakAt.current > MAX_MS / PEAK_COUNT || peaks.current.length === 0) {
          peaks.current.push(norm);
          lastPeakAt.current = now;
        }
        setLivePeaks((prev) => [...prev.slice(-(PEAK_COUNT - 1)), norm]);
        if (el >= MAX_MS) {
          stop();
          return;
        }
        raf.current = requestAnimationFrame(tick);
      };

      mr.ondataavailable = (e) => {
        if (e.data.size) chunks.current.push(e.data);
      };
      mr.onstop = () => {
        const durationMs = Math.round(performance.now() - startedAt.current);
        const type = mr.mimeType || 'audio/webm';
        const ext = type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm';
        const blob = new Blob(chunks.current, { type });
        cleanup();
        if (durationMs < 1000 || blob.size < 256) {
          setState('idle');
          setError('That was too short.');
          return;
        }
        const file = new File([blob], `voice-message.${ext}`, { type });
        // Downsample collected peaks to PEAK_COUNT for a stable stored waveform.
        const collected = peaks.current;
        const step = Math.max(1, Math.floor(collected.length / PEAK_COUNT));
        const wf: number[] = [];
        for (let i = 0; i < collected.length && wf.length < PEAK_COUNT; i += step) wf.push(collected[i]!);
        setClip({ file, durationMs, waveform: wf.length ? wf : [0] });
        setState('preview');
      };

      // Salvage if the mic is revoked mid-recording.
      mediaStream.getAudioTracks()[0]?.addEventListener('ended', () => stop());

      mr.start(1000);
      setElapsedMs(0);
      setLivePeaks([]);
      setState('recording');
      raf.current = requestAnimationFrame(tick);
    } catch (err) {
      cleanup();
      setState('error');
      const name = (err as DOMException)?.name;
      setError(
        name === 'NotAllowedError'
          ? 'Grove needs microphone access to record. Enable it in your browser settings.'
          : name === 'NotFoundError'
            ? 'No microphone found. Connect one and try again.'
            : name === 'NotReadableError'
              ? 'Your microphone is in use by another app.'
              : 'Could not start recording.',
      );
    }
  }, [cleanup, stop]);

  const reset = useCallback(() => {
    cleanup();
    chunks.current = [];
    peaks.current = [];
    setClip(null);
    setElapsedMs(0);
    setLivePeaks([]);
    setError(null);
    setState('idle');
  }, [cleanup]);

  return { state, error, elapsedMs, livePeaks, clip, start, stop, reset };
}
