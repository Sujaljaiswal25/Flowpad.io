import { pino, type DestinationStream, type Level, type Logger } from "pino";

// Never log passwords, tokens or cookies (CLAUDE.md). Request bodies are never logged at
// all: pino-http's request serializer has no body, and nothing else logs req.body. The
// password and token paths are a safety net for objects logged by hand.
export const REDACT_PATHS = [
  "req.headers.cookie",
  "req.headers.authorization",
  'res.headers["set-cookie"]',
  "password",
  "token",
  "*.password",
  "*.token",
];

type LoggerOptions = { level?: Level | "silent"; destination?: DestinationStream };

export function createLogger({ level = "info", destination }: LoggerOptions = {}): Logger {
  return pino({ level, redact: { paths: REDACT_PATHS, censor: "[REDACTED]" } }, destination);
}
