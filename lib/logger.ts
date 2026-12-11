import pino from "pino";

export const logger = pino({
  level: process.env.LOG_LEVEL || "info",
  base: undefined,
  timestamp: pino.stdTimeFunctions.isoTime,
  redact: [
    "*.token",
    "*.adminToken",
    "*.authorization",
    "*.apiKey",
    "*.secret",
    "*.webhookSecret",
    "*.webhookUrl",
    "*.password",
    "*.cookie",
    "headers.authorization",
    "headers['x-admin-token']",
    "headers.cookie",
  ],
});
