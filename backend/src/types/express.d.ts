import type { UserRole } from '../lib/jwt.js';

declare global {
  namespace Express {
    interface Request {
      user?: { id: string; role: UserRole };
      requestId?: string;
    }
  }
}

export {};
