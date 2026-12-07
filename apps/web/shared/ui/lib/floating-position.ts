/**
 * Where a menu or tooltip goes (position: fixed, viewport px) so it is never clipped: it
 * flips to the other side of the trigger when its side has no room, and is clamped inside
 * the viewport with a margin. Pure.
 */

export type FloatingPlacement =
  "bottom-start" | "bottom-end" | "top-start" | "top-end" | "top" | "bottom";

/** Space between the trigger and the floating box. */
export const FLOATING_GAP = 4;
/** Minimum distance from the viewport edges. */
export const FLOATING_MARGIN = 8;

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}
interface Size {
  width: number;
  height: number;
}

const FLIP: Record<FloatingPlacement, FloatingPlacement> = {
  "bottom-start": "top-start",
  "bottom-end": "top-end",
  "top-start": "bottom-start",
  "top-end": "bottom-end",
  top: "bottom",
  bottom: "top",
};

const clamp = (value: number, min: number, max: number) =>
  max < min ? min : Math.min(Math.max(value, min), max);

export function floatingPosition(
  anchor: Box,
  floating: Size,
  viewport: Size,
  placement: FloatingPlacement,
): { left: number; top: number; placement: FloatingPlacement } {
  const above = anchor.top - FLOATING_GAP - FLOATING_MARGIN;
  const below = viewport.height - (anchor.top + anchor.height) - FLOATING_GAP - FLOATING_MARGIN;
  const wantsTop = placement.startsWith("top");
  const fits = floating.height <= (wantsTop ? above : below);
  const otherFits = floating.height <= (wantsTop ? below : above);
  const otherIsBigger = (wantsTop ? below : above) > (wantsTop ? above : below);
  const actual = !fits && (otherFits || otherIsBigger) ? FLIP[placement] : placement;

  const onTop = actual.startsWith("top");
  const rawTop = onTop
    ? anchor.top - FLOATING_GAP - floating.height
    : anchor.top + anchor.height + FLOATING_GAP;

  const rawLeft = actual.endsWith("-end")
    ? anchor.left + anchor.width - floating.width
    : actual.endsWith("-start")
      ? anchor.left
      : anchor.left + anchor.width / 2 - floating.width / 2;

  return {
    left: clamp(rawLeft, FLOATING_MARGIN, viewport.width - FLOATING_MARGIN - floating.width),
    top: clamp(rawTop, FLOATING_MARGIN, viewport.height - FLOATING_MARGIN - floating.height),
    placement: actual,
  };
}

/**
 * The floating box's layout size. Unlike getBoundingClientRect it ignores transforms, so the
 * opening animation (a slide and a slight scale, U8) never changes where the box is placed,
 * also when a scroll or resize places it again mid-animation.
 */
export function layoutSize(element: HTMLElement): Size {
  return { width: element.offsetWidth, height: element.offsetHeight };
}

/** The side of the trigger a placement ends up on: the opening animation comes from there. */
export function floatingSide(placement: FloatingPlacement): "top" | "bottom" {
  return placement.startsWith("top") ? "top" : "bottom";
}
