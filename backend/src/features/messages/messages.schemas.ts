import { z } from 'zod';

// A message must carry a non-empty body OR at least one file — enforced in the service,
// since files arrive as multipart parts (req.files), not in the Zod-validated body.
export const sendMessageSchema = z.object({
  body: z.string().trim().max(4000).optional(),
  clientMsgId: z.string().uuid().optional(),
  // Voice-message metadata (M6a): client-supplied, validated + clamped. Display-only.
  durationMs: z.coerce.number().int().positive().max(600_000).optional(),
  // JSON-encoded array of 0..128 ints in 0..255; parsed + re-validated in the service.
  waveform: z.string().max(2000).optional(),
});
export type SendMessageInput = z.infer<typeof sendMessageSchema>;

const waveformArray = z.array(z.number().int().min(0).max(255)).max(128);
/** Parse the client waveform JSON safely; return null on anything malformed. */
export function parseWaveform(raw: string | undefined): number[] | null {
  if (!raw) return null;
  try {
    const parsed = waveformArray.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export const markReadSchema = z.object({
  seq: z.coerce.number().int().min(0),
});

export const historyQuerySchema = z.object({
  before_seq: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(30),
});

export const backfillQuerySchema = z.object({
  after_seq: z.coerce.number().int().min(0),
  limit: z.coerce.number().int().min(1).max(200).default(200),
});
