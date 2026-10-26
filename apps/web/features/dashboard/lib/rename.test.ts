import { describe, expect, it } from "vitest";
import { createRenameSession } from "./rename";

describe("createRenameSession", () => {
  it("saves the trimmed title on Enter or blur when it changed", () => {
    expect(createRenameSession("Old").finish("enter", "  New ")).toEqual({
      kind: "save",
      title: "New",
    });
    expect(createRenameSession("Old").finish("blur", "New")).toEqual({
      kind: "save",
      title: "New",
    });
  });

  it("cancels on Escape, and a blur after Escape does not save", () => {
    const session = createRenameSession("Old");
    expect(session.finish("escape", "Changed")).toEqual({ kind: "cancel" });
    expect(session.finish("blur", "Changed")).toEqual({ kind: "ignore" });
  });

  it("saves once: a blur after Enter is ignored", () => {
    const session = createRenameSession("Old");
    expect(session.finish("enter", "New").kind).toBe("save");
    expect(session.finish("blur", "New")).toEqual({ kind: "ignore" });
  });

  it("reverts an empty, whitespace-only or too long title", () => {
    for (const draft of ["", "   ", "x".repeat(101)]) {
      for (const event of ["enter", "blur"] as const) {
        expect(createRenameSession("Old").finish(event, draft), `${event} ${draft}`).toEqual({
          kind: "cancel",
        });
      }
    }
  });

  it("does not save an unchanged title", () => {
    expect(createRenameSession("Same").finish("enter", " Same ")).toEqual({ kind: "cancel" });
    expect(createRenameSession("Same").finish("blur", "Same")).toEqual({ kind: "cancel" });
  });
});
