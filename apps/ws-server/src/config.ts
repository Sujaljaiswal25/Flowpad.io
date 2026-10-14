import { envFields, parseEnv } from "@repo/common";
import { z } from "zod";

// The only file in ws-server that reads process.env (LLD section 11).
const envSchema = z.object({
  NODE_ENV: envFields.nodeEnv(),
  WS_PORT: envFields.port(8080),
  WS_INTERNAL_PORT: envFields.port(),
  DATABASE_URL: envFields.postgresUrl(),
  JWT_SECRET: envFields.secret(),
  WEB_ORIGIN: envFields.httpUrl(),
  INTERNAL_SECRET: envFields.secret(),
});

function loadConfig() {
  const result = parseEnv(envSchema, process.env);
  if (!result.success) {
    console.error(`ws-server: ${result.message}`);
    process.exit(1);
  }
  return result.data;
}

export const config = loadConfig();
