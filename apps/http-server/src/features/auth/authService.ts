import type { SigninBody, SignupBody, UserResponse } from "@repo/common";
import type { PrismaClient } from "@repo/db";
import { AppError } from "../../platform/app-error.js";
import { isEmailTakenError } from "../../platform/prisma-error.js";
import { hashPassword, verifyDummyPassword, verifyPassword } from "./password.js";

type PublicUser = UserResponse["user"];

/** Never select passwordHash into a response. */
const PUBLIC_USER = { id: true, name: true, email: true, avatar: true } as const;

/** Accounts and passwords (LLD 5.2). Sessions and cookies stay in the auth routes. */
export function createAuthService(prisma: PrismaClient) {
  return {
    async signup({ name, email, password }: SignupBody): Promise<PublicUser> {
      const passwordHash = await hashPassword(password);
      // No "exists?" query first: the unique index decides, which also covers two signups
      // racing for the same email.
      return prisma.user
        .create({ data: { name, email, passwordHash }, select: PUBLIC_USER })
        .catch((error: unknown) => {
          if (isEmailTakenError(error)) {
            throw new AppError("EMAIL_TAKEN", 409, "An account with this email already exists.");
          }
          throw error;
        });
    },

    async signin({ email, password }: SigninBody): Promise<PublicUser> {
      const found = await prisma.user.findUnique({
        where: { email },
        select: { ...PUBLIC_USER, passwordHash: true },
      });
      // Unknown email still pays for one argon2 verify, so timing does not reveal it.
      const ok = found
        ? await verifyPassword(found.passwordHash, password)
        : await verifyDummyPassword(password);
      if (!found || !ok) throw new AppError("UNAUTHENTICATED", 401, "Invalid email or password");
      const { id, name, avatar } = found;
      return { id, name, email: found.email, avatar };
    },

    /** Null when the session outlived its user. */
    findUser(userId: string): Promise<PublicUser | null> {
      return prisma.user.findUnique({ where: { id: userId }, select: PUBLIC_USER });
    },
  };
}

export type AuthService = ReturnType<typeof createAuthService>;
