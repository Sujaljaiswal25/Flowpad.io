import { AI_MESSAGES, AI_PROMPT_MAX } from "@repo/common";
import type { CanvasElement } from "@repo/common";
import { describe, expect, it, vi } from "vitest";
import { ApiError, NETWORK_ERROR_MESSAGE } from "../api";
import { createEditorStore } from "../store/editor-store";
import type { InsertGeneratedResult } from "../store/editor-store";
import type { SyncAdapter } from "../sync/sync-adapter";
import { fakeMeasure } from "../test/fake-measure";
import { generatedDiagram } from "../test/generated-diagram";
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
} from "./ai-panel";

const RESETS_AT = "2026-10-25T00:00:00.000Z";
const BEFORE_RESET = Date.parse("2026-10-24T18:00:00.000Z");
const AFTER_RESET = Date.parse("2026-10-25T00:00:01.000Z");

describe("aiPanelVisible", () => {
  it.each([
    ["OWNER", true],
    ["EDITOR", true],
    ["VIEWER", false],
    [null, false],
  ] as const)("role %s: %s", (role, visible) => {
    expect(aiPanelVisible(role)).toBe(visible);
  });
});

describe("usageText", () => {
  it("shows what is left of the limit", () => {
    expect(usageText({ used: 3, limit: 15 })).toBe("12 of 15 left");
    expect(usageText({ used: 0, limit: 15 })).toBe("15 of 15 left");
  });

  it("never goes below 0", () => {
    expect(usageText({ used: 15, limit: 15 })).toBe("0 of 15 left");
    expect(usageText({ used: 16, limit: 15 })).toBe("0 of 15 left");
  });
});

describe("limitState", () => {
  it("is not limited without usage or below the limit", () => {
    expect(limitState(null, BEFORE_RESET)).toEqual({ limited: false });
    expect(limitState({ used: 14, limit: 15, resetsAt: RESETS_AT }, BEFORE_RESET)).toEqual({
      limited: false,
    });
  });

  it("is limited at the limit until resetsAt", () => {
    const usage = { used: 15, limit: 15, resetsAt: RESETS_AT };
    expect(limitState(usage, BEFORE_RESET)).toEqual({ limited: true, resetsAt: RESETS_AT });
    expect(limitState(usage, AFTER_RESET)).toEqual({ limited: false });
  });

  it("is limited with no reset time when it is not known yet", () => {
    expect(limitState({ used: 15, limit: 15 }, BEFORE_RESET)).toEqual({ limited: true });
  });
});

describe("limitMessage", () => {
  it("is the fixed message plus the reset time in the given zone", () => {
    expect(limitMessage(RESETS_AT, { locale: "en-GB", timeZone: "UTC" })).toBe(
      "You have reached your daily limit. Resets at 00:00.",
    );
    expect(limitMessage(RESETS_AT, { locale: "en-GB", timeZone: "Asia/Kolkata" })).toBe(
      "You have reached your daily limit. Resets at 05:30.",
    );
  });

  it("is the fixed message alone without a reset time", () => {
    expect(limitMessage(undefined)).toBe(AI_MESSAGES.dailyLimit);
  });
});

describe("msUntilReset", () => {
  it("waits until just after resetsAt, never less than 0 or more than a timer can hold", () => {
    expect(msUntilReset(RESETS_AT, Date.parse(RESETS_AT) - 5_000)).toBe(6_000);
    expect(msUntilReset(RESETS_AT, AFTER_RESET + 60_000)).toBe(0);
    expect(msUntilReset("2030-01-01T00:00:00.000Z", BEFORE_RESET)).toBe(2 ** 31 - 1);
  });
});

describe("usageFromLimitError", () => {
  it("reads { used, limit, resetsAt } from a DAILY_LIMIT_REACHED error", () => {
    const details = { used: 15, limit: 15, resetsAt: RESETS_AT };
    const error = new ApiError("DAILY_LIMIT_REACHED", 429, AI_MESSAGES.dailyLimit, details);
    expect(usageFromLimitError(error)).toEqual(details);
  });

  it("is null for bad details or any other error", () => {
    expect(
      usageFromLimitError(new ApiError("DAILY_LIMIT_REACHED", 429, "x", { used: "15" })),
    ).toBeNull();
    expect(usageFromLimitError(new ApiError("RATE_LIMITED", 429, "x"))).toBeNull();
    expect(usageFromLimitError(new Error("x"))).toBeNull();
  });
});

