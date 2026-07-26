import rateLimit from 'express-rate-limit';
import { config } from '../config/env.js';

/** Rate limiter for auth endpoints (login/register/refresh), IP-keyed. In-memory (single-process pilot). */
export function authRateLimiter() {
  return rateLimit({
    windowMs: config.AUTH_RATE_LIMIT_WINDOW_MS,
    max: config.AUTH_RATE_LIMIT_MAX,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json({
        error: { code: 'RATE_LIMITED', message: 'Too many attempts, please try again later' },
      });
    },
  });
}
