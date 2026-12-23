// Getting a file off the device (docs/verification.md §2):
// 1. navigator.share({files}) — called synchronously inside the tap handler,
//    because WebKit allows it only within 5 s of the tap. The file is built
//    from memory before this is called; nothing awaits before share().
// 2. Otherwise, in a browser tab or desktop window: an <a download>.
// 3. In an installed iOS app, where downloads do nothing: copy to clipboard.

export type DeliverOutcome = 'shared' | 'downloaded' | 'copied' | 'cancelled' | 'failed';

let sharing = false;

/** True in an installed Home Screen app on iOS (the only place navigator.standalone exists). */
export function isIosStandalone(): boolean {
  return (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

function isAbort(e: unknown): boolean {
  return e instanceof DOMException && e.name === 'AbortError';
}

export function downloadFiles(files: readonly File[]): void {
  for (const file of files) {
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.name;
    a.rel = 'noopener';
    a.hidden = true;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
}

function fallback(files: readonly File[], clipboardText: string | null): Promise<DeliverOutcome> {
  if (!isIosStandalone()) {
    try {
      downloadFiles(files);
      return Promise.resolve('downloaded');
    } catch {
      return Promise.resolve('failed');
    }
  }
  if (clipboardText !== null && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    return navigator.clipboard.writeText(clipboardText).then(
      () => 'copied' as const,
      () => 'failed' as const,
    );
  }
  return Promise.resolve('failed');
}

/**
 * Shares, downloads or copies the files. Must be called synchronously from a
 * user gesture. Taps while a share sheet is open are ignored ('cancelled').
 */
export function deliverFiles(files: readonly File[], clipboardText: string | null): Promise<DeliverOutcome> {
  if (sharing) return Promise.resolve('cancelled');
  const nav = navigator;
  let canShare: boolean;
  try {
    canShare = typeof nav.share === 'function' && typeof nav.canShare === 'function' && nav.canShare({ files: [...files] });
  } catch {
    canShare = false;
  }
  if (!canShare) return fallback(files, clipboardText);
  let p: Promise<void>;
  try {
    p = nav.share({ files: [...files] });
  } catch {
    return fallback(files, clipboardText);
  }
  sharing = true;
  return p.then(
    () => 'shared' as const,
    (e: unknown) => (isAbort(e) ? ('cancelled' as const) : fallback(files, clipboardText)),
  ).finally(() => {
    sharing = false;
  });
}
