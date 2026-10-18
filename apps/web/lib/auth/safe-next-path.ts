import { isAuthPage, SIGNED_IN_HOME } from "./route-rules";

export const DEFAULT_NEXT_PATH = SIGNED_IN_HOME;

const MAX_LENGTH = 2048;
const BASE = "http://next-path.invalid";

function isPlainRelativePath(value: string): boolean {
  return (
    value.startsWith("/") &&
    !value.startsWith("//") &&
    !value.includes("\\") &&
    // Browsers drop tabs and newlines in URLs, so "/\t/evil.com" would become "//evil.com".
    // eslint-disable-next-line no-control-regex
    !/[\u0000-\u001f\u007f]/.test(value)
  );
}

/**
 * The redirect target after sign-in: `raw` if it is a same-origin relative path starting
 * with a single "/", otherwise /dashboard. Also rejects values that only become unsafe
 * after one more percent-decoding (%2F%2F, %5C), very long values, and /signin or
 * /signup. Applied on the server page and again right before navigating.
 */
export function safeNextPath(raw: unknown): string {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > MAX_LENGTH) {
    return DEFAULT_NEXT_PATH;
  }
  let decoded: string;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    return DEFAULT_NEXT_PATH;
  }
  if (!isPlainRelativePath(raw) || !isPlainRelativePath(decoded)) return DEFAULT_NEXT_PATH;

  const url = new URL(raw, BASE);
  if (url.origin !== BASE || isAuthPage(url.pathname)) return DEFAULT_NEXT_PATH;
  return url.pathname + url.search + url.hash;
}
