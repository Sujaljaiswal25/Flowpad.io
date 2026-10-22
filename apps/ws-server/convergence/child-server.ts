import { fork } from "node:child_process";
import { fileURLToPath } from "node:url";
import type { SceneLimits } from "../src/rooms/scene.js";
import type { RoomStore } from "../src/store/types.js";
import type { ServerTimings } from "./scenario.js";

// Starts server-process.ts in a child process and answers its RoomStore and ticket calls
// from this process (the "database" survives a SIGKILL of the server).

export interface ChildStats {
  memory: NodeJS.MemoryUsage;
  server: {
    rooms: number;
    loading: number;
    dropTimers: number;
    clients: number;
    flushTimers: number;
    sockets: number;
    listeners: number;
  } | null;
}

export interface ChildServer {
  port: number;
  /** process.memoryUsage() of the server process (after a full GC when `gc`). */
  stats(gc?: boolean): Promise<ChildStats>;
  /** SIGKILL: no SIGTERM, no flush. */
  kill(): Promise<void>;
}

const SCRIPT = fileURLToPath(new URL("./server-process.ts", import.meta.url));
const CWD = fileURLToPath(new URL("..", import.meta.url));

export async function startChildServer(options: {
  timings: ServerTimings;
  limits?: SceneLimits;
  store: RoomStore;
  verify(ticket: string): { userId: string } | null;
}): Promise<ChildServer> {
  const child = fork(SCRIPT, [], {
    cwd: CWD,
    execArgv: ["--import", "tsx", "--expose-gc"],
    stdio: ["ignore", "inherit", "inherit", "ipc"],
  });
  const exited = new Promise<void>((resolve) => child.once("exit", () => resolve()));
  const statsWaiting = new Map<number, (stats: ChildStats) => void>();
  let nextStats = 0;

  const call = async (method: string, args: unknown[]): Promise<unknown> => {
    const { store } = options;
    if (method === "load") return store.load(args[0] as string);
    if (method === "save") {
      return store.save(
        args[0] as string,
        args[1] as Parameters<RoomStore["save"]>[1],
        new Date(args[2] as number),
      );
    }
    if (method === "getMembership")
      return store.getMembership(args[0] as string, args[1] as string);
    if (method === "verify") return options.verify(args[0] as string);
    throw new Error(`unknown method ${method}`);
  };

  const port = await new Promise<number>((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", (code) => reject(new Error(`server process exited (${code})`)));
    child.on("message", (message: Record<string, unknown>) => {
      if (message["type"] === "ready") resolve(message["port"] as number);
      if (message["type"] === "stats") {
        const id = message["id"] as number;
        statsWaiting.get(id)?.(message as unknown as ChildStats);
        statsWaiting.delete(id);
      }
      if (message["type"] === "rpc") {
        const id = message["id"] as number;
        call(message["method"] as string, message["args"] as unknown[]).then(
          (result) => child.connected && child.send({ type: "rpc-result", id, result }),
          (error: unknown) =>
            child.connected &&
            child.send({ type: "rpc-result", id, error: String((error as Error).message) }),
        );
      }
    });
    child.send({ type: "init", timings: options.timings, limits: options.limits });
  });

  return {
    port,
    stats: (gc = false) =>
      new Promise<ChildStats>((resolve, reject) => {
        if (!child.connected) return reject(new Error("server process is gone"));
        const id = ++nextStats;
        statsWaiting.set(id, resolve);
        child.send({ type: "stats", id, gc });
      }),
    async kill() {
      if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
      await exited;
    },
  };
}
