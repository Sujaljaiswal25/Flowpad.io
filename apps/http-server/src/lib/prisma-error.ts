/** The code of a Prisma known request error (P2002, P2003, P2025, ...), else null. */
export function prismaErrorCode(error: unknown): string | null {
  if (!(error instanceof Error) || error.name !== "PrismaClientKnownRequestError") return null;
  const { code } = error as Error & { code?: unknown };
  return typeof code === "string" ? code : null;
}
