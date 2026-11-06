import { Writable } from "node:stream";
import { describe, expect, it } from "vitest";
import { createLogger, errorForLog, redactQuery } from "../../src/logger.js";

const TICKET = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1MSJ9.c2VjcmV0LXNpZ25hdHVyZQ";

function capture() {
  const lines: string[] = [];
  const destination = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      lines.push(chunk.toString());
      callback();
    },
  });
  return { logger: createLogger({ level: "debug", destination }), lines };
}

describe("redactQuery", () => {
  it("removes query strings from paths and full URLs", () => {
    expect(redactQuery(`/ws?ticket=${TICKET}`)).toBe("/ws?[REDACTED]");
    expect(redactQuery(`GET ws://localhost:8080/ws?ticket=${TICKET}&x=1 failed`)).toBe(
      "GET ws://localhost:8080/ws?[REDACTED] failed",
    );
    expect(redactQuery("no query here")).toBe("no query here");
  });
});

describe("createLogger", () => {
  it("never writes the ticket, whatever carries it", () => {
    const { logger, lines } = capture();
    const error = new Error(`Unexpected frame on /ws?ticket=${TICKET}`);
    logger.error({ err: error }, "socket error");
    logger.warn({ url: `/ws?ticket=${TICKET}` }, "upgrade failed");
    logger.info({ ticket: TICKET, nested: { ticket: TICKET } }, "fields");
    logger.info(`message with /ws?ticket=${TICKET}`);
    // ws library errors: a RangeError with a code, like ws raises for bad frames.
    const wsError = Object.assign(new RangeError(`Invalid WebSocket frame ?ticket=${TICKET}`), {
      code: "WS_ERR_INVALID_OPCODE",
    });
    logger.warn({ err: wsError }, "ws error");

    const output = lines.join("\n");
    expect(lines).toHaveLength(5);
    expect(output).not.toContain(TICKET);
    expect(output).not.toContain("c2VjcmV0");
    expect(output).toContain("/ws?[REDACTED]");
    expect(output).toContain("WS_ERR_INVALID_OPCODE");
  });
});

describe("errorForLog", () => {
  it("logs Prisma errors by name and code only", () => {
    const prismaError = Object.assign(new Error('Unique constraint "secret value"'), {
      name: "PrismaClientKnownRequestError",
      code: "P2002",
    });
    expect(errorForLog(prismaError)).toEqual({
      type: "PrismaClientKnownRequestError",
      code: "P2002",
    });
    expect(errorForLog("a string")).toEqual({ thrownType: "string" });
  });
});
