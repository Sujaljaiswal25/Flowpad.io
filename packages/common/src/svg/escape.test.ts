import { describe, expect, it } from "vitest";
import { escapeXml, sanitizeColor, sanitizeFontFamily } from "./escape.js";

describe("escapeXml", () => {
  it("escapes the five XML special characters", () => {
    expect(escapeXml(`a & b < c > d " e ' f`)).toBe("a &amp; b &lt; c &gt; d &quot; e &apos; f");
  });

  it("turns markup into text", () => {
    expect(escapeXml("</text><script>alert(1)</script>")).toBe(
      "&lt;/text&gt;&lt;script&gt;alert(1)&lt;/script&gt;",
    );
  });

  it("strips characters that are invalid in XML 1.0, keeping tab, newline and CR", () => {
    expect(escapeXml("a\u0000b\u0001c\u0008d\u000Be\u000Cf\u001Fg")).toBe("abcdefg");
    expect(escapeXml("tab\there\nnew\rline")).toBe("tab\there\nnew\rline");
    expect(escapeXml("x￾y￿z")).toBe("xyz");
  });

  it("strips lone surrogates but keeps valid pairs (emoji)", () => {
    expect(escapeXml("a\uD800b")).toBe("ab");
    expect(escapeXml("a\uDC00b")).toBe("ab");
    expect(escapeXml("end\uD83D")).toBe("end");
    expect(escapeXml("😀 ok")).toBe("😀 ok");
    expect(escapeXml("é ü 漢字")).toBe("é ü 漢字");
  });
});

describe("sanitizeColor", () => {
  const FALLBACK = "#1e1e1e";

  it.each([
    "#fff",
    "#ffff",
    "#1e1e1e",
    "#1E1E1E80",
    "rgb(0, 0, 0)",
    "rgba(76, 110, 245, 0.08)",
    "rgb(10% 20% 30% / 0.5)",
    "hsl(120, 50%, 50%)",
    "hsla(120deg 50% 50% / .5)",
    "transparent",
    "red",
    "White",
  ])("accepts %s", (color) => {
    expect(sanitizeColor(color, FALLBACK)).toBe(color);
  });

  it.each([
    'red" onload="alert(1)',
    "url(#x)",
    "url(javascript:alert(1))",
    "expression(alert(1))",
    "#12",
    "#12345",
    "rgb(0, 0, 0); fill: red",
    "rgb(a, b, c)",
    "rgb(1, 2, 3, 4, 5)",
    "notacolor",
    "",
    "var(--x)",
  ])("rejects %s", (color) => {
    expect(sanitizeColor(color, FALLBACK)).toBe(FALLBACK);
  });

  it("trims whitespace", () => {
    expect(sanitizeColor("  #abc  ", FALLBACK)).toBe("#abc");
  });
});

describe("sanitizeFontFamily", () => {
  it("keeps the editor's font stacks, without quotes", () => {
    expect(sanitizeFontFamily("Inter, system-ui, sans-serif")).toBe("Inter, system-ui, sans-serif");
    expect(sanitizeFontFamily("Georgia, 'Times New Roman', serif")).toBe(
      "Georgia, Times New Roman, serif",
    );
    expect(sanitizeFontFamily("ui-monospace, 'Cascadia Code', Menlo, monospace")).toBe(
      "ui-monospace, Cascadia Code, Menlo, monospace",
    );
  });

  it("strips quotes and anything outside the safe set", () => {
    expect(sanitizeFontFamily(`Arial" onload="alert(1)`)).toBe("Arial onloadalert1");
    expect(sanitizeFontFamily("a;b{c}<d>")).toBe("abcd");
  });

  it("falls back to the default stack when nothing is left", () => {
    expect(sanitizeFontFamily(`"'<>;`)).toBe("Inter, system-ui, sans-serif");
    expect(sanitizeFontFamily(" , , ")).toBe("Inter, system-ui, sans-serif");
  });
});
