import { pino } from "pino";
import { describe, expect, it, vi } from "vitest";
import {
  createSocketSender,
  MAX_BUFFERED_BYTES,
  type SendableSocket,
} from "../../src/socket-sender.js";

const logger = pino({ level: "silent" });
const message = { type: "user_left", payload: { userId: "u1" } } as const;

function fakeSocket(bufferedAmount = 0, readyState = 1) {
  return {
    readyState,
    bufferedAmount,
    send: vi.fn(),
    close: vi.fn(),
  } satisfies SendableSocket;
}

describe("createSocketSender", () => {
  it("broadcasts to a client that keeps up", () => {
    const socket = fakeSocket(MAX_BUFFERED_BYTES);
    createSocketSender(socket, logger).sendBroadcast(message);
    expect(socket.send).toHaveBeenCalledWith(JSON.stringify(message));
    expect(socket.close).not.toHaveBeenCalled();
  });

  it("closes a client over the buffer limit with 1013 instead of sending more", () => {
    const socket = fakeSocket(MAX_BUFFERED_BYTES + 1);
    createSocketSender(socket, logger).sendBroadcast(message);
    expect(socket.send).not.toHaveBeenCalled();
    expect(socket.close).toHaveBeenCalledWith(1013, expect.any(String));
  });

  it("direct replies are not limited (room_state to a joiner can be large)", () => {
    const socket = fakeSocket(MAX_BUFFERED_BYTES + 1);
    createSocketSender(socket, logger).send(message);
    expect(socket.send).toHaveBeenCalled();
  });

  it("sends nothing to a socket that is not open", () => {
    const socket = fakeSocket(0, 3);
    const sender = createSocketSender(socket, logger);
    sender.send(message);
    sender.sendBroadcast(message);
    sender.close(1000, "bye");
    expect(socket.send).not.toHaveBeenCalled();
    expect(socket.close).not.toHaveBeenCalled();
  });
});
