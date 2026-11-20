// The phone toolbar scrolls sideways (UI task U6.6). Selecting a tool by shortcut (R, Q, ...)
// must not leave the active button out of sight. Pure, so the arithmetic is unit tested.

/** The scrollLeft that brings an item fully into view (with a margin), else the current one. */
export function scrollLeftToReveal(
  view: { scrollLeft: number; clientWidth: number },
  item: { offsetLeft: number; offsetWidth: number },
  margin = 8,
): number {
  if (view.clientWidth <= 0) return view.scrollLeft;
  const left = item.offsetLeft - margin;
  const right = item.offsetLeft + item.offsetWidth + margin;
  if (left < view.scrollLeft) return Math.max(0, left);
  if (right > view.scrollLeft + view.clientWidth) return right - view.clientWidth;
  return view.scrollLeft;
}
