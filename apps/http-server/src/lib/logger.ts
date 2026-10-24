import { pino, type DestinationStream, type Level, type Logger } from "pino";

// Never log passwords, tokens or cookies (CLAUDE.md). Request bodies are never logged at
// all: pino-http's request serializer has no body, and nothing else logs req.body. The
// password, token, prompt and req.body paths are a safety net for objects logged by hand
// (AI prompts are never logged, CLAUDE.md rule 25).
export const REDACT_PATHS = [
  "req.headers.cookie",
  "req.headers.authorization",
  'res.headers["set-cookie"]',
  "password",
  "token",
  "*.password",
  "*.token",
  "req.body",
  "prompt",
  "*.prompt",
];

// "/share/" (or "/share%2F") and everything after it, query included, in any case.
const SHARE_URL = /\/share(?:\/|%2f).*$/is;

/**
 * The URL without secrets: the share token in /share/:token/join lives in the path, so
 * everything after /share/ is replaced (CLAUDE.md rule 19). Other URLs are unchanged.
 */
export function redactUrl(url: string): string {
  return url.replace(SHARE_URL, (match) => `${match.slice(0, 6)}/[REDACTED]`);
}

type SerializedRequest = { url?: unknown; query?: unknown; params?: unknown };

/**
 * pino-http request serializer: wraps the standard one (it gets its output) and redacts
 * the URL. The standard output also copies the parsed `query` and route `params`, which
 * can hold the token too, so a share URL drops both. Every log line that carries `req`
 * (request completed, errors) goes through it.
 */
export function redactRequest<T extends SerializedRequest>(req: T): T {
  if (typeof req.url !== "string") return req;
  const redacted = redactUrl(req.url);
  if (redacted !== req.url) {
    req.url = redacted;
    req.query = {};
    req.params = {};
  }
  return req;
}

type LoggerOptions = { level?: Level | "silent"; destination?: DestinationStream };

export function createLogger({ level = "info", destination }: LoggerOptions = {}): Logger {
  return pino({ level, redact: { paths: REDACT_PATHS, censor: "[REDACTED]" } }, destination);
}
