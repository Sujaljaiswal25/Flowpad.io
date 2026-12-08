"use client";

import { colorForUser, type Member, type MemberRole } from "@repo/common";
import { LogOut } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { ApiError } from "@/shared/api/api";
import { api } from "@/shared/api/api-client";
import {
  LEAVE_CONFIRM_TEXT,
  memberName,
  membersErrorMessage,
  optimistic,
  removeConfirmText,
  ROLE_LABELS,
  sortMembers,
  withoutMember,
  withRole,
} from "../lib/members";
import { Avatar } from "@/shared/ui/Avatar";
import { Badge } from "@/shared/ui/Badge";
import { Button } from "@/shared/ui/Button";
import modalStyles from "@/shared/ui/Modal.module.css";
import { Select } from "@/shared/ui/Select";
import styles from "./MembersList.module.css";

interface MembersListProps {
  canvasId: string;
  currentUserId: string;
  /** The owner: a role select and Remove on every other row. Others: read-only + Leave. */
  manage: boolean;
  /** Non-owners: leaves the canvas (rejects on failure; the list shows the error). */
  onLeave?(): Promise<void>;
  onUnauthenticated(): void;
}

type Confirming = { kind: "remove"; member: Member } | { kind: "leave" } | null;

/**
 * The canvas members (task 4.5). Role changes and removals are optimistic and roll back on
 * failure. Names are text only, sanitized. Results are announced in a polite status line.
 */
