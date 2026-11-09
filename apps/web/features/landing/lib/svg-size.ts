// Intrinsic size of an SVG file, read from its root <svg> tag, so the landing page can give
// the hero <img> a width and height (no layout shift). Pure: the caller reads the file.

export interface SvgSize {
  width: number;
  height: number;
}

const ROOT_TAG = /<svg\b[^>]*>/i;

function attribute(tag: string, name: string): string | undefined {
  const match = new RegExp(`\\s${name}\\s*=\\s*(["'])(.*?)\\1`, "i").exec(tag);
  return match?.[2]?.trim();
}

/** A positive length in px (or unitless); anything else (%, em, garbage) is undefined. */
function pixels(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const match = /^(\d+(?:\.\d+)?)(px)?$/i.exec(value);
  const number = match ? Number(match[1]) : NaN;
  return number > 0 ? number : undefined;
}

function viewBoxSize(value: string | undefined): SvgSize | null {
  if (!value) return null;
  const parts = value.split(/[\s,]+/).map(Number);
  const [, , width, height] = parts;
  if (parts.length !== 4 || !(width && width > 0) || !(height && height > 0)) return null;
  return { width, height };
}

/** Size from width/height in px, else from the viewBox, rounded to whole px; null if none. */
export function svgSize(text: string): SvgSize | null {
  const tag = ROOT_TAG.exec(text)?.[0];
  if (!tag) return null;
  const width = pixels(attribute(tag, "width"));
  const height = pixels(attribute(tag, "height"));
  const size = width && height ? { width, height } : viewBoxSize(attribute(tag, "viewBox"));
  return size ? { width: Math.round(size.width), height: Math.round(size.height) } : null;
}
