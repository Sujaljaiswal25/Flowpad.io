/** Resolves after the browser has painted, so a "Loading..." or "Exporting..." state shows. */
export function afterPaint(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
}
