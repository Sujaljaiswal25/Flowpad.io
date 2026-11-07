import { pino } from "pino";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { systemClock } from "../../src/clock.js";
import { createShutdown } from "../../src/shutdown.js";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

function setup(flushAll: () => Promise<void> = async () => undefined) {
  const calls: string[] = [];
  const deps = {
    stopAccepting: vi.fn(() => calls.push("stopAccepting")),
    flushAll: vi.fn(async () => {
      calls.push("flushAll");
      await flushAll();
      calls.push("flushed");
    }),
    closeSockets: vi.fn((code: number) => calls.push(`closeSockets:${code}`)),
    exit: vi.fn((code: number) => calls.push(`exit:${code}`)),
  };
  const shutdown = createShutdown({
    ...deps,
    clock: systemClock,
    logger: pino({ level: "silent" }),
  });
  return { shutdown, calls, ...deps };
}

describe("createShutdown", () => {
  it("stops accepting, flushes every room, closes sockets with 1001, then exits 0", async () => {
    const { shutdown, calls } = setup();
    await shutdown("SIGTERM");
    expect(calls).toEqual(["stopAccepting", "flushAll", "flushed", "closeSockets:1001", "exit:0"]);
  });

  it("gives up on the flush after 10 s, still closes the sockets and exits 1", async () => {
    const { shutdown, calls, exit } = setup(() => new Promise(() => undefined));
    const done = shutdown("SIGTERM");
    await vi.advanceTimersByTimeAsync(9_999);
    expect(exit).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await done;
    expect(calls).toEqual(["stopAccepting", "flushAll", "closeSockets:1001", "exit:1"]);
  });

  it("a second signal forces the exit at once", async () => {
    const { shutdown, exit, closeSockets } = setup(() => new Promise(() => undefined));
    void shutdown("SIGTERM");
    await vi.advanceTimersByTimeAsync(100);
    await shutdown("SIGINT");
    expect(exit).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(1);
    expect(closeSockets).not.toHaveBeenCalled();
  });

  it("exits 1 if the flush throws", async () => {
    const { shutdown, calls } = setup(async () => {
      throw new Error("db down");
    });
    await shutdown("SIGTERM");
    expect(calls).toEqual(["stopAccepting", "flushAll", "closeSockets:1001", "exit:1"]);
  });
});
