import bcrypt from 'bcrypt';
import { config } from '../config/env.js';

/** bcrypt caps input at 72 bytes; Zod enforces password length <= 72 so there is no silent truncation. */
export function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, config.BCRYPT_COST);
}

export function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}
