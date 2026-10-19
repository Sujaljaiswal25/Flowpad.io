import { createElement } from "@repo/common";
import { describe, expect, it } from "vitest";
import { isEditorIdle } from "./editor-idle";

const idle = {
  draft: null,
  move: null,
  transform: null,
  pointEdit: null,
  textEdit: null,
  erase: null,
  historyGroup: null,
};

describe("isEditorIdle", () => {
  it("is idle with no gesture, text edit or history group", () => {
    expect(isEditorIdle(idle)).toBe(true);
  });

  it("is busy during any gesture, a text edit or an open history group", () => {
    const busy: Partial<Record<keyof typeof idle, unknown>>[] = [
      { draft: createElement({ type: "rectangle" }) },
      { move: {} },
      { transform: {} },
      { pointEdit: {} },
      { textEdit: {} },
      { erase: {} },
      { historyGroup: { entry: null } },
    ];
    for (const patch of busy) expect(isEditorIdle({ ...idle, ...patch } as never)).toBe(false);
  });
});
