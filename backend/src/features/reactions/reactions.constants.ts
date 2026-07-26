/**
 * The curated six. Stored as stable short KEYS, never the emoji glyph —
 * `❤` vs `❤️` (variation selector) and skin-tone modifiers are different strings
 * that render identically, so glyph-keying would slip past the unique index and
 * produce duplicate chips. Keys also keep emoji out of URLs.
 *
 * Six speech acts, not six approvals: acknowledge · agree/done · on it · thanks ·
 * celebrate · unclear. Order is FIXED forever — never frequency-sorted.
 */
export const REACTION_KEYS = ['up', 'check', 'eyes', 'thanks', 'celebrate', 'question'] as const;
export type ReactionKey = (typeof REACTION_KEYS)[number];

export const REACTION_GLYPH: Record<ReactionKey, string> = {
  up: '👍',
  check: '✅',
  eyes: '👀',
  thanks: '🙏',
  celebrate: '🎉',
  question: '❓',
};

/** Accessible names — a screen reader must never read a chip as "thumbs up sign, three". */
export const REACTION_NAME: Record<ReactionKey, string> = {
  up: 'Acknowledged',
  check: 'Agreed',
  eyes: 'Looking',
  thanks: 'Thanks',
  celebrate: 'Celebrating',
  question: 'Question',
};

export function isReactionKey(v: unknown): v is ReactionKey {
  return typeof v === 'string' && (REACTION_KEYS as readonly string[]).includes(v);
}
