// Device checklist (docs/verification.md): the checks and their results,
// built with plain DOM (textContent only, no inline styles, no network
// calls). Rendered by the standalone page (diag.html, for when the app itself
// cannot start) and by the Device Diagnostics page pushed in Settings. Styles
// are in diag.css, scoped to `.diag`.

export interface DiagnosticsOptions {
  /** Show the "Lekka diagnostics" heading (the standalone page); the pushed page has its own. */
  readonly title?: boolean;
}

/** Whether location was already read since the app was opened (the page can be left and reopened). */
let locationCheckedThisLaunch = false;

/** Builds the checklist into `root` and starts the automatic checks. Returns a cleanup. */
export function renderDiagnostics(root: HTMLElement, opts: DiagnosticsOptions = {}): () => void {
  const results = new Map<string, string>();
  const outputs = new Map<string, HTMLElement>();

  function fmt(v: unknown): string {
    if (typeof v === 'string') return v;
    if (v === undefined) return 'undefined';
    try {
      return JSON.stringify(v);
    } catch {
      return String(v);
    }
  }

  function report(key: string, value: unknown): void {
    const text = fmt(value);
    results.set(key, text);
    const node = outputs.get(key);
    if (node) node.textContent = `${key}: ${text}`;
  }

  function el<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    text?: string,
    parent?: HTMLElement,
  ): HTMLElementTagNameMap[K] {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    parent?.appendChild(node);
    return node;
  }

  function section(title: string, intro?: string): HTMLElement {
    el('h2', title, root);
    if (intro) el('p', intro, root);
    return el('div', undefined, root);
  }

  /** A result line, created once, updated by report(). */
  function lines(box: HTMLElement, keys: string[]): void {
    for (const key of keys) {
      outputs.set(key, el('pre', `${key}: (not run)`, box));
      results.set(key, '(not run)');
    }
  }

  function errName(e: unknown): string {
    return e instanceof Error ? `${e.name}: ${e.message}` : String(e);
  }

  function button(box: HTMLElement, label: string, run: () => void | Promise<void>, primary = false): void {
    const b = el('button', label, box);
    b.type = 'button';
    if (primary) b.className = 'primary';
    b.addEventListener('click', () => {
      void Promise.resolve(run()).catch((e: unknown) => report('error', errName(e)));
    });
  }

  const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

  function stats(ms: number[]): { n: number; p50: number; p95: number; min: number; max: number } {
    const s = [...ms].sort((a, b) => a - b);
    const at = (q: number): number => s[Math.min(s.length - 1, Math.floor(q * s.length))] ?? NaN;
    const r = (x: number): number => Math.round(x * 100) / 100;
    return { n: s.length, p50: r(at(0.5)), p95: r(at(0.95)), min: r(s[0] ?? NaN), max: r(s[s.length - 1] ?? NaN) };
  }

  // ---------- Header ----------
  if (opts.title !== false) el('h1', 'Lekka diagnostics', root);
  el('p', 'Device checklist. Nothing here touches your real data or the network.', root);
  const top = el('div', undefined, root);
  const copyStatus = el('pre', 'Copy: idle', top);

  async function copyResults(): Promise<void> {
    const text = [...results.entries()].map(([k, v]) => `${k}: ${v}`).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      copyStatus.textContent = 'Copy: copied';
    } catch (e) {
      copyStatus.textContent = `Copy: failed (${errName(e)}). Select the text below instead.`;
      el('pre', text, top).setAttribute('aria-label', 'Results text');
    }
  }
  button(top, 'Copy results', copyResults, true);
  button(top, 'Run automatic checks again', () => runAuto());

  // ---------- Location permission ----------
  // Does iOS remember the permission for a Home Screen app? No web page can
  // see the system's question, so the person says whether it appeared. Only the
  // time, the outcome and that answer are kept (localStorage), never a place.
  const LOC_KEY = 'lekka-diag-location';
  interface LocCheck {
    readonly at: number;
    readonly launch: boolean;
    readonly result: string;
    readonly asked: boolean;
  }
  const locBox = section(
    'Location permission test',
    'Fully close Lekka, reopen it, tap Check Location, then say whether iOS asked for permission. Your location is not shown or saved.',
  );
  lines(locBox, ['location result', 'location log']);
  function locLog(): LocCheck[] {
    try {
      const v: unknown = JSON.parse(localStorage.getItem(LOC_KEY) ?? '[]');
      return Array.isArray(v) ? (v as LocCheck[]) : [];
    } catch {
      return [];
    }
  }
  function showLocLog(): void {
    const log = locLog();
    const when = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
    const rows = log.map(
      (c) => `${when.format(c.at)}: ${c.asked ? 'iOS asked' : 'no popup'}, ${c.result}${c.launch ? '' : ' (same launch)'}`,
    );
    const asked = log.filter((c) => c.asked).length;
    report('location log', log.length ? [`asked ${asked} of ${log.length}`, ...rows].join('\n') : 'empty');
  }
  /** The check waiting for an answer. */
  let locPending: Omit<LocCheck, 'asked'> | null = null;
  function answer(asked: boolean): void {
    if (!locPending) {
      report('location result', 'Tap Check Location first.');
      return;
    }
    localStorage.setItem(LOC_KEY, JSON.stringify([...locLog(), { ...locPending, asked }].slice(-60)));
    locPending = null;
    report('location result', 'Saved in the log below.');
    showLocLog();
  }
  async function locationCheck(): Promise<void> {
    if (!('geolocation' in navigator)) {
      report('location result', 'not available');
      return;
    }
    locPending = null;
    report('location result', 'Checking…');
    const launch = !locationCheckedThisLaunch;
    locationCheckedThisLaunch = true;
    const t0 = performance.now();
    const result = await new Promise<string>((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (p) => resolve(`found, within ${Math.round(p.coords.accuracy)} m`),
        (e) => resolve(['', 'denied', 'not found', 'timed out'][e.code] ?? 'failed'),
        { enableHighAccuracy: false, maximumAge: 0, timeout: 20000 },
      );
    });
    const secs = ((performance.now() - t0) / 1000).toFixed(1);
    locPending = { at: Date.now(), launch, result: `${result}, ${secs} s` };
    report('location result', `${result}, ${secs} s. Did iOS ask for permission? Tap an answer.`);
  }
  button(locBox, 'Check Location', locationCheck, true);
  button(locBox, 'iOS Asked', () => answer(true));
  button(locBox, 'No Popup', () => answer(false));
  button(locBox, 'Clear Log', () => {
    localStorage.removeItem(LOC_KEY);
    showLocLog();
  });
  showLocLog();

  // ---------- 1. Environment ----------
  const envBox = section('1. Environment');
  lines(envBox, [
    'standalone (navigator.standalone)',
    'display-mode: standalone',
    'user agent',
    'secure context',
    'crypto.randomUUID',
    'structuredClone',
    'timezone',
  ]);
  function env(): void {
    const nav = navigator as Navigator & { standalone?: boolean };
    report('standalone (navigator.standalone)', nav.standalone);
    report('display-mode: standalone', window.matchMedia('(display-mode: standalone)').matches);
    report('user agent', navigator.userAgent);
    report('secure context', window.isSecureContext);
    report('crypto.randomUUID', typeof crypto.randomUUID === 'function');
    report('structuredClone', typeof structuredClone === 'function');
    report('timezone', Intl.DateTimeFormat().resolvedOptions().timeZone);
  }

  // ---------- 2. Storage ----------
  const storageBox = section('2. Persistent storage', 'Relaunch the app and run again: persisted() should stay as granted.');
  lines(storageBox, ['storage.persisted() before', 'storage.persist() result', 'storage.persisted() after', 'storage.estimate()']);
  async function storageCheck(): Promise<void> {
    if (!('storage' in navigator)) {
      report('storage.persist() result', 'navigator.storage unavailable');
      return;
    }
    report('storage.persisted() before', await navigator.storage.persisted());
    report('storage.persist() result', await navigator.storage.persist());
    report('storage.persisted() after', await navigator.storage.persisted());
    const est = await navigator.storage.estimate();
    report('storage.estimate()', {
      usageMB: Math.round(((est.usage ?? 0) / 1048576) * 100) / 100,
      quotaMB: Math.round((est.quota ?? 0) / 1048576),
    });
  }
  button(storageBox, 'Run storage check', storageCheck);

  // ---------- 3. IndexedDB durability (separate database 'lekka-diag') ----------
  const idbBox = section('3. IndexedDB commit latency', "Uses a separate database named 'lekka-diag' with synthetic data only.");
  lines(idbBox, [
    'idb strict (ms)',
    'idb relaxed (ms)',
    'idb tx.durability (strict)',
    'idb read-back',
    'idb cleanup',
    'idb kill-test marker (from last launch)',
    'idb kill-test write',
  ]);

  function openDiagDb(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open('lekka-diag', 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore('perf');
        req.result.createObjectStore('marker');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error('open failed'));
    });
  }

  function commit(
    db: IDBDatabase,
    store: string,
    durability: IDBTransactionDurability,
    fn: (s: IDBObjectStore) => void,
  ): Promise<{ ms: number; durability: string }> {
    return new Promise((resolve, reject) => {
      const t0 = performance.now();
      const tx = db.transaction(store, 'readwrite', { durability });
      fn(tx.objectStore(store));
      tx.oncomplete = () => resolve({ ms: performance.now() - t0, durability: String(tx.durability) });
      tx.onerror = () => reject(tx.error ?? new Error('tx failed'));
      tx.onabort = () => reject(tx.error ?? new Error('tx aborted'));
    });
  }

  async function idbCheck(): Promise<void> {
    const db = await openDiagDb();
    try {
      const payload = { amountMinor: 28000, tag: 'synthetic', memo: 'x'.repeat(64) };
      const out: Record<'strict' | 'relaxed', number[]> = { strict: [], relaxed: [] };
      let strictReported = '';
      for (const mode of ['strict', 'relaxed'] as const) {
        for (let i = 0; i < 20; i++) {
          const r = await commit(db, 'perf', mode, (s) => void s.put({ ...payload, i }, `${mode}-${i}`));
          out[mode].push(r.ms);
          if (mode === 'strict' && i === 0) strictReported = r.durability;
        }
      }
      report('idb strict (ms)', stats(out.strict));
      report('idb relaxed (ms)', stats(out.relaxed));
      report('idb tx.durability (strict)', strictReported);
      const count = await new Promise<number>((resolve, reject) => {
        const req = db.transaction('perf').objectStore('perf').count();
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error ?? new Error('count failed'));
      });
      report('idb read-back', `${count} records (expected 40)`);
      await commit(db, 'perf', 'strict', (s) => void s.clear());
      report('idb cleanup', 'perf store cleared');
    } finally {
      db.close();
    }
  }
  button(idbBox, 'Run commit latency test (20 strict + 20 relaxed)', idbCheck);

  async function readMarker(): Promise<void> {
    const db = await openDiagDb();
    try {
      const v = await new Promise<unknown>((resolve, reject) => {
        const req = db.transaction('marker').objectStore('marker').get('m');
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error ?? new Error('get failed'));
      });
      report('idb kill-test marker (from last launch)', v === undefined ? 'absent' : v);
    } finally {
      db.close();
    }
  }
  button(idbBox, 'Kill test: write marker, then force-quit within 1 s of "Done"', async () => {
    const db = await openDiagDb();
    try {
      const stamp = new Date().toISOString();
      await commit(db, 'marker', 'strict', (s) => void s.put({ writtenAt: stamp }, 'm'));
      report('idb kill-test write', `Done at ${stamp}. Force-quit now, relaunch, check the marker line.`);
    } finally {
      db.close();
    }
  });
  button(idbBox, 'Delete diag database', async () => {
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.deleteDatabase('lekka-diag');
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error ?? new Error('delete failed'));
      req.onblocked = () => reject(new Error('delete blocked'));
    });
    report('idb cleanup', 'lekka-diag deleted');
  });

  // ---------- 4. Share and download ----------
  const shareBox = section(
    '4. Share and download',
    'Share is called synchronously from the tap. The delayed variants test the gesture window.',
  );
  lines(shareBox, [
    'canShare json',
    'canShare text/plain',
    'share json',
    'share text/plain',
    'share after 300ms',
    'share after 6000ms',
    'download',
  ]);

  function synthetic(type: string, name: string): File {
    const body = JSON.stringify({
      synthetic: true,
      note: 'Lekka diagnostics file. No real data.',
      entries: [{ amountMinor: 28000, tag: 'Food' }],
    });
    return new File([body], name, { type });
  }
  function canShareFile(file: File): boolean {
    return typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] });
  }
  function refreshCanShare(): void {
    report('canShare json', canShareFile(synthetic('application/json', 'lekka-diag.json')));
    report('canShare text/plain', canShareFile(synthetic('text/plain', 'lekka-diag.json')));
  }
  function shareNow(key: string, file: File, delayMs: number): void {
    const go = (): Promise<void> => navigator.share({ files: [file], title: 'Lekka diag' });
    const p = delayMs === 0 ? go() : sleep(delayMs).then(go);
    p.then(
      () => report(key, 'resolved'),
      (e: unknown) => report(key, errName(e)),
    );
  }
  button(shareBox, 'Share JSON file', () => shareNow('share json', synthetic('application/json', 'lekka-diag.json'), 0));
  button(shareBox, 'Share text/plain .json', () =>
    shareNow('share text/plain', synthetic('text/plain', 'lekka-diag.json'), 0),
  );
  button(shareBox, 'Share after 300 ms', () =>
    shareNow('share after 300ms', synthetic('application/json', 'lekka-diag.json'), 300),
  );
  button(shareBox, 'Share after 6 s', () =>
    shareNow('share after 6000ms', synthetic('application/json', 'lekka-diag.json'), 6000),
  );
  button(shareBox, 'Download via <a download>', () => {
    const file = synthetic('application/json', 'lekka-diag.json');
    const url = URL.createObjectURL(file);
    const a = el('a');
    a.href = url;
    a.download = file.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    report('download', 'clicked: note what happened (nothing, preview, or stranded)');
  });

  // ---------- 5. CompressionStream ----------
  const compBox = section('5. CompressionStream');
  lines(compBox, ['CompressionStream', 'gzip round trip']);
  async function gzipCheck(): Promise<void> {
    report('CompressionStream', typeof CompressionStream === 'function');
    if (typeof CompressionStream !== 'function') return;
    const rows = Array.from({ length: 12000 }, (_, i) => ({
      id: `id-${i}`,
      amountMinor: (i * 37) % 100000,
      tag: `tag-${i % 17}`,
      date: '2026-01-01',
    }));
    const raw = new TextEncoder().encode(JSON.stringify(rows));
    const t0 = performance.now();
    const gz = await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
    const back = await new Response(new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    const ms = performance.now() - t0;
    const same = back.byteLength === raw.byteLength && new Uint8Array(back).every((b, i) => b === raw[i]);
    report('gzip round trip', {
      rawKB: Math.round(raw.byteLength / 1024),
      gzKB: Math.round(gz.byteLength / 1024),
      ms: Math.round(ms),
      identical: same,
    });
  }
  button(compBox, 'Run gzip round trip (about 1 MB JSON)', gzipCheck);

  // ---------- 6. Glass blur scroll test ----------
  const blurBox = section(
    '6. Backdrop blur while scrolling',
    'Flick the list fast and report any flicker or vanishing. FPS is measured with requestAnimationFrame.',
  );
  lines(blurBox, [
    'backdrop-filter supported',
    '-webkit-backdrop-filter supported',
    'blur fps (live / min since start)',
  ]);
  const wrap = el('div', undefined, blurBox);
  wrap.className = 'blur-test';
  const list = el('ul', undefined, wrap);
  list.className = 'blur-test__list';
  for (let i = 1; i <= 500; i++) el('li', `Synthetic row ${i}  ${(i * 137) % 9973}`, list);
  el('div', 'Glass bar', wrap).className = 'blur-test__bar glass';
  function blurSupport(): void {
    report('backdrop-filter supported', CSS.supports('backdrop-filter', 'blur(1px)'));
    report('-webkit-backdrop-filter supported', CSS.supports('-webkit-backdrop-filter', 'blur(1px)'));
  }
  let frames = 0;
  let last = performance.now();
  let minFps = Infinity;
  let startedAt = last;
  // A hidden page pauses rAF; restart the window so the first frame back
  // (e.g. after switching apps to paste results) isn't counted as 1 fps.
  const onVisibility = (): void => {
    frames = 0;
    last = performance.now();
    startedAt = last;
  };
  document.addEventListener('visibilitychange', onVisibility);
  let raf = 0;
  let stopped = false;
  function tick(now: number): void {
    frames++;
    if (now - last > 3000) {
      frames = 0;
      last = now;
    } else if (now - last >= 1000) {
      const fps = Math.round((frames * 1000) / (now - last));
      if (now - startedAt > 2000) minFps = Math.min(minFps, fps);
      report('blur fps (live / min since start)', `${fps} / ${Number.isFinite(minFps) ? minFps : 'n/a'}`);
      frames = 0;
      last = now;
    }
    if (!stopped) raf = requestAnimationFrame(tick);
  }
  button(blurBox, 'Reset FPS minimum', () => {
    minFps = Infinity;
    startedAt = performance.now();
  });

  // ---------- 7. Font ----------
  const fontBox = section('7. Rounded numerals', 'Should render in the system rounded face on Apple devices.');
  el('div', '\u20B95,48,622  0123456789', fontBox).className = 'rounded-sample';
  el('p', `CSS.supports font-family ui-rounded: ${CSS.supports('font-family', 'ui-rounded')}`, fontBox);

  // ---------- 8. Haptics ----------
  const hapBox = section(
    '8. Switch haptic',
    'Tap the switch (a tick is expected). Then tap the programmatic button (no tick is expected).',
  );
  const label = el('label', 'Switch ', hapBox);
  const sw = el('input', undefined, label);
  sw.type = 'checkbox';
  sw.setAttribute('switch', '');
  button(hapBox, 'Programmatic label.click()', () => label.click());

  // ---------- Auto ----------
  async function runAuto(): Promise<void> {
    env();
    refreshCanShare();
    blurSupport();
    await storageCheck().catch((e: unknown) => report('storage.persist() result', errName(e)));
    await gzipCheck().catch((e: unknown) => report('gzip round trip', errName(e)));
    await readMarker().catch((e: unknown) => report('idb kill-test marker (from last launch)', errName(e)));
  }
  raf = requestAnimationFrame(tick);
  void runAuto();
  return () => {
    stopped = true;
    cancelAnimationFrame(raf);
    document.removeEventListener('visibilitychange', onVisibility);
  };
}
