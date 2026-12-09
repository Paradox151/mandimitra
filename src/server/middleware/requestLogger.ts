import type { RequestHandler } from 'express';
import type { Logger } from '../logger.js';

/**
 * Creates middleware that logs HTTP request completion with method, path, status and duration.
 */
export function createRequestLogger(logger: Logger): RequestHandler {
  return (req, res, next) => {
    const startNs = process.hrtime.bigint();
    res.on('finish', () => {
      const durationMs = Number(process.hrtime.bigint() - startNs) / 1_000_000;
      logger.info('http_request', {
        method: req.method,
        path: req.originalUrl,
        statusCode: res.statusCode,
        durationMs: Math.round(durationMs * 100) / 100,
      });
    });
    next();
  };
}
