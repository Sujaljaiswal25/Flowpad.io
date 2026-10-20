import { describe, expect, it } from "vitest";
import {
  colorForUser,
  contrastRatio,
  PRESENCE_COLORS,
  readableTextColor,
  sanitizeDisplayName,
} from "./presence.js";

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

const linear = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

/** WCAG 2 relative luminance. */
function luminance(hex: string): number {
  const [r = 0, g = 0, b = 0] = channels(hex).map(linear);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const contrastWithWhite = (hex: string) => 1.05 / (luminance(hex) + 0.05);

/** CIE L*a*b* (D65), for a CIE76 distance between two colors. */
function lab(hex: string): [number, number, number] {
  const [r = 0, g = 0, b = 0] = channels(hex).map(linear);
  const x = (r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047;
  const y = r * 0.2126 + g * 0.7152 + b * 0.0722;
  const z = (r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883;
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
}

const distance = (a: string, b: string) => {
  const [l1, a1, b1] = lab(a);
  const [l2, a2, b2] = lab(b);
  return Math.hypot(l1 - l2, a1 - a2, b1 - b2);
};

// Computed once with an independent BigInt FNV-1a.
const PINNED = { alice: "#495057", cuid: "#862e9c" };

const ids = (count: number) => Array.from({ length: count }, (_, i) => `cmb${i.toString(36)}user`);

describe("PRESENCE_COLORS", () => {
  it("has about 10 distinct hex colors", () => {
    expect(PRESENCE_COLORS.length).toBe(10);
    expect(new Set(PRESENCE_COLORS).size).toBe(PRESENCE_COLORS.length);
    for (const color of PRESENCE_COLORS) expect(color).toMatch(/^#[0-9a-f]{6}$/);
  });

  it("every color carries white initials at 4.5:1 or more (WCAG AA)", () => {
    for (const color of PRESENCE_COLORS) {
      expect(contrastWithWhite(color), color).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("any two colors are clearly apart (CIE76 distance of 20 or more)", () => {
    // The hash puts any two colors side by side, so every pair is checked, not just neighbors.
    for (const [i, a] of PRESENCE_COLORS.entries()) {
      for (const b of PRESENCE_COLORS.slice(i + 1)) {
        expect(distance(a, b), `${a} vs ${b}`).toBeGreaterThanOrEqual(20);
      }
    }
  });
});

describe("colorForUser", () => {
  it("is stable for the same id", () => {
    for (const id of ids(50)) expect(colorForUser(id)).toBe(colorForUser(id.slice()));
  });

  it("is stable across sessions (pinned values: a hash change would recolor everyone)", () => {
    expect(colorForUser("alice")).toBe(PINNED.alice);
    expect(colorForUser("cmb1x2y3z0000abcd1234efgh")).toBe(PINNED.cuid);
  });

  it("always returns a palette color, also for odd ids", () => {
    for (const id of [...ids(100), "", "x", "🙂", "a".repeat(10_000)]) {
      expect(PRESENCE_COLORS).toContain(colorForUser(id));
    }
  });

  it("spreads ids across the whole palette", () => {
    const all = ids(500);
    const counts = new Map<string, number>();
    for (const id of all) {
      const color = colorForUser(id);
      counts.set(color, (counts.get(color) ?? 0) + 1);
    }
    expect(counts.size).toBe(PRESENCE_COLORS.length);
    const fair = all.length / PRESENCE_COLORS.length;
    for (const count of counts.values()) expect(count).toBeLessThanOrEqual(2 * fair);
  });

  it("gives similar ids different colors", () => {
    const colors = new Set(["user1", "user2", "user3", "user4"].map(colorForUser));
    expect(colors.size).toBeGreaterThan(1);
  });
});

describe("contrastRatio", () => {
  it("matches the WCAG values for black and white", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrastRatio("#ffffff", "#ffffff")).toBeCloseTo(1, 5);
    expect(contrastRatio("#777777", "#ffffff")).toBeCloseTo(contrastWithWhite("#777777"), 5);
  });

  it("is symmetric and accepts upper case and #rgb", () => {
    expect(contrastRatio("#FFF", "#1E1E1E")).toBeCloseTo(contrastRatio("#1e1e1e", "#ffffff"), 5);
  });
});

describe("readableTextColor", () => {
  it("gives white on every palette color, at 4.5:1 or more", () => {
    for (const color of PRESENCE_COLORS) {
      const text = readableTextColor(color);
      expect(text, color).toBe("#ffffff");
      expect(contrastRatio(text, color)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("gives dark text on light backgrounds, also at 4.5:1 or more", () => {
    for (const color of ["#ffd43b", "#ffffff", "#a5d8ff", "#8ce99a"]) {
      const text = readableTextColor(color);
      expect(text, color).toBe("#1e1e1e");
      expect(contrastRatio(text, color)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("falls back to dark text for something that is not a hex color", () => {
    expect(readableTextColor("red")).toBe("#1e1e1e");
    expect(readableTextColor("#12345g")).toBe("#1e1e1e");
  });
});

describe("sanitizeDisplayName", () => {
  it("keeps ordinary names, emoji and other scripts as they are", () => {
    for (const name of [
      "Asha Rao",
      "\ud83d\udc69\u200d\ud83d\udcbb Coder",
      "𝒜lice",
      "محمد",
      "e\u0301mile",
    ]) {
      expect(sanitizeDisplayName(name)).toBe(name);
    }
  });

  it("removes the bidi marks LRM, RLM and ALM", () => {
    expect(sanitizeDisplayName("‏Asha‎؜")).toBe("Asha");
  });

  it("removes control characters (C0, DEL, C1) and trims", () => {
    expect(sanitizeDisplayName("A\u0000s\u0007h\u001ba\u007f\u0085\u009f")).toBe("Asha");
    expect(sanitizeDisplayName("Ben\n\tRao")).toBe("BenRao");
    expect(sanitizeDisplayName("  Ben  ")).toBe("Ben");
  });

  it("removes bidi embeddings, overrides and isolates (U+202A-202E, U+2066-2069)", () => {
    const tricky = "\u202aA\u202bs\u202ch\u202da\u202e \u2066R\u2067a\u2068o\u2069";
    expect(sanitizeDisplayName(tricky)).toBe("Asha Rao");
    expect(sanitizeDisplayName("evil\u202egnp.exe")).toBe("evilgnp.exe");
  });

  it("keeps the zero-width joiner inside emoji sequences", () => {
    expect(sanitizeDisplayName("\ud83d\udc69\u200d\ud83d\udcbb")).toBe(
      "\ud83d\udc69\u200d\ud83d\udcbb",
    );
  });

  it("can end up empty", () => {
    expect(sanitizeDisplayName("\u202e\u0000 ")).toBe("");
  });
});
