// Saving bytes the page made (DESIGN §2.2): a blob URL on an <a download>. Not a network
// request; the bytes never leave the browser.

// Some browsers start the download after the click returns; revoking at once can cancel it.
const REVOKE_AFTER_MS = 40_000;

export function download(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_AFTER_MS);
}
