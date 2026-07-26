import { fileTypeFromBuffer } from 'file-type';

/**
 * Allowlist of content-verifiable MIME types (LOCKED_PLAN §B.9). Types without reliable
 * magic bytes (text/plain, csv, legacy .doc) are intentionally excluded.
 */
export const ALLOWED_MIME = new Set<string>([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document', // docx
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', // xlsx
  'application/vnd.openxmlformats-officedocument.presentationml.presentation', // pptx
  // Voice messages (M6a). NOTE: file-type reports an audio-only WebM container as video/webm —
  // we must accept it; the renderer keys off the derived isVoice rule, not MIME alone.
  'audio/webm',
  'video/webm',
  'audio/ogg',
  'audio/mp4',
  'audio/mpeg',
]);

/** True when an attachment should render as a voice message (has audio-ish MIME + a duration). */
export function isVoiceAttachment(mimeType: string, durationMs: number | null | undefined): boolean {
  if (durationMs == null) return false;
  return mimeType.startsWith('audio/') || mimeType === 'video/webm';
}

/**
 * Sniff the actual bytes; return the verified MIME only if it's in the allowlist.
 * The client-declared Content-Type is ignored for the decision.
 */
export async function verifyMime(buffer: Buffer): Promise<string | null> {
  const ft = await fileTypeFromBuffer(buffer);
  if (!ft) return null;
  // Office docs are zip-signed; file-type reports them precisely on modern versions.
  return ALLOWED_MIME.has(ft.mime) ? ft.mime : null;
}

/** Strip path separators and control chars; cap length. Display-only metadata. */
export function sanitizeFilename(name: string): string {
  const base = Array.from(name)
    .filter((ch) => ch >= ' ' && ch !== '/' && ch !== '\\')
    .join('')
    .trim();
  return (base || 'file').slice(0, 255);
}
