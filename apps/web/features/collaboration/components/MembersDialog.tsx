"use client";

import { useRef } from "react";
import { useSession } from "@/features/auth";
import { Button } from "@/shared/ui/Button";
import { Modal } from "@/shared/ui/Modal";
import { MembersList } from "./MembersList";
import styles from "./ShareDialog.module.css";

/** Members for editors and viewers (task 4.5): the list, read-only, and "Leave canvas". */
export function MembersDialog({
  canvasId,
  onLeave,
  onClose,
}: {
  canvasId: string;
  onLeave(): Promise<void>;
  onClose(): void;
}) {
  const { rejectSession, user } = useSession();
  const closeRef = useRef<HTMLButtonElement>(null);
  return (
    <div className={styles.layer}>
      <Modal
        title="Members"
        onClose={onClose}
        className={styles.dialog}
        initialFocusRef={closeRef}
        footer={
          <Button ref={closeRef} variant="secondary" onClick={onClose}>
            Done
          </Button>
        }
      >
        {user && (
          <MembersList
            canvasId={canvasId}
            currentUserId={user.id}
            manage={false}
            onLeave={onLeave}
            onUnauthenticated={rejectSession}
          />
        )}
      </Modal>
    </div>
  );
}
