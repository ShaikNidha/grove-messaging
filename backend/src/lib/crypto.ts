import { createHash, randomBytes } from 'node:crypto';

/** A high-entropy opaque token (hex). Used for refresh tokens and invite tokens. */
export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('hex');
}

/** SHA-256 hex of an opaque token — what we store, never the token itself. */
export function sha256hex(input: string): string {
  return createHash('sha256').update(input).digest('hex');
}
