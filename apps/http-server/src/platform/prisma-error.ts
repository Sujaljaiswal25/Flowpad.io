/** The code of a Prisma known request error (P2002, P2003, P2025, ...), else null. */
export function prismaErrorCode(error: unknown): string | null {
  if (!(error instanceof Error) || error.name !== "PrismaClientKnownRequestError") return null;
  const { code } = error as Error & { code?: unknown };
  return typeof code === "string" ? code : null;
}

const EMAIL_UNIQUE_INDEX = "User_email_key";

/**
 * True only for Prisma's unique violation (P2002) on User.email. With the pg driver
 * adapter the constraint is in meta.driverAdapterError; without it, in meta.target.
 */
export function isEmailTakenError(error: unknown): boolean {
  if (prismaErrorCode(error) !== "P2002") return false;
  const { meta } = error as { meta?: Record<string, unknown> };
  const target = meta?.["target"];
  if (Array.isArray(target) && target.includes("email")) return true;
  const adapterError = meta?.["driverAdapterError"] as
    { cause?: { constraint?: { index?: unknown; fields?: unknown } } } | undefined;
  const constraint = adapterError?.cause?.constraint;
  return (
    constraint?.index === EMAIL_UNIQUE_INDEX ||
    (Array.isArray(constraint?.fields) && constraint.fields.includes("email"))
  );
}

/**
 * A foreign key violation: P2003 from the Prisma API, or P2010 from a raw query, where the
 * pg driver adapter puts the PostgreSQL code (23503) under `meta.driverAdapterError.cause`.
 */
export function isForeignKeyError(error: unknown): boolean {
  const code = prismaErrorCode(error);
  if (code === "P2003") return true;
  if (code !== "P2010") return false;
  const { meta } = error as {
    meta?: { driverAdapterError?: { cause?: { originalCode?: unknown } } };
  };
  return meta?.driverAdapterError?.cause?.originalCode === "23503";
}
