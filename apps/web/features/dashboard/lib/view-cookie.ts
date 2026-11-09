// Dashboard grid or list choice (U5.2): stored ONLY in the plain cookie "dashboard-view",
// never localStorage. Same pattern as shared/ui/lib/theme-cookie.ts. Search, filter and
// sort are not remembered.

export const DASHBOARD_VIEWS = ["grid", "list"] as const;
export type DashboardView = (typeof DASHBOARD_VIEWS)[number];

export const DASHBOARD_VIEW_COOKIE = "dashboard-view";
const ONE_YEAR_SECONDS = 365 * 24 * 60 * 60;

function isView(value: string): value is DashboardView {
  return (DASHBOARD_VIEWS as readonly string[]).includes(value);
}

/** The view from a cookie header (document.cookie format); anything else is "grid". */
export function parseViewCookie(cookieHeader: string | undefined): DashboardView {
  for (const part of (cookieHeader ?? "").split(";")) {
    const pair = part.trim();
    if (!pair.startsWith(`${DASHBOARD_VIEW_COOKIE}=`)) continue;
    const value = pair.slice(DASHBOARD_VIEW_COOKIE.length + 1).trim();
    return isView(value) ? value : "grid";
  }
  return "grid";
}

/** The document.cookie string for a view. `secure` adds Secure (https pages). */
export function serializeViewCookie(view: DashboardView, { secure }: { secure: boolean }): string {
  const cookie = `${DASHBOARD_VIEW_COOKIE}=${view}; Path=/; Max-Age=${ONE_YEAR_SECONDS}; SameSite=Lax`;
  return secure ? `${cookie}; Secure` : cookie;
}
