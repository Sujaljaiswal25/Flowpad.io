"use client";

import { AI_PROMPT_MAX, type CanvasElement } from "@repo/common";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { FormEvent, KeyboardEvent, MouseEvent } from "react";
import {
  aiErrorView,
  aiPanelVisible,
  canSend,
  createGeneratedHolder,
  insertView,
  limitMessage,
  limitState,
  msUntilReset,
  usageFromLimitError,
  usageText,
  type AiUsageView,
  type InsertView,
} from "../lib/ai-panel";
import { api } from "@/shared/api/api-client";
import { useEditorStore, useEditorStoreApi } from "@/features/editor";
import { useSession } from "@/features/auth";
import styles from "./AiPanel.module.css";

export const AI_PANEL_ID = "ai-panel";

interface AiPanelProps {
  canvasId: string;
  /** Closed: hidden with CSS, still mounted, so a request in flight and its result survive. */
  open: boolean;
  onClose(): void;
}

/**
 * The AI prompt card (task 5.5, PRD AI-1, AI-3, 5.6). Only OWNER and EDITOR (store role, from
 * room_state) get it; a downgrade to VIEWER unmounts it and drops whatever is in flight.
 * UX only: the server checks the role and the limit again.
 */
export function AiPanel(props: AiPanelProps) {
  const role = useEditorStore((state) => state.role);
  return aiPanelVisible(role) ? <AiPanelCard {...props} /> : null;
}

type ErrorState = { message: string; retry: boolean };

