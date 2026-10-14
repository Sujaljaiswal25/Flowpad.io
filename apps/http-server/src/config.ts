// The only place that reads process.env. Zod validation comes in task 0.7.
const DEFAULT_PORT = 4000;

export const config = {
  port: Number(process.env.HTTP_PORT ?? DEFAULT_PORT),
};
