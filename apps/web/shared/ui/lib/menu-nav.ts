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

/**
 * Inside a radio row of a menu (menuitemradio items in one role="group"): ArrowRight and
 * ArrowLeft move to the next or previous focusable radio of the same row, wrapping.
 * `groups[i]` is the row of slot i (null outside a row). Null when the key is not row
 * navigation or the focused slot is not in a row; ArrowDown and ArrowUp stay with
 * nextMenuIndex, which treats each radio as a menu item.
 */
export function nextRadioIndex(
  groups: readonly (number | null)[],
  focusable: readonly boolean[],
  current: number,
  key: string,
): number | null {
  if (key !== "ArrowRight" && key !== "ArrowLeft") return null;
  const group = groups[current];
  if (group === null || group === undefined) return null;
  const row = groups.flatMap((g, index) => (g === group && focusable[index] ? [index] : []));
  const position = row.indexOf(current);
  if (position === -1) return null;
  const offset = key === "ArrowRight" ? 1 : -1;
  return row[(position + offset + row.length) % row.length] ?? null;
}
