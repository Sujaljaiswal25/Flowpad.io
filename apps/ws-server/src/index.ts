import { getPrisma } from "@repo/db";
import { createTicketVerifier } from "./auth/ticket.js";
import { systemClock } from "./clock.js";
import { config } from "./config.js";
import { createLogger } from "./logger.js";
import { createInternalServer } from "./internal/internal-server.js";
import { createWsServer } from "./server.js";
import { createShutdown } from "./shutdown.js";
import { createPrismaStore } from "./store/prisma-store.js";

const logger = createLogger();
const prisma = getPrisma(config.DATABASE_URL);

const server = createWsServer({
  webOrigin: config.WEB_ORIGIN,
  ticketVerifier: createTicketVerifier({ secret: config.JWT_SECRET, clock: systemClock }),
  store: createPrismaStore(prisma),
  logger,
});

// The internal listener for the HTTP server (LLD 6.8): loopback by default, shared secret.
const internal = createInternalServer({
  secret: config.INTERNAL_SECRET,
  rooms: server.rooms,
  logger,
});
const internalPort = await internal.listen(config.WS_INTERNAL_PORT, config.WS_INTERNAL_HOST);
logger.info({ port: internalPort, host: config.WS_INTERNAL_HOST }, "internal listener ready");

const port = await server.listen(config.WS_PORT);
logger.info({ port }, "ws-server listening");
logger.warn(
  "Run ONE ws-server instance only: rooms live in this process's memory, so a second instance " +
    "would hold its own copy of a canvas and overwrite saves (LLD 6.5).",
);

const shutdown = createShutdown({
  stopAccepting: () => {
    server.stopAccepting();
    void internal.close();
  },
  flushAll: () => server.rooms.flushAll(),
  closeSockets: (code, reason) => server.closeSockets(code, reason),
  exit: (code) => {
    void prisma.$disconnect().finally(() => process.exit(code));
  },
  clock: systemClock,
  logger,
});

process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
