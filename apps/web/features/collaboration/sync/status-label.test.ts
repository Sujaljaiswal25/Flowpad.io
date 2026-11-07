import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDelayedStatus, SAVING_LABEL_DELAY_MS, STATUS_LABELS } from "./status-label";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("STATUS_LABELS", () => {
  it("has the label for every status", () => {
    expect(STATUS_LABELS).toEqual({
      connecting: "Connecting…",
      saving: "Saving…",
      saved: "All changes saved",
      offline: "Offline - changes will sync when you reconnect",
    });
  });
});

describe("createDelayedStatus", () => {
  it("shows saving only after it lasted 500 ms; a quick save never flashes it", () => {
    const shown: string[] = [];
    const delayed = createDelayedStatus("saved", (status) => shown.push(status));
    delayed.set("saving");
    vi.advanceTimersByTime(SAVING_LABEL_DELAY_MS - 1);
    delayed.set("saved");
    vi.advanceTimersByTime(1000);
    expect(shown).toEqual([]);

    delayed.set("saving");
    vi.advanceTimersByTime(SAVING_LABEL_DELAY_MS);
    expect(shown).toEqual(["saving"]);
    delayed.set("saved");
    expect(shown).toEqual(["saving", "saved"]);
  });

  it("shows offline and connecting at once, and dispose cancels the timer", () => {
    const shown: string[] = [];
    const delayed = createDelayedStatus("connecting", (status) => shown.push(status));
    delayed.set("offline");
    expect(shown).toEqual(["offline"]);
    delayed.set("saving");
    delayed.dispose();
    vi.advanceTimersByTime(1000);
    expect(shown).toEqual(["offline"]);
  });
});
