import { pino, type DestinationStream, type Level, type Logger } from "pino";

// Never log tickets, tokens or element content. The ticket travels in the upgrade URL
// (/ws?ticket=...), so every string that could hold a URL (messages, stacks, url fields)
// goes through redactQuery, including errors raised inside the ws library.

const QUERY = /\?[^\s"'<>]*/g;

/** Removes every query string: "/ws?ticket=abc" -> "/ws?[REDACTED]". */
export function redactQuery(text: string): string {
  return text.replace(QUERY, "?[REDACTED]");
}

/** What to log for an error: its name and code, and a redacted message and stack. */
export function errorForLog(error: unknown): object {
  if (!(error instanceof Error)) return { thrownType: typeof error };
  const { code } = error as Error & { code?: unknown };
  // Prisma messages can quote values (element JSON): name and code only.
  if (error.name.startsWith("PrismaClient")) return { type: error.name, code };
  return {
    type: error.name,
    code,
    message: redactQuery(error.message),
    stack: error.stack ? redactQuery(error.stack) : undefined,
  };
}

type LoggerOptions = { level?: Level | "silent"; destination?: DestinationStream };

export function createLogger({ level = "info", destination }: LoggerOptions = {}): Logger {
  return pino(
    {
      level,
      redact: { paths: ["ticket", "*.ticket", "token", "*.token"], censor: "[REDACTED]" },
      serializers: { err: errorForLog },
      hooks: {
        // A message string can hold a URL too.
        logMethod(args, method) {
          method.apply(
            this,
            args.map((arg) => (typeof arg === "string" ? redactQuery(arg) : arg)) as Parameters<
              typeof method
            >,
          );
        },
      },
      formatters: {
        log(object) {
          const url = object["url"];
          return typeof url === "string" ? { ...object, url: redactQuery(url) } : object;
        },
      },
    },
    destination,
  );
}