// The prompt lives only in this component's state and, for Retry, in a ref: never in the
// store, localStorage or a log (CLAUDE.md rule 23). A generated diagram is inserted at once
// (task 5.6); a refused insert keeps it here (holder) for the Insert button.
function AiPanelCard({ canvasId, open, onClose }: AiPanelProps) {
  const { rejectSession } = useSession();
  const store = useEditorStoreApi();
  const textareaId = useId();
  const counterId = useId();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const mountedRef = useRef(false);
  const pendingRef = useRef(false);
  const lastPromptRef = useRef<string | null>(null);
  const [holder] = useState(createGeneratedHolder);

  const [prompt, setPrompt] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ErrorState | null>(null);
  const [result, setResult] = useState<CanvasElement[] | null>(null);
  const [inserted, setInserted] = useState<InsertView | null>(null);
  const [usage, setUsage] = useState<AiUsageView | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const limit = limitState(usage, now);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const refreshUsage = useCallback(() => {
    api.getAiUsage().then(
      (next) => {
        if (!mountedRef.current) return;
        setUsage(next);
        setNow(Date.now());
      },
      (cause: unknown) => {
        // Any other failure keeps the line as it was.
        if (mountedRef.current && aiErrorView(cause).kind === "session") rejectSession();
      },
    );
  }, [rejectSession]);

  useEffect(() => {
    refreshUsage();
  }, [refreshUsage]);

  // While limited: refetch when the limit resets and when the tab comes back.
  const { limited } = limit;
  const resetsAt = limit.limited ? limit.resetsAt : undefined;
  useEffect(() => {
    if (!limited) return;
    if (resetsAt === undefined) refreshUsage();
    const timer =
      resetsAt === undefined
        ? undefined
        : setTimeout(
            () => {
              setNow(Date.now());
              refreshUsage();
            },
            msUntilReset(resetsAt, Date.now()),
          );
    const onVisibility = () => {
      if (document.visibilityState === "visible") refreshUsage();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [limited, resetsAt, refreshUsage]);

  useEffect(() => {
    if (open) textareaRef.current?.focus();
  }, [open]);

  // One commit, one undo step (CLAUDE.md rule 28). The holder ignores a second click.
  const insert = () => {
    const outcome = holder.insert((elements) => store.getState().insertGenerated(elements));
    if (!outcome) return;
    setResult(holder.held());
    setInserted(insertView(outcome));
  };

  const send = async (text: string) => {
    if (!canSend({ pending: pendingRef.current, limited, prompt: text })) return;
    pendingRef.current = true;
    lastPromptRef.current = text;
    setPending(true);
    setError(null);
    setInserted(null);
    try {
      const response = await api.generateDiagram(canvasId, text);
      if (!mountedRef.current) return;
      lastPromptRef.current = null;
      setPrompt("");
      setUsage((previous) => ({ ...response.usage, resetsAt: previous?.resetsAt }));
      setNow(Date.now());
      holder.hold(response.elements);
      insert();
      // The last slot: fetch the real reset time for the limit message.
      if (response.usage.used >= response.usage.limit) refreshUsage();
    } catch (cause) {
      if (!mountedRef.current) return;
      const view = aiErrorView(cause);
      if (view.kind === "session") {
        rejectSession();
        return;
      }
      if (view.kind === "limit") {
        const details = usageFromLimitError(cause);
        if (details) {
          setUsage(details);
          setNow(Date.now());
        } else {
          setError({ message: limitMessage(undefined), retry: false });
        }
      } else {
        setError({ message: view.message, retry: view.retry });
      }
      refreshUsage();
    } finally {
      pendingRef.current = false;
      if (mountedRef.current) setPending(false);
    }
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    void send(prompt);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      void send(prompt);
    } else if (event.key === "Escape") {
      closeFromKeyboard();
    }
  };

  // Closed from the keyboard (Escape, or Enter/Space on the close button): focus goes back to
  // the AI button (U9), not to the page. A mouse close leaves focus alone (overlay rule).
  const closeFromKeyboard = () => {
    onClose();
    document.querySelector<HTMLElement>(`[aria-controls="${AI_PANEL_ID}"]`)?.focus();
  };

  const retry = () => {
    if (lastPromptRef.current !== null) void send(lastPromptRef.current);
  };

  const status = pending ? "Generating..." : inserted?.ok ? inserted.message : "";
  const sendDisabled = !canSend({ pending, limited, prompt });

  return (
    <section
      id={AI_PANEL_ID}
      className={styles.card}
      aria-label="AI diagram"
      data-ui-overlay=""
      hidden={!open}
    >
      <div className={styles.top}>
        <h2 className={styles.heading}>Generate a diagram</h2>
        <button
          type="button"
          className={styles.close}
          aria-label="Close AI panel"
          onMouseDown={keepFocus}
          onClick={(event) => (event.detail === 0 ? closeFromKeyboard() : onClose())}
        >
          &times;
        </button>
      </div>
      <form onSubmit={onSubmit}>
        <label htmlFor={textareaId} className={styles.label}>
          Describe the diagram
        </label>
        <textarea
          ref={textareaRef}
          id={textareaId}
          className={styles.prompt}
          value={prompt}
          onChange={(event) => setPrompt(event.target.value)}
          onKeyDown={onKeyDown}
          maxLength={AI_PROMPT_MAX}
          rows={4}
          autoComplete="off"
          spellCheck
          disabled={limited}
          aria-describedby={counterId}
          placeholder="For example: CI/CD pipeline from commit to production"
        />
        <div className={styles.row}>
          <span id={counterId} className={styles.counter}>
            {prompt.length}/{AI_PROMPT_MAX}
          </span>
          {usage && <span className={styles.usage}>{usageText(usage)}</span>}
          <button
            type="submit"
            className={styles.send}
            disabled={sendDisabled}
            onMouseDown={keepFocus}
          >
            {pending ? "Generating..." : "Send"}
          </button>
        </div>
      </form>
      <p className={styles.status} role="status">
        {status}
      </p>
      {inserted && !inserted.ok && (
        <div className={styles.error} role="alert">
          <span>{inserted.message}</span>
          {result && (
            <button
              type="button"
              className={styles.retry}
              disabled={pending}
              onMouseDown={keepFocus}
              onClick={insert}
            >
              Insert
            </button>
          )}
        </div>
      )}
      {limited ? (
        <p className={styles.error} role="alert">
          {limitMessage(resetsAt)}
        </p>
      ) : (
        error && (
          <div className={styles.error} role="alert">
            <span>{error.message}</span>
            {error.retry && (
              <button
                type="button"
                className={styles.retry}
                disabled={pending}
                onMouseDown={keepFocus}
                onClick={retry}
              >
                Retry
              </button>
            )}
          </div>
        )
      )}
      <p className={styles.notice}>
        Prompts are processed by Google Gemini. Do not include confidential information.
      </p>
    </section>
  );
}

/** Overlay buttons never keep focus after a mouse click (Space must not press them). */
function keepFocus(event: MouseEvent) {
  event.preventDefault();
}
