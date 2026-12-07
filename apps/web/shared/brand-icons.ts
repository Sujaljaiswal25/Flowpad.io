/**
 * Colours for the places that cannot read CSS variables: the favicon and apple-touch-icon
 * files and <meta name="theme-color"> (U8). They are copies of tokens.css (tile --accent,
 * mark --accent-text, theme-color --bg-app); brand-icons.test.ts fails if they drift. This
 * file is on the colour-lint allow-list for that reason only.
 */
export const BRAND_ICON_COLORS = {
  light: { tile: "#0f766e", mark: "#ffffff" },
  dark: { tile: "#2dd4bf", mark: "#042f2e" },
} as const;

/** --bg-app per theme: the browser UI colour around the page. */
export const THEME_COLORS = { light: "#f7f7f8", dark: "#0e0e11" } as const;

export type BrandTheme = keyof typeof BRAND_ICON_COLORS;

/**
 * The Logo mark (shared/ui/Logo.tsx, same geometry) as a standalone SVG. square: the tile
 * fills the whole image with no rounding, for the apple-touch-icon (iOS rounds it itself).
 */
export function brandIconSvg(theme: BrandTheme, { square = false } = {}): string {
  const { tile, mark } = BRAND_ICON_COLORS[theme];
  const back = square
    ? `<rect width="24" height="24" fill="${tile}"/>`
    : `<rect x="1" y="1" width="22" height="22" rx="6" fill="${tile}"/>`;
  const line = `fill="none" stroke="${mark}" stroke-width="1.6"`;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24">` +
    back +
    `<rect x="5" y="5.5" width="6" height="5" rx="1.5" ${line}/>` +
    `<rect x="13" y="13.5" width="6" height="5" rx="1.5" ${line}/>` +
    `<path d="M8 10.5v5.5h5" ${line} stroke-linecap="round" stroke-linejoin="round"/>` +
    `</svg>`
  );
}