export function MembersList({
  canvasId,
  currentUserId,
  manage,
  onLeave,
  onUnauthenticated,
}: MembersListProps) {
  const [members, setMembers] = useState<Member[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<Confirming>(null);
  const headingId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);

  const fail = useCallback(
    (failure: unknown) => {
      if (failure instanceof ApiError && failure.status === 401) onUnauthenticated();
      else setError(membersErrorMessage(failure));
    },
    [onUnauthenticated],
  );

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const { members: list } = await api.listMembers(canvasId);
      setMembers(sortMembers(list, currentUserId));
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 401) onUnauthenticated();
      else setLoadError(membersErrorMessage(failure));
    }
  }, [canvasId, currentUserId, onUnauthenticated]);

  // The first load; Retry calls load() again.
  useEffect(() => {
    let current = true;
    api.listMembers(canvasId).then(
      ({ members: list }) => {
        if (current) setMembers(sortMembers(list, currentUserId));
      },
      (failure: unknown) => {
        if (!current) return;
        if (failure instanceof ApiError && failure.status === 401) onUnauthenticated();
        else setLoadError(membersErrorMessage(failure));
      },
    );
    return () => {
      current = false;
    };
  }, [canvasId, currentUserId, onUnauthenticated]);

  async function changeRole(member: Member, role: MemberRole) {
    if (!members || member.role === role) return;
    setBusyId(member.userId);
    setError(null);
    setStatus("");
    try {
      // The select shows the new value at once; a failure puts the old list back.
      const { member: saved } = await optimistic(
        setMembers,
        members,
        withRole(members, member.userId, role),
        () => api.changeMemberRole(canvasId, member.userId, { role }),
      );
      setMembers((list) => list && list.map((m) => (m.userId === saved.userId ? saved : m)));
      setStatus(`${memberName(saved.name)} is now ${ROLE_LABELS[saved.role].toLowerCase()}.`);
    } catch (failure) {
      fail(failure);
      if (failure instanceof ApiError && failure.status === 404) void load();
    } finally {
      setBusyId(null);
    }
  }

  async function remove(member: Member) {
    if (!members) return;
    setConfirming(null);
    setBusyId(member.userId);
    setError(null);
    setStatus("");
    headingRef.current?.focus(); // The row (and its button) is about to go.
    try {
      await optimistic(setMembers, members, withoutMember(members, member.userId), () =>
        api.removeMember(canvasId, member.userId),
      );
      setStatus(`Removed ${memberName(member.name)}.`);
    } catch (failure) {
      fail(failure);
    } finally {
      setBusyId(null);
    }
  }

  async function leave() {
    if (!onLeave) return;
    setConfirming(null);
    setBusyId(currentUserId);
    setError(null);
    try {
      await onLeave(); // Navigates away on success.
    } catch (failure) {
      fail(failure);
      setBusyId(null);
    }
  }

  return (
    <section className={styles.section} aria-labelledby={headingId}>
      <h3 id={headingId} ref={headingRef} className={styles.heading} tabIndex={-1}>
        Members
      </h3>
      {loadError ? (
        <div className={styles.loadError}>
          <p className={modalStyles.error} role="alert">
            {loadError}
          </p>
          <Button variant="secondary" size="sm" onClick={() => void load()}>
            Retry
          </Button>
        </div>
      ) : members === null ? (
        <p className={modalStyles.text} role="status">
          Loading members…
        </p>
      ) : (
        <ul className={styles.list}>
          {members.map((member) => (
            <MemberRow
              key={member.userId}
              member={member}
              isSelf={member.userId === currentUserId}
              manage={manage}
              busy={busyId !== null}
              onRole={(role) => void changeRole(member, role)}
              onRemove={() => setConfirming({ kind: "remove", member })}
            />
          ))}
        </ul>
      )}

      {confirming && (
        <div className={styles.confirm} role="group" aria-label="Confirm">
          <p className={modalStyles.text}>
            {confirming.kind === "remove"
              ? removeConfirmText(confirming.member.name)
              : LEAVE_CONFIRM_TEXT}
          </p>
          <div className={styles.confirmButtons}>
            <Button
              variant="danger"
              size="sm"
              onClick={() =>
                void (confirming.kind === "remove" ? remove(confirming.member) : leave())
              }
            >
              {confirming.kind === "remove"
                ? `Remove ${memberName(confirming.member.name)}`
                : "Leave canvas"}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              // The confirmation just opened: focus the safe choice.
              // eslint-disable-next-line jsx-a11y/no-autofocus -- focus moves to the safe choice of a confirmation the user just opened
              autoFocus
              onClick={() => setConfirming(null)}
            >
              Cancel
            </Button>
          </div>
        </div>
      )}

      {!manage && onLeave && members !== null && !confirming && (
        <Button
          variant="secondary"
          size="sm"
          className={styles.leave}
          icon={<LogOut size={14} />}
          disabled={busyId !== null}
          onClick={() => setConfirming({ kind: "leave" })}
        >
          Leave canvas
        </Button>
      )}

      {/* Always rendered, so changes are announced. */}
      <p className={styles.status} role="status" aria-live="polite">
        {status}
      </p>
      {error && (
        <p className={modalStyles.error} role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

interface MemberRowProps {
  member: Member;
  isSelf: boolean;
  manage: boolean;
  busy: boolean;
  onRole(role: MemberRole): void;
  onRemove(): void;
}

function MemberRow({ member, isSelf, manage, busy, onRole, onRemove }: MemberRowProps) {
  const selectId = useId();
  const name = memberName(member.name);
  const color = colorForUser(member.userId);
  const editable = manage && member.role !== "OWNER";
  return (
    <li className={styles.row}>
      {/* Initials, like the presence list; the name is the visible text next to it. */}
      <span aria-hidden="true" className={styles.avatar}>
        <Avatar name={name} color={color} size="sm" />
      </span>
      <span className={styles.name}>
        {name}
        {isSelf && <span className={styles.you}> (you)</span>}
      </span>
      {editable ? (
        <>
          <Select<"EDITOR" | "VIEWER">
            id={selectId}
            label={`Role for ${name}`}
            hideLabel
            className={styles.role}
            options={[
              { value: "EDITOR", label: ROLE_LABELS.EDITOR },
              { value: "VIEWER", label: ROLE_LABELS.VIEWER },
            ]}
            value={member.role === "VIEWER" ? "VIEWER" : "EDITOR"}
            disabled={busy}
            onChange={onRole}
          />
          <Button
            variant="secondary"
            size="sm"
            className={styles.remove}
            disabled={busy}
            aria-label={`Remove ${name}`}
            onClick={onRemove}
          >
            Remove
          </Button>
        </>
      ) : (
        <Badge className={styles.roleText}>{ROLE_LABELS[member.role]}</Badge>
      )}
    </li>
  );
}
