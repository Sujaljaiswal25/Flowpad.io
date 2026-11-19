"use client";

import { colorForUser, sanitizeDisplayName } from "@repo/common";
import { LayoutGrid, Settings } from "lucide-react";
import { useRef } from "react";
import { useSession } from "@/features/auth";
import { Avatar } from "@/shared/ui/Avatar";
import { Menu, type MenuEntry } from "@/shared/ui/Menu";
import { themeMenuEntry } from "@/shared/ui/theme-menu-entry";
import { useTheme } from "@/shared/ui/ThemeProvider";
import { useAccountMenu } from "../hooks/use-account-menu";
import styles from "./UserMenu.module.css";

interface UserMenuProps {
  /**
   * Called before signing out; true means there are unsaved changes, so the menu asks
   * first ("Sign out anyway?").
   */
  beforeSignOut?: () => boolean;
}

/**
 * The signed-in user's menu (U5.1): Avatar and name (text only, sanitized; only the
 * Avatar under 640 px), Dashboard, Settings, the Theme row, Sign out. Sign-out rules are
 * in useSignOut (through useAccountMenu). Rendered inside SessionProvider.
 */
export function UserMenu({ beforeSignOut }: UserMenuProps) {
  const { user } = useSession();
  const { preference, setPreference } = useTheme();
  const wrapper = useRef<HTMLSpanElement>(null);
  const { signOut, overlay } = useAccountMenu({
    beforeSignOut,
    returnFocus: () => wrapper.current?.querySelector("button")?.focus(),
  });

  const name = sanitizeDisplayName(user?.name ?? "") || "Account";

  const items: MenuEntry[] = [
    { kind: "link", href: "/dashboard", label: "Dashboard", icon: <LayoutGrid size={16} /> },
    { kind: "link", href: "/settings", label: "Settings", icon: <Settings size={16} /> },
    themeMenuEntry(preference, setPreference),
    { kind: "separator" },
    signOut,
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
      {overlay}
    </span>
  );
}
