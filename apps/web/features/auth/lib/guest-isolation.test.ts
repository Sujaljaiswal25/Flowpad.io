import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// Guests keep using /draw exactly as before: nothing on the guest path may load the
// session (no /auth/me request) or touch the API client. Static check over the sources
// that make up "/" and "/draw" (the root layout, the landing page, the draw route, the
// workspace and what it mounts, the shared UI and the sync code). The session lives only
// in app/(app)/layout.tsx.

const webRoot = fileURLToPath(new URL("../../../", import.meta.url));

function sourceFiles(path: string): string[] {
  const full = join(webRoot, path);
  if (statSync(full).isFile()) return [full];
  return readdirSync(full, { recursive: true, encoding: "utf8" })
    .filter((file) => /\.tsx?$/.test(file) && !file.endsWith(".test.ts"))
    .map((file) => join(full, file));
}

const GUEST_SOURCES = [
  "app/layout.tsx",
  "app/page.tsx",
  "app/draw",
  "features/workspace",
  "features/editor",
  "features/export",
  "features/devtools",
  "features/ai/components/AiSignInHint.tsx",
  "features/collaboration/sync",
  "shared/ui",
];
const FORBIDDEN = [
  /SessionProvider/,
  /useSession/,
  /\/auth\/me/,
  /shared\/api\/api-client/,
  /from "[^"]*api-client"/,
  // The signed-in account menu (sign out) comes only from the canvas page (U6.4).
  /from "@\/features\/(auth|shell)["/]/,
];

describe("guest path", () => {
  it("never loads the session or the API client", () => {
    const files = GUEST_SOURCES.flatMap(sourceFiles);
    expect(files.length).toBeGreaterThan(20);
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      for (const pattern of FORBIDDEN) {
        expect({ file, match: pattern.test(source) }).toEqual({ file, match: false });
      }
    }
  });

  it("keeps the session provider inside the signed-in route group only", () => {
    const layout = readFileSync(join(webRoot, "app/(app)/layout.tsx"), "utf8");
    expect(layout).toMatch(/SessionProvider/);
  });
});
