"use client";

import type { ShareLinkResponse, ShareLinkRole } from "@repo/common";
import { useEffect, useId, useRef, useState } from "react";
import { ApiError } from "../../lib/api";
import { api } from "../../lib/api-client";
import {
  COPY_FAILED_MESSAGE,
  copyText,
  describeExpiry,
  EDITOR_LINK_WARNING,
  expiresAtFor,
  SHARE_EXPIRY_CHOICES,
  SHARE_NOTE,
  shareLinksErrorMessage,
  type ShareExpiryChoice,
} from "../../lib/share/share-links";
import { useSession } from "../auth/SessionProvider";
import { Modal } from "../editor/Modal";
import modalStyles from "../editor/Modal.module.css";
import { MembersList } from "./MembersList";
import styles from "./ShareDialog.module.css";

type Links = Record<ShareLinkRole, ShareLinkResponse | null>;

const ROWS: { role: ShareLinkRole; label: string }[] = [
  { role: "VIEWER", label: "Anyone with the link can view" },
  { role: "EDITOR", label: "Anyone with the link can edit" },
];

const toLinks = (list: ShareLinkResponse[]): Links => ({
  VIEWER: list.find((link) => link.role === "VIEWER") ?? null,
  EDITOR: list.find((link) => link.role === "EDITOR") ?? null,
});

/**
 * Share links for the OWNER (task 4.3): one switch per role. On creates the link, Off
 * revokes it, Reset replaces the token in one server transaction. The server checks the
 * role; a non-owner sees a friendly message. Tokens live only in this component's state.
 * Below the links: the members, with a role select and Remove for each (task 4.5).
 */
export function ShareDialog({ canvasId, onClose }: { canvasId: string; onClose(): void }) {
  const { rejectSession, user } = useSession();
  const [links, setLinks] = useState<Links | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let current = true;
    api.listShareLinks(canvasId).then(
      ({ links: list }) => {
        if (current) setLinks(toLinks(list));
      },
      (error: unknown) => {
        if (!current) return;
        if (error instanceof ApiError && error.status === 401) rejectSession();
        else setLoadError(shareLinksErrorMessage(error));
      },
    );
    return () => {
      current = false;
    };
  }, [canvasId, rejectSession]);

  const setLink = (role: ShareLinkRole, link: ShareLinkResponse | null) =>
    setLinks((previous) => (previous ? { ...previous, [role]: link } : previous));

  return (
    <div className={styles.layer}>
      <Modal
        title="Share canvas"
        onClose={onClose}
        className={styles.dialog}
        initialFocusRef={loadError ? closeRef : undefined}
        focusKey={links === null ? "loading" : "ready"}
        footer={
          <button ref={closeRef} type="button" className={modalStyles.button} onClick={onClose}>
            Done
          </button>
        }
      >
        {loadError ? (
          <p className={modalStyles.error} role="alert">
            {loadError}
          </p>
        ) : links === null ? (
          <p className={modalStyles.text} role="status">
            Loading share links…
          </p>
        ) : (
          <>
            {ROWS.map(({ role, label }) => (
              <ShareLinkRow
                key={role}
                canvasId={canvasId}
                role={role}
                label={label}
                link={links[role]}
                onChange={(link) => setLink(role, link)}
                onUnauthenticated={rejectSession}
              />
            ))}
            <p className={styles.note}>{SHARE_NOTE}</p>
          </>
        )}
        {user && (
          <MembersList
            canvasId={canvasId}
            currentUserId={user.id}
            manage
            onUnauthenticated={rejectSession}
          />
        )}
      </Modal>
    </div>
  );
}

interface ShareLinkRowProps {
  canvasId: string;
  role: ShareLinkRole;
  label: string;
  link: ShareLinkResponse | null;
  onChange(link: ShareLinkResponse | null): void;
  onUnauthenticated(): void;
}

function ShareLinkRow({
  canvasId,
  role,
  label,
  link,
  onChange,
  onUnauthenticated,
}: ShareLinkRowProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copyStatus, setCopyStatus] = useState("");
  const [copyFailed, setCopyFailed] = useState(false);
  const [expiry, setExpiry] = useState<ShareExpiryChoice>("never");
  const fieldRef = useRef<HTMLInputElement>(null);
  const labelId = useId();
  const expiryId = useId();
  const on = link !== null;

  async function run(action: () => Promise<ShareLinkResponse | null>) {
    setBusy(true);
    setError(null);
    setCopyStatus("");
    setCopyFailed(false);
    try {
      onChange(await action());
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 401) onUnauthenticated();
      else setError(shareLinksErrorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  const issue = (reset: boolean) =>
    run(() =>
      api.createShareLink(canvasId, {
        role,
        expiresAt: expiresAtFor(expiry, new Date()),
        ...(reset ? { reset: true } : {}),
      }),
    );

  const toggle = () => {
    if (!link) return void issue(false);
    void run(async () => {
      await api.revokeShareLink(canvasId, link.id);
      return null;
    });
  };

  const copy = async () => {
    if (!link) return;
    const result = await copyText(link.url, navigator.clipboard);
    setCopyFailed(result === "failed");
    setCopyStatus(result === "copied" ? "Copied" : "");
    if (result === "failed") fieldRef.current?.focus();
  };

  return (
    <section className={styles.row} aria-labelledby={labelId}>
      <div className={styles.rowHead}>
        <span id={labelId} className={styles.rowLabel}>
          {label}
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-labelledby={labelId}
          className={styles.switch}
          disabled={busy}
          onClick={toggle}
        >
          <span className={styles.switchText}>{on ? "On" : "Off"}</span>
        </button>
      </div>

      {role === "EDITOR" && <p className={styles.warning}>{EDITOR_LINK_WARNING}</p>}

      <div className={styles.expiry}>
        <label htmlFor={expiryId}>{on ? "Expiry after reset" : "Link expires"}</label>
        <select
          id={expiryId}
          value={expiry}
          disabled={busy}
          onChange={(event) => setExpiry(event.target.value as ShareExpiryChoice)}
        >
          {SHARE_EXPIRY_CHOICES.map((choice) => (
            <option key={choice.value} value={choice.value}>
              {choice.label}
            </option>
          ))}
        </select>
      </div>

      {link && (
        <>
          <div className={styles.linkLine}>
            <input
              ref={fieldRef}
              className={styles.url}
              type="text"
              readOnly
              value={link.url}
              aria-label={`${label}: link`}
              onFocus={(event) => event.currentTarget.select()}
            />
            <button type="button" className={modalStyles.button} onClick={copy}>
              Copy
            </button>
          </div>
          <div className={styles.linkMeta}>
            <span>{describeExpiry(link.expiresAt, new Date())}</span>
            <button
              type="button"
              className={styles.reset}
              disabled={busy}
              onClick={() => void issue(true)}
            >
              Reset link
            </button>
          </div>
        </>
      )}

      {/* Always rendered, so screen readers announce the change. */}
      <p className={styles.copied} role="status" aria-live="polite">
        {copyStatus}
      </p>
      {copyFailed && (
        <p className={modalStyles.error} role="alert">
          {COPY_FAILED_MESSAGE}
        </p>
      )}
      {error && (
        <p className={modalStyles.error} role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
