import { Monitor, Moon, Sun } from "lucide-react";
import type { MenuEntry } from "./Menu";
import { THEME_LABELS, THEMES, type Theme } from "./lib/theme-cookie";

const THEME_ICONS = { light: Sun, system: Monitor, dark: Moon } satisfies Record<Theme, unknown>;

const isTheme = (value: string): value is Theme => (THEMES as readonly string[]).includes(value);

/**
 * The Theme row for a Menu (U5.1): Light, System, Dark as menuitemradio items with
 * aria-checked; choosing one keeps the menu open. Used by the user menu and the editor's
 * main menu.
 */
export function themeMenuEntry(
  preference: Theme,
  setPreference: (theme: Theme) => void,
): MenuEntry {
  return {
    kind: "radios",
    label: "Theme",
    value: preference,
    options: THEMES.map((theme) => {
      const Icon = THEME_ICONS[theme];
      return { value: theme, label: THEME_LABELS[theme], icon: <Icon size={14} /> };
    }),
    onChange: (value) => {
      if (isTheme(value)) setPreference(value);
    },
  };
}
