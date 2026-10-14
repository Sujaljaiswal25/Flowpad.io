import { pino } from "pino";
import { createApp } from "./app.js";
import { config } from "./config.js";

const logger = pino();

createApp().listen(config.port, () => {
  logger.info({ port: config.port }, "http-server listening");
});
