"use client";

import { LogOut } from "lucide-react";
import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { Button } from "@/shared/ui/Button";
import type { MenuEntry } from "@/shared/ui/Menu";
import { Modal } from "@/shared/ui/Modal";
import { StatusMessage } from "@/shared/ui/StatusMessage";
import { UNSAVED_SIGN_OUT_TEXT } from "../lib/sign-out";
import { useSignOut } from "./use-sign-out";
import styles from "../components/UserMenu.module.css";

interface AccountMenuOptions {
  /**
   * Called when Sign out is chosen; true means there are unsaved changes, so the menu asks
   * first ("Sign out anyway?"). The editor passes signOutNeedsConfirm(...).
   */
  beforeSignOut?: () => boolean;
  /** Where focus goes when the confirm dialog is cancelled (the menu's trigger). */
  returnFocus?: () => void;
}

/**
 * The Sign out entry for a Menu plus what it renders (the unsaved-changes confirm and the
 * error toast). Shared by the user menu (U5.1) and the editor's main menu (U6.4); the
 * sign-out rules are in useSignOut. Must be rendered inside SessionProvider.
 */
export function useAccountMenu({ beforeSignOut, returnFocus }: AccountMenuOptions = {}): {
  signOut: MenuEntry;
  overlay: ReactNode;
} {
  const { run, signingOut, isPending, status, clearStatus } = useSignOut();
  const [confirming, setConfirming] = useState(false);
  const cancelRef = useRef<HTMLButtonElement>(null);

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
    returnFocus?.();
  };

  const signOut: MenuEntry = {
    kind: "item",
    label: signingOut ? "Signing out…" : "Sign out",
    icon: <LogOut size={16} />,
    disabled: signingOut,
    onSelect: requestSignOut,
  };

  const overlay = (
    <>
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
    </>
  );

  return { signOut, overlay };
}
