import { envFields, parseEnv } from "@repo/common";
import { z } from "zod";

// The only file in http-server that reads process.env (LLD section 11).
const envSchema = z.object({
  NODE_ENV: envFields.nodeEnv(),
  HTTP_PORT: envFields.port(4000),
  DATABASE_URL: envFields.postgresUrl(),
  JWT_SECRET: envFields.secret(),
  WEB_ORIGIN: envFields.httpUrl(),
  INTERNAL_SECRET: envFields.secret(),
  WS_INTERNAL_URL: envFields.httpUrl(),
  // Optional: without a key the server still starts and AI routes answer 503 AI_UNAVAILABLE.
  GEMINI_API_KEY: envFields.nonEmpty().optional(),
  GEMINI_MODEL: envFields.nonEmpty().default("gemini-3.5-flash"),
  AI_DAILY_LIMIT: envFields.positiveInt(),
});

function loadConfig() {
  const result = parseEnv(envSchema, process.env);
  if (!result.success) {
    console.error(`http-server: ${result.message}`);
    process.exit(1);
  }
  return result.data;
}

export const config = loadConfig();
