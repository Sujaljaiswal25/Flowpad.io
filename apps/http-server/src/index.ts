import { createApp } from "./app.js";
import { config } from "./config.js";
import { createLogger } from "./lib/logger.js";

const logger = createLogger();

const server = createApp({ webOrigin: config.WEB_ORIGIN, logger }).listen(config.HTTP_PORT, () => {
  logger.info({ port: config.HTTP_PORT }, "http-server listening");
});

function shutdown(signal: NodeJS.Signals) {
  logger.info({ signal }, "http-server shutting down");
  server.close((error) => {
    if (error) {
      logger.error({ err: error }, "http-server close failed");
      process.exitCode = 1;
    }
  });
}

process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);
