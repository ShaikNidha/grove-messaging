import { randomUUID } from 'node:crypto';
import { pinoHttp } from 'pino-http';

/** Structured request logging with a request id; redacts sensitive fields. */
export const requestContext = pinoHttp({
  genReqId: (req, res) => {
    const id = randomUUID();
    res.setHeader('x-request-id', id);
    return id;
  },
  redact: {
    paths: ['req.headers.authorization', 'req.headers.cookie', 'req.body.password'],
    remove: true,
  },
  autoLogging: { ignore: (req) => req.url === '/health' || req.url === '/ready' },
});
