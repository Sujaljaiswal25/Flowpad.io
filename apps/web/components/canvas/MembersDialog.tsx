"use client";

import { useRef } from "react";
import { useSession } from "../auth/SessionProvider";
import { Modal } from "../editor/Modal";
import modalStyles from "../editor/Modal.module.css";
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
          <button ref={closeRef} type="button" className={modalStyles.button} onClick={onClose}>
            Done
          </button>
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
