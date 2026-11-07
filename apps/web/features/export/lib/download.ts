// Browser download of exported files (LLD 9). Export runs in the browser only.

const pad = (n: number) => String(n).padStart(2, "0");

/** excalclone-YYYY-MM-DD-HHmm.<extension>, in local time. */
export function exportFileName(date: Date, extension: string): string {
  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  return `excalclone-${day}-${pad(date.getHours())}${pad(date.getMinutes())}.${extension}`;
}

/** Saves `blob` as a file through a temporary anchor, then frees the object URL. */
export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.style.display = "none";
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  // Revoked on the next task: some browsers start the download only after click() returns.
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
