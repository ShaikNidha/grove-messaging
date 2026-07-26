import { Router } from 'express';
import type { Db } from '../../db/client.js';
import { requireAuth } from '../../middleware/require-auth.js';
import { validate } from '../../middleware/validate.js';
import { quietHoursSchema } from './quiet-hours.schemas.js';
import { QuietHoursService } from './quiet-hours.service.js';

export function quietHoursRouter(db: Db): Router {
  const r = Router();
  const service = new QuietHoursService(db);
  r.use(requireAuth);

  r.get('/', (req, res, next) => {
    service
      .get(req.user!.id)
      .then((qh) => res.json({ quietHours: qh }))
      .catch(next);
  });

  r.put('/', validate({ body: quietHoursSchema }), (req, res, next) => {
    service
      .save(req.user!.id, req.body)
      .then(() => service.get(req.user!.id))
      .then((qh) => res.json({ quietHours: qh }))
      .catch(next);
  });

  return r;
}
