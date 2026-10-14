import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./generated/prisma/client.js";

// One PrismaClient per process. The caller passes the URL from its validated config, so
// this package never reads process.env. The instance is kept on globalThis so tsx watch
// reloads in development do not open a new connection pool each time.
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export function getPrisma(databaseUrl: string): PrismaClient {
  globalForPrisma.prisma ??= new PrismaClient({
    adapter: new PrismaPg({ connectionString: databaseUrl }),
  });
  return globalForPrisma.prisma;
}
