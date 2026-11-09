"use client";

import Link from "next/link";
import type { AnchorHTMLAttributes, ButtonHTMLAttributes, MouseEvent, ReactNode, Ref } from "react";
import { cx } from "./lib/overlay";
import { Spinner } from "./Spinner";
import styles from "./Button.module.css";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type ButtonSize = "sm" | "md" | "lg";

interface CommonProps {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Shows a spinner, sets aria-busy and disables the button. */
  loading?: boolean;
  fullWidth?: boolean;
  /** An icon before the text (decorative). */
  icon?: ReactNode;
  className?: string;
  children: ReactNode;
}

type ButtonProps = CommonProps &
  Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className" | "children"> & {
    href?: undefined;
    ref?: Ref<HTMLButtonElement>;
  };

type LinkProps = CommonProps &
  Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "className" | "children" | "href"> & {
    /** Renders a Next.js Link instead of a button. */
    href: string;
    ref?: Ref<HTMLAnchorElement>;
    /** A link cannot be disabled natively: aria-disabled, and clicks are blocked. */
    disabled?: boolean;
  };

/** The one button. type defaults to "button" (never submits by accident). */
export function Button(props: ButtonProps | LinkProps) {
  const {
    variant = "primary",
    size = "md",
    loading = false,
    fullWidth = false,
    icon,
    className,
    children,
    ...rest
  } = props;
  const classes = cx(
    styles.button,
    styles[variant],
    styles[size],
    fullWidth && styles.full,
    loading && styles.loading,
    className,
  );
  const inner = (
    <>
      {loading ? (
        <Spinner size="sm" label={null} />
      ) : (
        icon && (
          <span className={styles.icon} aria-hidden="true">
            {icon}
          </span>
        )
      )}
      <span className={styles.text}>{children}</span>
    </>
  );

  if (typeof rest.href === "string") {
    const { href, disabled, onClick, ...anchor } = rest as Omit<LinkProps, keyof CommonProps>;
    const blocked = disabled || loading;
    const click = (event: MouseEvent<HTMLAnchorElement>) => {
      if (blocked) {
        event.preventDefault();
        return;
      }
      onClick?.(event);
    };
    return (
      <Link
        {...anchor}
        href={href}
        className={classes}
        aria-disabled={blocked || undefined}
        aria-busy={loading || undefined}
        onClick={click}
      >
        {inner}
      </Link>
    );
  }

  const { type = "button", disabled, ...button } = rest as Omit<ButtonProps, keyof CommonProps>;
  return (
    <button
      {...button}
      type={type}
      className={classes}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
    >
      {inner}
    </button>
  );
}
