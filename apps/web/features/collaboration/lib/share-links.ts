import { ApiError, NETWORK_ERROR_MESSAGE } from "@/shared/api/api";

// Pure helpers for the share dialog and the join page (task 4.3).

const DAY_MS = 86_400_000;

export const SHARE_EXPIRY_CHOICES = [
  { value: "never", label: "Never", days: null },
  { value: "1d", label: "1 day", days: 1 },
  { value: "7d", label: "7 days", days: 7 },
  { value: "30d", label: "30 days", days: 30 },
] as const;

export type ShareExpiryChoice = (typeof SHARE_EXPIRY_CHOICES)[number]["value"];

/** The `expiresAt` to send for a choice, counted from `now`; null means never. */
export function expiresAtFor(choice: ShareExpiryChoice, now: Date): string | null {
  const days = SHARE_EXPIRY_CHOICES.find((option) => option.value === choice)?.days ?? null;
  return days === null ? null : new Date(now.getTime() + days * DAY_MS).toISOString();
}

const DEFAULT_DATE_FORMAT = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

/** "Never expires", "Expires <date>" or "Expired on <date>" (same instant rule as the server). */
export function describeExpiry(
  expiresAt: string | null,
  now: Date,
  format: Intl.DateTimeFormat = DEFAULT_DATE_FORMAT,
): string {
  if (expiresAt === null) return "Never expires";
  const date = new Date(expiresAt);
  const text = format.format(date);
  return date.getTime() <= now.getTime() ? `Expired on ${text}` : `Expires ${text}`;
}

export const NOT_OWNER_MESSAGE = "Only the owner of this canvas can manage share links.";

export const SHARE_NOTE = "People who already joined keep access until you remove them.";

export const EDITOR_LINK_WARNING =
  "Anyone with the edit link can change or delete everything on this whole canvas.";

export const COPY_FAILED_MESSAGE = "Couldn't copy. Select the link and copy it yourself.";

/** The message for a failed share link call (403 and 404 mean "not the owner"). */
export function shareLinksErrorMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return NETWORK_ERROR_MESSAGE;
  if (error.status === 403 || error.status === 404) return NOT_OWNER_MESSAGE;
  return error.message;
}

export type JoinFailure =
  { kind: "invalid" } | { kind: "unauthenticated" } | { kind: "retry"; message: string };

/** How the join page reacts to a failed POST /share/:token/join. */
export function joinFailure(error: unknown): JoinFailure {
  if (!(error instanceof ApiError)) return { kind: "retry", message: NETWORK_ERROR_MESSAGE };
  if (error.code === "INVALID_LINK") return { kind: "invalid" };
  if (error.status === 401) return { kind: "unauthenticated" };
  return { kind: "retry", message: error.message };
}

export type CopyResult = "copied" | "failed";

/** Copies with the Async Clipboard API; a missing API or a rejection is "failed". */
export async function copyText(
  text: string,
  clipboard: Pick<Clipboard, "writeText"> | undefined,
): Promise<CopyResult> {
  if (!clipboard) return "failed";
  try {
    await clipboard.writeText(text);
    return "copied";
  } catch {
    return "failed";
  }
}
