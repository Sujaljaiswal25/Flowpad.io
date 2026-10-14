import { z } from "zod";

// The only file in web that reads process.env. Only NEXT_PUBLIC_* variables are allowed,
// and each must be read as process.env.NEXT_PUBLIC_X so Next.js can inline it at build time.
const publicEnvSchema = z.object({
  NEXT_PUBLIC_API_URL: z.url({ protocol: /^https?$/, error: "must be an http(s) URL" }),
  NEXT_PUBLIC_WS_URL: z.url({ protocol: /^wss?$/, error: "must be a ws(s) URL" }),
});

const result = publicEnvSchema.safeParse({
  NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL,
  NEXT_PUBLIC_WS_URL: process.env.NEXT_PUBLIC_WS_URL,
});

if (!result.success) {
  const problems = result.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`);
  throw new Error(`Invalid public environment variables: ${problems.join("; ")}`);
}

export const config = {
  apiUrl: result.data.NEXT_PUBLIC_API_URL,
  wsUrl: result.data.NEXT_PUBLIC_WS_URL,
};
