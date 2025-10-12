import { randomUUID } from 'crypto';
import { logger } from '../utils/logger.js';

function requestLogger(req, res, next) {
  req.id = req.id || randomUUID();
  const start = Date.now();
  logger.info({ reqId: req.id, method: req.method, url: req.originalUrl }, 'req:start');
  res.on('finish', () => {
    logger.info({ reqId: req.id, status: res.statusCode, ms: Date.now() - start }, 'req:end');
  });
  next();
}

export { requestLogger };
