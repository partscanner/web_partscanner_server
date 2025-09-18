const { randomUUID } = require("crypto");
const { logger } = require("../utils/logger");

function requestLogger(req, res, next) {
  req.id = req.id || randomUUID();
  const start = Date.now();
  logger.info({ reqId: req.id, method: req.method, url: req.originalUrl }, "req:start");
  res.on("finish", () => {
    logger.info({ reqId: req.id, status: res.statusCode, ms: Date.now() - start }, "req:end");
  });
  next();
}

module.exports = { requestLogger };