describe("aiErrorView", () => {
  it.each([
    ["AI_FAILED", 502, AI_MESSAGES.failed],
    ["AI_BUSY", 503, AI_MESSAGES.busy],
    ["NETWORK_ERROR", 0, NETWORK_ERROR_MESSAGE],
  ] as const)("%s offers Retry", (code, status, message) => {
    expect(aiErrorView(new ApiError(code, status, "server text"))).toEqual({
      kind: "error",
      message,
      retry: true,
    });
  });

  it.each([
    ["AI_UNAVAILABLE", 503, AI_MESSAGES.unavailable],
    ["RATE_LIMITED", 429, "Too many prompts. Wait a moment, then try again."],
    ["FORBIDDEN", 403, "You can no longer edit this canvas."],
    ["NOT_FOUND", 404, "You can no longer edit this canvas."],
    ["VALIDATION_ERROR", 400, `Describe the diagram in 1 to ${AI_PROMPT_MAX} characters.`],
    ["INTERNAL", 500, "Something went wrong. Please try again."],
  ] as const)("%s has a fixed message and no Retry", (code, status, message) => {
    expect(aiErrorView(new ApiError(code, status, "server text"))).toEqual({
      kind: "error",
      message,
      retry: false,
    });
  });

  it("DAILY_LIMIT_REACHED is the limit state", () => {
    expect(aiErrorView(new ApiError("DAILY_LIMIT_REACHED", 429, "x"))).toEqual({
      kind: "limit",
    });
  });

  it("a 401 is an expired session", () => {
    expect(aiErrorView(new ApiError("UNAUTHENTICATED", 401, "x"))).toEqual({ kind: "session" });
  });

  it("a non-ApiError never shows its own message", () => {
    expect(aiErrorView(new Error("prompt: secret plan"))).toEqual({
      kind: "error",
      message: "Something went wrong. Please try again.",
      retry: false,
    });
  });
});

describe("canSend", () => {
  const ready = { pending: false, limited: false, prompt: "CI/CD flow" };

  it("sends a valid prompt when idle and not limited", () => {
    expect(canSend(ready)).toBe(true);
  });

  it("ignores a second send while one is in flight", () => {
    expect(canSend({ ...ready, pending: true })).toBe(false);
  });

  it("refuses at the limit", () => {
    expect(canSend({ ...ready, limited: true })).toBe(false);
  });

  it("refuses an empty, blank or too long prompt", () => {
    expect(canSend({ ...ready, prompt: "" })).toBe(false);
    expect(canSend({ ...ready, prompt: "  \n " })).toBe(false);
    expect(canSend({ ...ready, prompt: "x".repeat(AI_PROMPT_MAX + 1) })).toBe(false);
    expect(canSend({ ...ready, prompt: "x".repeat(AI_PROMPT_MAX) })).toBe(true);
  });
});

describe("insertView", () => {
  const result = (status: InsertGeneratedResult["status"], count = 0, dropped = 0) => ({
    status,
    count,
    dropped,
  });

  it("says how many elements were inserted", () => {
    expect(insertView(result("inserted", 98))).toEqual({
      ok: true,
      message: "Inserted 98 elements",
    });
    expect(insertView(result("inserted", 1)).message).toBe("Inserted 1 element");
    expect(insertView(result("inserted", 5, 2)).message).toBe(
      "Inserted 5 elements (2 invalid elements skipped)",
    );
  });

  it.each(["busy", "readOnly", "notLoaded", "tooMany", "empty"] as const)(
    "%s is a clear refusal",
    (status) => {
      const view = insertView(result(status));
      expect(view.ok).toBe(false);
      expect(view.message.length).toBeGreaterThan(10);
    },
  );
});

describe("createGeneratedHolder", () => {
  const SIZE = { width: 1200, height: 800 };

  function editorStore() {
    const sent: CanvasElement[][] = [];
    const adapter: SyncAdapter = {
      status: "saved",
      load: async () => [],
      sendElements: (elements) => {
        sent.push(elements);
      },
      subscribeStatus: () => () => {},
      dispose: () => {},
    };
    const store = createEditorStore(adapter, { measureText: fakeMeasure, waitForLoad: true });
    store.getState().hydrate([]);
    store.getState().setRole("EDITOR");
    store.getState().setViewSize(SIZE);
    return { store, sent };
  }

  it("a double click inserts once: the held diagram is cleared synchronously", () => {
    const { store, sent } = editorStore();
    const holder = createGeneratedHolder();
    holder.hold(generatedDiagram(3));
    const insert = (elements: CanvasElement[]) => store.getState().insertGenerated(elements);
    expect(holder.insert(insert)?.status).toBe("inserted");
    expect(holder.held()).toBeNull();
    expect(holder.insert(insert)).toBeNull();
    expect(sent).toHaveLength(1);
    expect(store.getState().history.undoStack).toHaveLength(1);
  });

  it("ignores a call while an insert runs", () => {
    const holder = createGeneratedHolder();
    holder.hold(generatedDiagram(2));
    let inner: InsertGeneratedResult | null | undefined;
    const run = vi.fn((elements: CanvasElement[]): InsertGeneratedResult => {
      inner = holder.insert(run);
      return { status: "inserted", count: elements.length, dropped: 0 };
    });
    holder.insert(run);
    expect(inner).toBeNull();
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("keeps the diagram after a refusal, so Insert works later without a new prompt", () => {
    const { store, sent } = editorStore();
    const holder = createGeneratedHolder();
    const diagram = generatedDiagram(3);
    holder.hold(diagram);
    const insert = (elements: CanvasElement[]) => store.getState().insertGenerated(elements);
    store.getState().beginHistoryGroup(); // busy
    expect(holder.insert(insert)?.status).toBe("busy");
    expect(holder.held()).toBe(diagram);
    store.getState().endHistoryGroup();
    expect(holder.insert(insert)?.status).toBe("inserted");
    expect(sent).toHaveLength(1);
  });

  it("does nothing when nothing is held", () => {
    const run = vi.fn();
    expect(createGeneratedHolder().insert(run)).toBeNull();
    expect(run).not.toHaveBeenCalled();
  });
});
