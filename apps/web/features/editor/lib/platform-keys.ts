// Key names for the shortcuts dialog. SHORTCUTS keeps one neutral display string
// ("Ctrl/Cmd+Shift+Z"); this turns its keys into what the user's keyboard shows.

/**
 * True for Apple platforms. The caller passes the platform string:
 * `navigator.userAgentData?.platform ?? navigator.platform`.
 */
export function isMacPlatform(platform: string): boolean {
  return /mac|iphone|ipad|ipod/i.test(platform);
}

const MAC_KEYS: Record<string, string> = { "Ctrl/Cmd": "⌘", Alt: "⌥", Shift: "⇧" };
const OTHER_KEYS: Record<string, string> = { "Ctrl/Cmd": "Ctrl" };

/** Cmd, Option and Shift symbols on a Mac; Ctrl and Alt words elsewhere; other keys unchanged. */
export function platformKeys(keys: readonly string[], mac: boolean): string[] {
  const names = mac ? MAC_KEYS : OTHER_KEYS;
  return keys.map((key) => names[key] ?? key);
}
