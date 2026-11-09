/**
 * Keyboard navigation inside a menu (role="menu"). Pure: the caller passes which items can
 * take focus (false for separators and disabled items) and moves focus itself.
 */

export function firstFocusable(focusable: readonly boolean[]): number {
  return focusable.indexOf(true);
}

export function lastFocusable(focusable: readonly boolean[]): number {
  return focusable.lastIndexOf(true);
}

function step(focusable: readonly boolean[], current: number, direction: 1 | -1): number {
  const count = focusable.length;
  if (firstFocusable(focusable) === -1) return -1;
  if (current < 0 || current >= count) {
    return direction === 1 ? firstFocusable(focusable) : lastFocusable(focusable);
  }
  for (let offset = 1; offset <= count; offset += 1) {
    const index = (current + direction * offset + count * 2) % count;
    if (focusable[index]) return index;
  }
  return -1;
}

/**
 * The item to focus after `key` (ArrowDown and ArrowUp wrap; Home and End go to the ends),
 * -1 when nothing can take focus, or null when the key is not menu navigation, so the
 * caller leaves the event alone.
 */
export function nextMenuIndex(
  focusable: readonly boolean[],
  current: number,
  key: string,
): number | null {
  switch (key) {
    case "ArrowDown":
      return step(focusable, current, 1);
    case "ArrowUp":
      return step(focusable, current, -1);
    case "Home":
      return firstFocusable(focusable);
    case "End":
      return lastFocusable(focusable);
    default:
      return null;
  }
}
