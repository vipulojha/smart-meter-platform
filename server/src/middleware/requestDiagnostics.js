import { randomUUID } from 'node:crypto';
import { logger } from '../utils/logger.js';

const validRequestId = /^[A-Za-z0-9._:-]{1,100}$/;

export function requestDiagnostics(req, res, next) {
  const suppliedRequestId = req.get('x-request-id');
  const requestId = validRequestId.test(suppliedRequestId || '') ? suppliedRequestId : randomUUID();
  const startedAt = process.hrtime.bigint();

  req.requestId = requestId;
  res.setHeader('X-Request-ID', requestId);

  res.once('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;
    const context = {
      requestId,
      method: req.method,
      route: req.path,
      statusCode: res.statusCode,
      durationMs: Math.round(durationMs * 100) / 100,
    };

    if (res.statusCode >= 400 && res.statusCode < 500) {
      logger.warn('Request completed with client error', context);
      return;
    }

    if (res.statusCode < 400) {
      logger.debug('Request completed', context);
    }
  });

  next();
}
