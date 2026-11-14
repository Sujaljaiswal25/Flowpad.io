import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SegmentedControl } from "./SegmentedControl";

// value={null} ("Mixed" in the style panel): nothing is checked, and no radio is taken out
// of the tab order, so the browser makes the group one Tab stop on its first radio (native
// radio-group behaviour when none is checked; arrow keys then move and pick).

const options = [
  { value: "a", label: "A" },
  { value: "b", label: "B" },
  { value: "c", label: "C" },
] as const;

const render = (value: "a" | "b" | "c" | null) =>
  renderToStaticMarkup(
    <SegmentedControl<"a" | "b" | "c">
      label="Pick"
      options={options}
      value={value}
      onChange={() => {}}
    />,
  );

describe("SegmentedControl with value null", () => {
  it("checks nothing and keeps every radio focusable (first one is the Tab stop)", () => {
    const html = render(null);
    expect(html.match(/type="radio"/g)).toHaveLength(3);
    expect(html).not.toMatch(/checked/);
    expect(html).not.toMatch(/tabindex/i);
    expect(html).not.toMatch(/disabled/);
    expect(html).toContain('role="radiogroup"');
    expect(html).toContain('aria-label="Pick"');
  });

  it("checks exactly the matching radio when a value is set", () => {
    expect(render("b").match(/checked=""/g)).toHaveLength(1);
  });
});
