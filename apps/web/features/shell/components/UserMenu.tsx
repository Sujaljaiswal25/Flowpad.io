"use client";

import { colorForUser, sanitizeDisplayName } from "@repo/common";
import { LayoutGrid, LogOut, Monitor, Moon, Settings, Sun } from "lucide-react";
import { useRef, useState } from "react";
import { useSession } from "@/features/auth";
import { Avatar } from "@/shared/ui/Avatar";
import { Button } from "@/shared/ui/Button";
import { Menu, type MenuEntry } from "@/shared/ui/Menu";
import { Modal } from "@/shared/ui/Modal";
import { StatusMessage } from "@/shared/ui/StatusMessage";
import { THEME_LABELS, THEMES, type Theme } from "@/shared/ui/lib/theme-cookie";
import { useTheme } from "@/shared/ui/ThemeProvider";
import { useSignOut } from "../hooks/use-sign-out";
import { UNSAVED_SIGN_OUT_TEXT } from "../lib/sign-out";
import styles from "./UserMenu.module.css";

const THEME_ICONS = { light: Sun, system: Monitor, dark: Moon } satisfies Record<Theme, unknown>;

const isTheme = (value: string): value is Theme => (THEMES as readonly string[]).includes(value);

interface UserMenuProps {
  /**
   * Called before signing out; true means there are unsaved changes, so the menu asks
   * first ("Sign out anyway?"). The editor passes signOutNeedsConfirm(...) (U6.4).
   */
  beforeSignOut?: () => boolean;
}

/**
 * The signed-in user's menu (U5.1): Avatar and name (text only, sanitized; only the
 * Avatar under 640 px), Dashboard, Settings, the Theme row, Sign out. Sign-out rules are
 * in useSignOut. Rendered inside SessionProvider.
 */
export function UserMenu({ beforeSignOut }: UserMenuProps) {
  const { user } = useSession();
  const { preference, setPreference } = useTheme();
  const { run, signingOut, isPending, status, clearStatus } = useSignOut();
  const [confirming, setConfirming] = useState(false);
  const wrapper = useRef<HTMLSpanElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);

  const name = sanitizeDisplayName(user?.name ?? "") || "Account";

  const focusTrigger = () => wrapper.current?.querySelector("button")?.focus();

  const runSignOut = async () => {
    const result = await run();
    // Ignored (already running) or "ok" (navigating): leave the dialog as it is.
    if (result !== null && result !== "ok") setConfirming(false);
  };

  const requestSignOut = () => {
    if (isPending()) return;
    if (beforeSignOut?.()) {
      setConfirming(true);
      return;
    }
    void runSignOut();
  };

  const cancelConfirm = () => {
    if (isPending()) return;
    setConfirming(false);
    focusTrigger();
  };

  const items: MenuEntry[] = [
    { kind: "link", href: "/dashboard", label: "Dashboard", icon: <LayoutGrid size={16} /> },
    { kind: "link", href: "/settings", label: "Settings", icon: <Settings size={16} /> },
    {
      kind: "radios",
      label: "Theme",
      value: preference,
      options: THEMES.map((theme) => {
        const Icon = THEME_ICONS[theme];
        return { value: theme, label: THEME_LABELS[theme], icon: <Icon size={14} /> };
      }),
      onChange: (value) => {
        if (isTheme(value)) setPreference(value);
      },
    },
    { kind: "separator" },
    {
      kind: "item",
      label: signingOut ? "Signing out…" : "Sign out",
      icon: <LogOut size={16} />,
      disabled: signingOut,
      onSelect: requestSignOut,
    },
  ];

  return (
    <span ref={wrapper} className={styles.wrapper}>
      <Menu
        label="Account"
        placement="bottom-end"
        items={items}
        triggerClassName={styles.trigger}
        trigger={
          <>
            <span aria-hidden="true" className={styles.avatar}>
              <Avatar name={name} color={user ? colorForUser(user.id) : undefined} size="sm" />
            </span>
            <span className={styles.name}>{name}</span>
          </>
        }
      />
      {confirming && (
        <div className={styles.dialogLayer}>
          <Modal
            title="Sign out?"
            onClose={cancelConfirm}
            busy={signingOut}
            initialFocusRef={cancelRef}
            footer={
              <>
                <Button
                  ref={cancelRef}
                  variant="secondary"
                  disabled={signingOut}
                  onClick={cancelConfirm}
                >
                  Cancel
                </Button>
                <Button variant="danger" loading={signingOut} onClick={() => void runSignOut()}>
                  Sign out anyway
                </Button>
              </>
            }
          >
            <p>{UNSAVED_SIGN_OUT_TEXT}</p>
          </Modal>
        </div>
      )}
      <StatusMessage status={status} onDismiss={clearStatus} />
    </span>
  );
}
