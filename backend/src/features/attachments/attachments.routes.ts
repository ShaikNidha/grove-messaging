import { Router } from 'express';
import { z } from 'zod';
import type { Db } from '../../db/client.js';
import { requireAuth } from '../../middleware/require-auth.js';
import { validate } from '../../middleware/validate.js';
import type { StorageProvider } from '../../storage/storage.js';
import { AttachmentsService } from './attachments.service.js';

const idParams = z.object({ id: z.string().uuid() });

export function attachmentsRouter(db: Db, storage: StorageProvider): Router {
  const r = Router();
  const service = new AttachmentsService(db, storage);

  r.get('/:id', requireAuth, validate({ params: idParams }), (req, res, next) => {
    service
      .download(req.user!.id, req.params.id as string)
      .then(({ stream, mimeType, originalFileName, sizeBytes }) => {
        res.setHeader('Content-Type', mimeType);
        res.setHeader('Content-Length', String(sizeBytes));
        res.setHeader('X-Content-Type-Options', 'nosniff');
        const safe = originalFileName.replace(/"/g, '');
        res.setHeader('Content-Disposition', `attachment; filename="${safe}"`);
        stream.on('error', () => res.destroy());
        stream.pipe(res);
      })
      .catch(next);
  });

  return r;
}
