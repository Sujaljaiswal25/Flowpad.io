import { describe, expect, it } from "vitest";
import { isEmailTakenError, isForeignKeyError } from "../../../src/platform/prisma-error.js";

describe("isEmailTakenError", () => {
  const known = (meta: unknown, code = "P2002") =>
    Object.assign(new Error("x"), { name: "PrismaClientKnownRequestError", code, meta });

  it("matches P2002 on the email constraint (driver adapter shape)", () => {
    const meta = {
      driverAdapterError: { cause: { constraint: { index: "User_email_key" } } },
      modelName: "User",
    };
    expect(isEmailTakenError(known(meta))).toBe(true);
  });

  it("matches P2002 with target fields (classic shape)", () => {
    expect(isEmailTakenError(known({ target: ["email"] }))).toBe(true);
  });

  it("does not match other constraints, other codes or other errors", () => {
    expect(
      isEmailTakenError(
        known({ driverAdapterError: { cause: { constraint: { index: "User_pkey" } } } }),
      ),
    ).toBe(false);
    expect(isEmailTakenError(known({ target: ["email"] }, "P2003"))).toBe(false);
    expect(isEmailTakenError(new Error("P2002 email"))).toBe(false);
    expect(isEmailTakenError("P2002")).toBe(false);
  });
});

describe("isForeignKeyError", () => {
  const known = (code: string, meta?: unknown) =>
    Object.assign(new Error("x"), { name: "PrismaClientKnownRequestError", code, meta });

  it("matches P2003, and P2010 carrying PostgreSQL 23503 from the driver adapter", () => {
    expect(isForeignKeyError(known("P2003"))).toBe(true);
    const raw = known("P2010", { driverAdapterError: { cause: { originalCode: "23503" } } });
    expect(isForeignKeyError(raw)).toBe(true);
  });

  it("does not match another Prisma code or a P2010 with another database code", () => {
    expect(isForeignKeyError(known("P2002"))).toBe(false);
    const other = known("P2010", { driverAdapterError: { cause: { originalCode: "23505" } } });
    expect(isForeignKeyError(other)).toBe(false);
  });

  it("does not match a non-Prisma error", () => {
    expect(isForeignKeyError(Object.assign(new Error("P2003"), { code: "P2003" }))).toBe(false);
    expect(isForeignKeyError("P2003")).toBe(false);
  });
});
