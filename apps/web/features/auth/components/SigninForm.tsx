"use client";

import { signinBodySchema } from "@repo/common";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { api } from "@/shared/api/api-client";
import { Button } from "@/shared/ui/Button";
import { authSwitchHref, urlWithoutReason } from "../lib/auth-links";
import { safeNextPath } from "../lib/safe-next-path";
import { useAuthForm } from "../hooks/use-auth-form";
import { PasswordField } from "./PasswordField";
import { TextField } from "./TextField";
import styles from "./AuthCard.module.css";

const FIELDS = ["email", "password"] as const;

type Props = {
  /** Checked by the page; checked again right before navigating. */
  next: string;
  /** The loop guard sent the user here (?reason=expired, exact value only). */
  expired: boolean;
};

export function SigninForm({ next, expired }: Props) {
  const router = useRouter();
  const [showPassword, setShowPassword] = useState(false);
  const { values, setValue, errors, submitting, onSubmit, registerField, registerSummary } =
    useAuthForm({
      fields: FIELDS,
      schema: signinBodySchema,
      submit: async (data) => {
        await api.signin(data);
        router.replace(safeNextPath(next));
      },
    });

  // The notice is shown from the prop; the flag leaves the URL (next stays), so a reload
  // or a shared URL does not repeat it.
  useEffect(() => {
    if (!expired) return;
    window.history.replaceState(
      null,
      "",
      urlWithoutReason(window.location.pathname, window.location.search),
    );
  }, [expired]);

  // Password managers expect a password-type field when the form is sent.
  const submit = (event: FormEvent<HTMLFormElement>) => {
    setShowPassword(false);
    void onSubmit(event);
  };

  return (
    <form className={styles.card} onSubmit={submit} noValidate aria-labelledby="signin-title">
      <div className={styles.heading}>
        <h1 id="signin-title" className={styles.title}>
          Sign in
        </h1>
        <p className={styles.subtitle}>Welcome back. Sign in to open your canvases.</p>
      </div>
      {expired && (
        <p className={styles.notice} role="status">
          Your session expired. Please sign in again.
        </p>
      )}
      {errors.formError && (
        <div ref={registerSummary} className={styles.summary} role="alert" tabIndex={-1}>
          {errors.formError}
        </div>
      )}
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
      <PasswordField
        autoComplete="current-password"
        value={values.password}
        error={errors.fieldErrors.password}
        onChange={(value) => setValue("password", value)}
        inputRef={registerField("password")}
        visible={showPassword}
        onVisibleChange={setShowPassword}
      />
      <Button type="submit" size="lg" fullWidth loading={submitting}>
        {submitting ? "Signing in…" : "Sign in"}
      </Button>
      <div className={styles.links}>
        <p>
          No account?{" "}
          <Link className={styles.link} href={authSwitchHref("/signup", next)}>
            Sign up
          </Link>
        </p>
        <Link className={styles.guest} href="/draw">
          Continue as guest
        </Link>
      </div>
    </form>
  );
}
