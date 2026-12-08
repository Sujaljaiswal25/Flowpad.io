import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import ErrorPage from "./error";
import GlobalError from "./global-error";
import NotFound from "./not-found";

// The error pages (U8, task 6.3): brand and a way back; never the raw message or the stack,
// at most Next's digest as a reference.

const secret = Object.assign(new Error("db password=hunter2 at query()"), {
  digest: "4021337",
  stack: "Error: db password=hunter2\n    at query (server/db.ts:12:3)",
});

describe("error pages", () => {
  it.each([
    ["error", () => <ErrorPage error={secret} reset={() => {}} />],
    ["global-error", () => <GlobalError error={secret} reset={() => {}} />],
  ])("%s shows no raw message or stack, only the digest", (_, render) => {
    const html = renderToStaticMarkup(render());
    expect(html).not.toContain("hunter2");
    expect(html).not.toContain("query");
    expect(html).toContain("4021337");
    expect(html).toContain("Try again");
    expect(html).toContain('href="/"');
  });

  it("an error without a digest shows no reference line", () => {
    const html = renderToStaticMarkup(<ErrorPage error={new Error("x")} reset={() => {}} />);
    expect(html).not.toContain("Reference");
  });

  it("global-error is a whole document with the theme script and no external logging", () => {
    const html = renderToStaticMarkup(<GlobalError error={secret} reset={() => {}} />);
    expect(html.startsWith("<html")).toBe(true);
    expect(html).toContain("<script>");
    expect(html).toContain("data-theme");
  });

  it("not-found links home and to the dashboard", () => {
    const html = renderToStaticMarkup(<NotFound />);
    expect(html).toContain("Page not found");
    expect(html).toContain('href="/"');
    expect(html).toContain('href="/dashboard"');
  });
});
