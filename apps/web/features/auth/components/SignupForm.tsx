"use client";

import { PASSWORD_MAX, PASSWORD_MIN, signupBodySchema } from "@repo/common";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { FormEvent } from "react";
import { api } from "@/shared/api/api-client";
import { Button } from "@/shared/ui/Button";
import { authSwitchHref } from "../lib/auth-links";
import { safeNextPath } from "../lib/safe-next-path";
import { useAuthForm } from "../hooks/use-auth-form";
import { PasswordField } from "./PasswordField";
import { TextField } from "./TextField";
import styles from "./AuthCard.module.css";

const FIELDS = ["name", "email", "password"] as const;

/** `next` was checked by the page; it is checked again right before navigating. */
export function SignupForm({ next }: { next: string }) {
  const router = useRouter();
  const [showPassword, setShowPassword] = useState(false);
  const { values, setValue, errors, submitting, onSubmit, registerField, registerSummary } =
    useAuthForm({
      fields: FIELDS,
      schema: signupBodySchema,
      submit: async (data) => {
        await api.signup(data);
        router.replace(safeNextPath(next));
      },
    });

  // Password managers expect a password-type field when the form is sent.
  const submit = (event: FormEvent<HTMLFormElement>) => {
    setShowPassword(false);
    void onSubmit(event);
  };

  return (
    <form className={styles.card} onSubmit={submit} noValidate aria-labelledby="signup-title">
      <div className={styles.heading}>
        <h1 id="signup-title" className={styles.title}>
          Create an account
        </h1>
        <p className={styles.subtitle}>Save your canvases, share them and use AI.</p>
      </div>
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
      <PasswordField
        autoComplete="new-password"
        hint={`${PASSWORD_MIN} to ${PASSWORD_MAX} characters`}
        value={values.password}
        error={errors.fieldErrors.password}
        onChange={(value) => setValue("password", value)}
        inputRef={registerField("password")}
        visible={showPassword}
        onVisibleChange={setShowPassword}
      />
      <Button type="submit" size="lg" fullWidth loading={submitting}>
        {submitting ? "Creating account…" : "Create account"}
      </Button>
      <div className={styles.links}>
        <p>
          Already have an account?{" "}
          <Link className={styles.link} href={authSwitchHref("/signin", next)}>
            Sign in
          </Link>
        </p>
        <Link className={styles.guest} href="/draw">
          Continue as guest
        </Link>
      </div>
    </form>
  );
}
