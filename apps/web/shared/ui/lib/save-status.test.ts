import { describe, expect, it } from "vitest";
import type { SyncStatus } from "@/shared/sync/sync-adapter";
import {
  GUEST_SAVE_FAILED,
  GUEST_SAVED,
  GUEST_STORAGE_FULL,
  guestSaveStatus,
  saveStatusTone,
} from "./save-status";

const ALL: readonly SyncStatus[] = ["connecting", "saving", "saved", "offline"];

describe("saveStatusTone (signed-in header dot)", () => {
  it("saved green, saving amber, connecting gray, offline its own distinct pill", () => {
    expect(saveStatusTone("saved")).toBe("success");
    expect(saveStatusTone("saving")).toBe("warning");
    expect(saveStatusTone("offline")).toBe("offline");
    expect(saveStatusTone("connecting")).toBe("neutral");
  });

  it("has a tone for every status", () => {
    for (const status of ALL) expect(saveStatusTone(status)).toBeTruthy();
  });
});

describe("guestSaveStatus (/draw, the browser's localStorage)", () => {
  it("anything but offline reads Saved in this browser, in green", () => {
    for (const status of ["saved", "saving", "connecting"] as const) {
      expect(guestSaveStatus(status)).toEqual({
        label: GUEST_SAVED,
        tone: "success",
        alert: false,
      });
    }
    expect(GUEST_SAVED).toBe("Saved in this browser");
  });

  it("offline (storage cannot be written) reads Could not save in this browser, in amber", () => {
    expect(guestSaveStatus("offline")).toEqual({
      label: GUEST_SAVE_FAILED,
      tone: "warning",
      alert: true,
    });
    expect(GUEST_SAVE_FAILED).toBe("Could not save in this browser");
  });
});

describe("the storage-full message", () => {
  it("says what happened and what to do", () => {
    expect(GUEST_STORAGE_FULL).toBe(
      "Browser storage is full. Sign in to save bigger canvases or remove an image.",
    );
  });
});
