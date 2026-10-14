import { pino } from "pino";
import { createApp } from "./app.js";
import { config } from "./config.js";

const logger = pino();

createApp().listen(config.HTTP_PORT, () => {
  logger.info({ port: config.HTTP_PORT }, "http-server listening");
});
