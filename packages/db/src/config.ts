// The only place in this package that reads process.env. Zod validation comes in task 0.7.
export const config = {
  databaseUrl: process.env.DATABASE_URL,
  isProduction: process.env.NODE_ENV === "production",
};
