const pino = require("pino");

const logger = pino({
  level: process.env.LOG_LEVEL || "info",
  redact: ["req.headers.authorization", "OPENAI_API_KEY"]
});

module.exports = { logger };
