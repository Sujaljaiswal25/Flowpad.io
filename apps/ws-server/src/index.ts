import { pino } from "pino";
import { WebSocketServer, type RawData } from "ws";
import { config } from "./config.js";
import { echo } from "./echo.js";

const MAX_PAYLOAD_BYTES = 512 * 1024;

const logger = pino();

function toText(data: RawData): string {
  if (Array.isArray(data)) return Buffer.concat(data).toString("utf8");
  if (data instanceof ArrayBuffer) return Buffer.from(data).toString("utf8");
  return data.toString("utf8");
}

const wss = new WebSocketServer({
  port: config.WS_PORT,
  path: "/ws",
  maxPayload: MAX_PAYLOAD_BYTES,
});

wss.on("connection", (socket) => {
  socket.on("message", (data) => {
    socket.send(echo(toText(data)));
  });
});

wss.on("listening", () => {
  logger.info({ port: config.WS_PORT }, "ws-server listening");
});
