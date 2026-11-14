/**
 * aria-keyshortcuts from tooltip keys ("Shift", "Z" -> "Shift+Z"). Keys holding "/" (the
 * "Ctrl/Cmd" hint) are not valid values, so the attribute is skipped until the platform
 * mapping exists (U6.5).
 */
export function ariaKeyShortcuts(keys: readonly string[] | undefined): string | undefined {
  if (!keys?.length || keys.some((key) => key.includes("/"))) return undefined;
  return keys.join("+");
}
