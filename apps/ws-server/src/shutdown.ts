import { WS_CLOSE } from "@repo/common";
import type { Logger } from "pino";
import type { Clock } from "./clock.js";
import { errorForLog } from "./logger.js";

export const SHUTDOWN_FLUSH_TIMEOUT_MS = 10_000;

type ShutdownDeps = {
  /** Stop taking new connections. */
  stopAccepting: () => void;
  /** Save every dirty room. */
  flushAll: () => Promise<void>;
  closeSockets: (code: number, reason: string) => void;
  exit: (code: number) => void;
  clock: Clock;
  logger: Logger;
  timeoutMs?: number;
};

/**
 * The SIGTERM/SIGINT handler (LLD 6.5): flush every dirty room (at most `timeoutMs`), close
 * the sockets with 1001 so clients reconnect, then exit. A second signal exits at once.
 */
export function createShutdown({
  stopAccepting,
  flushAll,
  closeSockets,
  exit,
  clock,
  logger,
  timeoutMs = SHUTDOWN_FLUSH_TIMEOUT_MS,
}: ShutdownDeps) {
  let started = false;

  return async (signal: string): Promise<void> => {
    if (started) {
      logger.warn({ signal }, "Second signal: exiting without waiting for the flush");
      exit(1);
      return;
    }
    started = true;
    logger.info({ signal }, "Shutting down: saving rooms");
    stopAccepting();

    let timer: ReturnType<Clock["setTimeout"]> | undefined;
    const timedOut = new Promise<"timeout">((resolve) => {
      timer = clock.setTimeout(() => resolve("timeout"), timeoutMs);
    });
    let ok = true;
    try {
      const result = await Promise.race([flushAll().then(() => "flushed" as const), timedOut]);
      if (result === "timeout") {
        ok = false;
        logger.error({ timeoutMs }, "Flush did not finish in time; unsaved changes may be lost");
      }
    } catch (error) {
      ok = false;
      logger.error({ err: errorForLog(error) }, "Flush failed during shutdown");
    } finally {
      clock.clearTimeout(timer);
    }
    closeSockets(WS_CLOSE.GOING_AWAY, "Server restarting.");
    exit(ok ? 0 : 1);
  };
}
