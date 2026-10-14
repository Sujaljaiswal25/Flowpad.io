import { z } from "zod";

// Environment parsing shared by the servers. Pure: the caller passes process.env in and
// decides what to do on failure (the servers print the message and exit).

export type EnvSource = Readonly<Record<string, string | undefined>>;

export type ParseEnvResult<T> = { success: true; data: T } | { success: false; message: string };

const PORT_MESSAGE = "must be a port number (1-65535)";

/** Field validators for environment variables. Values arrive as strings. */
export const envFields = {
  port: (defaultPort?: number) => {
    const port = z.coerce
      .number({ error: PORT_MESSAGE })
      .int(PORT_MESSAGE)
      .min(1, PORT_MESSAGE)
      .max(65535, PORT_MESSAGE);
    return defaultPort === undefined ? port : port.default(defaultPort);
  },
  postgresUrl: () =>
    z.url({ protocol: /^postgres(ql)?$/, error: "must be a postgres:// or postgresql:// URL" }),
  httpUrl: () => z.url({ protocol: /^https?$/, error: "must be an http:// or https:// URL" }),
  secret: () => z.string().min(32, "must be at least 32 characters"),
  nonEmpty: () => z.string().min(1, "must not be empty"),
  positiveInt: () =>
    z.coerce
      .number({ error: "must be a positive whole number" })
      .int("must be a positive whole number")
      .positive("must be a positive whole number"),
  nodeEnv: () =>
    z
      .enum(["development", "test", "production"], {
        error: "must be development, test or production",
      })
      .default("development"),
};

/**
 * Validates environment variables against `schema`. Empty values count as missing, so
 * defaults apply and required variables are reported as "required". The message lists
 * every problem at once and never includes the values themselves (they may be secrets).
 */
export function parseEnv<T extends z.ZodType>(
  schema: T,
  source: EnvSource,
): ParseEnvResult<z.output<T>> {
  const present = Object.fromEntries(
    Object.entries(source).filter(([, value]) => value !== undefined && value !== ""),
  );
  const result = schema.safeParse(present);
  if (result.success) return { success: true, data: result.data };

  const lines = result.error.issues.map((issue) => {
    const name = issue.path.join(".") || "(root)";
    const key = issue.path[0];
    const missing = typeof key === "string" && !(key in present);
    return `  - ${name}: ${missing ? "required" : issue.message}`;
  });
  return {
    success: false,
    message: [
      "Invalid environment variables:",
      ...lines,
      "See .env.example at the repo root.",
    ].join("\n"),
  };
}
