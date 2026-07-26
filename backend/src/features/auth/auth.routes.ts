import { Router } from 'express';
import type { Db } from '../../db/client.js';
import { clearRefreshCookie, REFRESH_COOKIE, setRefreshCookie } from '../../lib/cookies.js';
import { UnauthorizedError } from '../../lib/errors.js';
import { requireAuth } from '../../middleware/require-auth.js';
import { requireAdmin } from '../../middleware/require-admin.js';
import { authRateLimiter } from '../../middleware/rate-limit.js';
import { validate } from '../../middleware/validate.js';
import { AuthService } from './auth.service.js';
import { inviteSchema, loginSchema, redeemSchema, registerSchema } from './auth.schemas.js';

export function authRouter(db: Db): Router {
  const r = Router();
  const service = new AuthService(db);
  const limiter = authRateLimiter();

  r.post('/register', limiter, validate({ body: registerSchema }), (req, res, next) => {
    service
      .register(req.body)
      .then(({ user, tokens }) => {
        setRefreshCookie(res, tokens.refreshToken);
        res.status(201).json({ user, accessToken: tokens.accessToken });
      })
      .catch(next);
  });

  r.post('/login', limiter, validate({ body: loginSchema }), (req, res, next) => {
    service
      .login(req.body)
      .then(({ user, tokens }) => {
        setRefreshCookie(res, tokens.refreshToken);
        res.status(200).json({ user, accessToken: tokens.accessToken });
      })
      .catch(next);
  });

  r.post('/refresh', limiter, (req, res, next) => {
    const presented = req.cookies?.[REFRESH_COOKIE] as string | undefined;
    service
      .refresh(presented)
      .then((tokens) => {
        setRefreshCookie(res, tokens.refreshToken);
        res.status(200).json({ accessToken: tokens.accessToken });
      })
      .catch(next);
  });

  r.post('/logout', (req, res, next) => {
    const presented = req.cookies?.[REFRESH_COOKIE] as string | undefined;
    service
      .logout(presented)
      .then(() => {
        clearRefreshCookie(res);
        res.status(204).end();
      })
      .catch(next);
  });

  r.get('/me', requireAuth, (req, res, next) => {
    service
      .me(req.user!.id)
      .then((user) => {
        if (!user) return next(new UnauthorizedError());
        res.json({ user });
      })
      .catch(next);
  });

  // Admin-only: invite another admin.
  r.post('/admin/invites', requireAuth, requireAdmin(db), validate({ body: inviteSchema }), (req, res, next) => {
    service
      .createAdminInvite(req.body)
      .then(({ user, token }) => {
        const link = `/redeem-invite?token=${token}`;
        res.status(201).json({ user, redeemUrl: link });
      })
      .catch(next);
  });

  // Public-with-token: redeem an admin invite.
  r.post('/admin/invites/redeem', validate({ body: redeemSchema }), (req, res, next) => {
    service
      .redeemInvite(req.body.token, req.body.password)
      .then(({ user, tokens }) => {
        setRefreshCookie(res, tokens.refreshToken);
        res.status(200).json({ user, accessToken: tokens.accessToken });
      })
      .catch(next);
  });

  return r;
}
