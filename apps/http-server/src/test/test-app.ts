import { Writable } from "node:stream";
import { Router, type RequestHandler } from "express";
import { createApp, type AppOptions } from "../app.js";
import { createLogger } from "../lib/logger.js";

// Test helpers: build the app with no env, no database and no listening socket.

export const WEB_ORIGIN = "http://localhost:3000";

/** A logger that writes JSON lines into `lines` instead of stdout. */
export function captureLogger() {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      lines.push(chunk.toString());
      callback();
    },
  });
  return { logger: createLogger({ level: "info", destination: stream }), lines };
}

export function buildTestApp(options: Partial<AppOptions> & { routes?: Router } = {}) {
  const { routes, ...rest } = options;
  return createApp({
    webOrigin: WEB_ORIGIN,
    logger: createLogger({ level: "silent" }),
    testRoutes: routes,
    ...rest,
  });
}

/** A router with one route under /api/v1/test. */
export function testRouter(
  method: "get" | "post",
  path: string,
  ...handlers: RequestHandler[]
): Router {
  const router = Router();
  router[method](`/test${path}`, ...handlers);
  return router;
}
