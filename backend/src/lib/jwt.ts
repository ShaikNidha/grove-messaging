import jwt from 'jsonwebtoken';
import { config } from '../config/env.js';

export type UserRole = 'user' | 'admin';

export interface AccessClaims {
  sub: string; // user id
  role: UserRole;
}

export function signAccessToken(claims: AccessClaims): string {
  return jwt.sign(claims, config.JWT_ACCESS_SECRET, {
    expiresIn: config.JWT_ACCESS_TTL_SECONDS,
  });
}

/** Throws (jwt.JsonWebTokenError / TokenExpiredError) if invalid or expired. */
export function verifyAccessToken(token: string): AccessClaims {
  const decoded = jwt.verify(token, config.JWT_ACCESS_SECRET);
  if (typeof decoded === 'string') throw new jwt.JsonWebTokenError('unexpected token payload');
  const { sub, role } = decoded as jwt.JwtPayload & Partial<AccessClaims>;
  if (typeof sub !== 'string' || (role !== 'user' && role !== 'admin')) {
    throw new jwt.JsonWebTokenError('malformed claims');
  }
  return { sub, role };
}
