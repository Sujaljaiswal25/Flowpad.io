"use client";

import { PASSWORD_MIN, signupBodySchema } from "@repo/common";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api } from "@/shared/api/api-client";
import { DEFAULT_NEXT_PATH, safeNextPath } from "../lib/safe-next-path";
import styles from "@/shared/ui/AuthForm.module.css";
import { TextField } from "./TextField";
import { useAuthForm } from "../hooks/use-auth-form";

const FIELDS = ["name", "email", "password"] as const;

/** `next` was checked by the page; it is checked again right before navigating. */
export function SignupForm({ next }: { next: string }) {
  const router = useRouter();
  const { values, setValue, errors, submitting, onSubmit, registerField, registerSummary } =
    useAuthForm({
      fields: FIELDS,
      schema: signupBodySchema,
      submit: async (data) => {
        await api.signup(data);
        router.replace(safeNextPath(next));
      },
    });
  const signinHref =
    next === DEFAULT_NEXT_PATH ? "/signin" : `/signin?next=${encodeURIComponent(next)}`;

  return (
    <main className={styles.page}>
      <form className={styles.card} onSubmit={onSubmit} noValidate aria-labelledby="signup-title">
        <h1 id="signup-title">Create an account</h1>
        {errors.formError && (
          <div ref={registerSummary} className={styles.summary} role="alert" tabIndex={-1}>
            {errors.formError}
          </div>
        )}
        <TextField
          name="name"
          label="Name"
          type="text"
          autoComplete="name"
          value={values.name}
          error={errors.fieldErrors.name}
          onChange={(value) => setValue("name", value)}
          inputRef={registerField("name")}
        />
        <TextField
          name="email"
          label="Email"
          type="email"
          autoComplete="email"
          value={values.email}
          error={errors.fieldErrors.email}
          onChange={(value) => setValue("email", value)}
          inputRef={registerField("email")}
        />
        <TextField
          name="password"
          label="Password"
          type="password"
          autoComplete="new-password"
          hint={`At least ${PASSWORD_MIN} characters.`}
          value={values.password}
          error={errors.fieldErrors.password}
          onChange={(value) => setValue("password", value)}
          inputRef={registerField("password")}
        />
        <button type="submit" className={styles.primary} disabled={submitting}>
          {submitting ? "Creating account…" : "Create account"}
        </button>
        <p className={styles.switch}>
          Already have an account? <Link href={signinHref}>Sign in</Link>
        </p>
      </form>
    </main>
  );
}
