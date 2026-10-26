import {
  AI_MESSAGES,
  AI_PROMPT_MAX,
  aiPromptSchema,
  aiUsageResponseSchema,
  type AiUsageResponse,
  type CanvasElement,
  type Role,
} from "@repo/common";
import { ApiError, NETWORK_ERROR_MESSAGE } from "@/shared/api/api";
import type { InsertGeneratedResult } from "@/features/editor";

// The AI panel's rules (task 5.5, PRD AI-1, AI-3, 5.6). Every message here is fixed text:
// none of them ever quotes the prompt (CLAUDE.md rule 23).

/** Usage as the panel knows it: a successful generate only returns used and limit. */
export type AiUsageView = Pick<AiUsageResponse, "used" | "limit"> & { resetsAt?: string };

export type AiErrorView =
  { kind: "error"; message: string; retry: boolean } | { kind: "limit" } | { kind: "session" };

export type LimitState = { limited: false } | { limited: true; resetsAt?: string };

const GENERIC_MESSAGE = "Something went wrong. Please try again.";
const NO_ACCESS_MESSAGE = "You can no longer edit this canvas.";

/** setTimeout holds at most this many ms. */
const MAX_TIMER_MS = 2 ** 31 - 1;
/** Wait a little past resetsAt, so the server is surely on the new day. */
const RESET_SLACK_MS = 1_000;

/**
 * OWNER and EDITOR see the panel. VIEWER and `null` (a guest, or no room_state yet) do not.
 * Takes the store role only, never the page's GET role. UX only: the server checks again.
 */
export function aiPanelVisible(role: Role | null): boolean {
  return role === "OWNER" || role === "EDITOR";
}

/** "12 of 15 left". */
export function usageText({ used, limit }: Pick<AiUsageResponse, "used" | "limit">): string {
  return `${Math.max(0, limit - used)} of ${limit} left`;
}

/** Limited at the limit until `resetsAt` (still limited while the reset time is unknown). */
export function limitState(usage: AiUsageView | null, now: number): LimitState {
  if (!usage || usage.used < usage.limit) return { limited: false };
  if (usage.resetsAt === undefined) return { limited: true };
  if (now >= Date.parse(usage.resetsAt)) return { limited: false };
  return { limited: true, resetsAt: usage.resetsAt };
}

type TimeFormat = { locale?: string; timeZone?: string };

/** "You have reached your daily limit. Resets at 05:30." in local time by default. */
export function limitMessage(resetsAt: string | undefined, format: TimeFormat = {}): string {
  if (resetsAt === undefined) return AI_MESSAGES.dailyLimit;
  const time = new Intl.DateTimeFormat(format.locale, {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: format.timeZone,
  }).format(new Date(resetsAt));
  return `${AI_MESSAGES.dailyLimit} Resets at ${time}.`;
}

/** Delay for the timer that refetches usage once the limit resets. */
export function msUntilReset(resetsAt: string, now: number): number {
  const ms = Date.parse(resetsAt) + RESET_SLACK_MS - now;
  return Math.min(Math.max(0, ms), MAX_TIMER_MS);
}

/** The `{ used, limit, resetsAt }` details of a DAILY_LIMIT_REACHED, or null. */
export function usageFromLimitError(error: unknown): AiUsageResponse | null {
  if (!(error instanceof ApiError) || error.code !== "DAILY_LIMIT_REACHED") return null;
  const parsed = aiUsageResponseSchema.safeParse(error.details);
  return parsed.success ? parsed.data : null;
}

/** What the panel shows for a failed generate. Retry only where trying again can help. */
export function aiErrorView(error: unknown): AiErrorView {
  if (!(error instanceof ApiError))
    return { kind: "error", message: GENERIC_MESSAGE, retry: false };
  if (error.status === 401) return { kind: "session" };
  const fixed = (message: string, retry = false): AiErrorView => ({
    kind: "error",
    message,
    retry,
  });
  switch (error.code) {
    case "DAILY_LIMIT_REACHED":
      return { kind: "limit" };
    case "AI_FAILED":
      return fixed(AI_MESSAGES.failed, true);
    case "AI_BUSY":
      return fixed(AI_MESSAGES.busy, true);
    case "NETWORK_ERROR":
      return fixed(NETWORK_ERROR_MESSAGE, true);
    case "AI_UNAVAILABLE":
      return fixed(AI_MESSAGES.unavailable);
    case "RATE_LIMITED":
      return fixed("Too many prompts. Wait a moment, then try again.");
    case "FORBIDDEN":
    case "NOT_FOUND":
      return fixed(NO_ACCESS_MESSAGE);
    case "VALIDATION_ERROR":
      return fixed(`Describe the diagram in 1 to ${AI_PROMPT_MAX} characters.`);
    default:
      return fixed(GENERIC_MESSAGE);
  }
}

/** One request at a time, not at the limit, and a prompt the server will accept. */
export function canSend(input: { pending: boolean; limited: boolean; prompt: string }): boolean {
  return !input.pending && !input.limited && aiPromptSchema.safeParse(input.prompt).success;
}

/** What the panel says after an insert attempt; `ok`: the diagram was inserted. */
export interface InsertView {
  message: string;
  ok: boolean;
}

const plural = (n: number, word: string) => `${n} ${n === 1 ? word : `${word}s`}`;

/** Fixed text for every insertGenerated outcome (task 5.6). */
export function insertView({ status, count, dropped }: InsertGeneratedResult): InsertView {
  const skipped = dropped > 0 ? ` (${plural(dropped, "invalid element")} skipped)` : "";
  switch (status) {
    case "inserted":
      return { ok: true, message: `Inserted ${plural(count, "element")}${skipped}` };
    case "busy":
      return { ok: false, message: "Finish what you are doing on the canvas, then press Insert." };
    case "readOnly":
      return { ok: false, message: "You can only view this canvas, so nothing was inserted." };
    case "notLoaded":
      return { ok: false, message: "The canvas is not ready yet. Press Insert in a moment." };
    case "tooMany":
      return {
        ok: false,
        message: "The canvas is too full for this diagram. Delete something, then press Insert.",
      };
    case "empty":
      return { ok: false, message: `The diagram had nothing to insert${skipped}.` };
  }
}

/**
 * Holds a generated diagram until it is inserted, so a refused insert (busy, viewer) can be
 * tried again without spending another prompt. Synchronous on purpose: a successful insert
 * clears it at once, and a call while an insert runs is ignored, so a double click cannot
 * insert twice.
 */
export interface GeneratedHolder {
  held(): CanvasElement[] | null;
  hold(elements: CanvasElement[]): void;
  /** null: nothing held, or an insert is already running. */
  insert(run: (elements: CanvasElement[]) => InsertGeneratedResult): InsertGeneratedResult | null;
}

export function createGeneratedHolder(): GeneratedHolder {
  let elements: CanvasElement[] | null = null;
  let running = false;
  return {
    held: () => elements,
    hold: (next) => {
      elements = next;
    },
    insert: (run) => {
      if (running || !elements) return null;
      running = true;
      try {
        const result = run(elements);
        // Inserted, or nothing in it worth another try.
        if (result.status === "inserted" || result.status === "empty") elements = null;
        return result;
      } finally {
        running = false;
      }
    },
  };
}
