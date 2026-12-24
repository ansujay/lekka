# Verification spike: documentation pass (BRIEF.md §13)

Researched 2026-12-23. Sources were read directly. Where docs were silent, the
WebKit source (`main` branch on GitHub) was read instead, and those findings
are marked "WebKit source". "Device" means the owner's iPhone with the app
installed to the Home Screen (standalone). Current Safari is 26.x.

---

## 1. Persistent storage, the 7-day deletion, and quotas

**Finding**
- **7-day deletion.** ITP deletes all script-writable storage (IndexedDB,
  LocalStorage, Service Worker registrations and Cache) after 7 days of Safari
  use without user interaction. WebKit's tracking-prevention page says the
  first-party domain of a Home Screen web app is *exempt from ITP's 7-day cap*
  and is skipped during website-data removal. The app's data is also kept
  separate from Safari's. The 2020 announcement says the same thing in other
  words: the app has "its own counter of days of use".
- **`persist()`.** WebKit grants or denies with no prompt, "based on
  heuristics like whether the website is opened as a Home Screen Web App"
  (WebKit, Aug 2023). The other heuristics are not documented. An open WebKit
  bug (271401, last updated Jan 2025) reports `persist()` always returning
  `false` on macOS, including for a site added to the Dock. Nobody has
  confirmed whether only the return value is wrong or the mode really isn't
  set. Persistent mode excludes the origin from LRU eviction under storage
  pressure.
- **Quotas (Safari 17+).** Each origin can use about 60% of the disk in a
  browser app, and about 80% overall across origins. A standalone Home Screen
  app gets the same quotas as Safari. Lekka's dataset is a few MB, so quota is
  not a concern.
- **iOS 26.** Every site added to the Home Screen now opens as a web app by
  default, and a manifest is no longer required.

**Confidence**
- The 7-day exemption for Home Screen apps: high (two official WebKit
  statements).
- That `persist()` returns `true` in a Home Screen app on iOS: medium. It is
  documented as a heuristic, and a bug is open on macOS.

**Sources**
- https://webkit.org/tracking-prevention/
- https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/
- https://webkit.org/blog/14403/updates-to-storage-policy/
- https://bugs.webkit.org/show_bug.cgi?id=271401
- https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria
- https://webkit.org/blog/17333/webkit-features-in-safari-26-0/

**Implication for Lekka**
- The design in §8 holds.
- Settings should show the value of `persisted()` honestly, with three states:
  "Protected", "Not Protected", and "Unknown".
- Don't block anything on the result, and don't nag if it is `false`.
- The real risk is in Safari (the browser), not the installed app. Tell the
  owner that data typed into Safari can be deleted after 7 days. Only the Home
  Screen app is exempt.

**Device check needed**
- In standalone mode, read `navigator.storage.persisted()` before and after
  calling `persist()`, and again after a relaunch.
- Read `navigator.storage.estimate()`.
- Check `navigator.standalone === true`.

---

## 2. Web Share with a file, and the download fallback

**Finding**
- `navigator.share({files})` and `canShare` are supported in Safari: share
  since 12.1, canShare and files since 14.
- **No file-type allowlist in WebKit (WebKit source).** `Navigator::canShare`
  only checks that the document is fully active, the `web-share` permissions
  policy, the file-sharing setting, and that the files list is not empty. A
  `.json` file is therefore not rejected by type. That differs from Chromium,
  whose allowlist does not include JSON. One WebKit bug (261498, iOS 17)
  reports share-sheet targets going missing for a custom MIME type (GPX).
- **User activation (WebKit source).** `share()` consumes transient
  activation, and the window is **5 s** (`defaultTransientActivationDuration`,
  shipped 2022). An `await` before `share()` is fine if the whole gap is under
  5 s. Past that, `share()` rejects with `NotAllowedError`. A second call
  while a share is pending rejects with `InvalidStateError`.
- **"Save to Files".** No documentation says this option appears for a given
  file type. It is decided by iOS for the file's type, so it must be tested
  on the device.
- **`<a download>` fallback in standalone mode.** Several WebKit and Apple
  forum reports, the latest from June 2024 (bug 275288), say downloads from an
  installed web app do nothing, or open the file with no way back except
  force-quitting. It works in Safari itself.

**Confidence**
- Share with files works, and the 5 s window: high (WebKit source).
- "Save to Files" appears for `.json`: unknown until the device test.
- The download fallback being broken in standalone mode: medium to high.

**Sources**
- https://developer.mozilla.org/en-US/docs/Web/API/Navigator/share
- https://webkit.org/blog/13862/the-user-activation-api/
- https://bugs.webkit.org/show_bug.cgi?id=239832
- WebKit source: `Source/WebCore/page/Navigator.cpp` (`canShare`, `share`)
  and `LocalDOMWindow.cpp` (5 s)
- https://bugs.webkit.org/show_bug.cgi?id=261498
- https://bugs.webkit.org/show_bug.cgi?id=275288
- https://bugs.webkit.org/show_bug.cgi?id=167341

**Implication for Lekka**
- Build the backup `File` **before** the tap: keep it ready and rebuild it
  when data changes, or make it in a few milliseconds from in-memory data.
  Call `share()` synchronously inside the click handler. Never put an
  IndexedDB read or gzip of unknown length between the tap and `share()`.
- Use `type: 'application/json'` and a `.json` filename. Keep a guard that
  ignores taps while a share is pending.
- If the device test shows "Save to Files" missing for JSON, switch to
  `text/plain` with a `.json` name. The import accepts either.
- Treat `AbortError` (the user cancelled) as "not backed up". Don't record a
  backup time unless `share()` resolves.
- In standalone mode, do **not** rely on `<a download>`. The fallback order
  should be: share, then download in non-standalone browsers (desktop), then
  "copy JSON to clipboard" as a last resort on iOS.

**Device check needed**
- In standalone mode, share a 1–2 MB `.json` file. Confirm "Save to Files" is
  listed and the saved file is byte-identical.
- Repeat with `text/plain`.
- Measure whether `share()` still works after a 300 ms await, and after a
  6 s await (it should fail).
- Try `<a download>` with a blob in standalone mode.

---

## 3. IndexedDB transaction durability

**Finding**
- `durability` is implemented in WebKit (bug 228289, July 2021, Safari 15+).
- **WebKit source:** on commit, if the durability is `Strict`, the backing
  store also runs a SQLite **FULL WAL checkpoint**, which writes the WAL back
  into the main database file. The `default` and `relaxed` values both just
  commit to the WAL. WebKit does not set `PRAGMA synchronous` or `fullfsync`
  for IndexedDB, so SQLite and platform defaults apply.
- Chrome (121+) documents that the default is `relaxed` in all major browsers,
  Safari included. In `strict`, `complete` fires only after an explicit
  flush to disk. In `relaxed`, it fires once the data reaches the OS buffer.
- In WebKit, `complete` is sent after the backing store's commit (and the
  checkpoint, for strict) has returned.

**Confidence**
- Supported, and strict adds a checkpoint: high (source).
- That `oncomplete` under strict means "on stable storage": medium. The
  checkpoint syncs the database file, but WebKit doesn't use `F_FULLFSYNC`.

**Sources**
- https://bugs.webkit.org/show_bug.cgi?id=228289
- WebKit source: `Source/WebCore/Modules/indexeddb/server/SQLiteIDBBackingStore.cpp`
  (`commitTransaction`) and `platform/sql/SQLiteDatabase.cpp`
- https://developer.mozilla.org/docs/Web/API/IDBTransaction/durability
- https://developer.chrome.com/blog/indexeddb-durability-mode-now-defaults-to-relaxed

**Implication for Lekka**
- Keep `{durability: 'strict'}` for user edits, as the brief says. Each write
  is one small transaction, so a checkpoint per write costs little.
- Use `relaxed` for bulk import and snapshot writes, followed by one final
  strict transaction. A strict checkpoint per row would make the import of
  about 5,500 rows slow.
- Show "Saved" only after `oncomplete`.
- No API can guarantee more than this. The real safety net is the off-device
  backup.

**Device check needed**
- Time 50 strict single-entry writes against 50 relaxed ones (the p95 should
  stay under about 30 ms).
- Kill the app immediately after `oncomplete`, relaunch, and confirm the
  entry is there.

---

## 4. `backdrop-filter` on a fixed tab bar

**Finding**
- Unprefixed `backdrop-filter` is supported from Safari 18 (WWDC24 post).
- A WebKit bug says that from Safari 18.2 and iOS 18, `-webkit-backdrop-filter`
  is not applied when its value is a CSS custom property.
- A recent WebKit bug (298709, Sept 2025, reproduced on the iOS 26 simulator)
  reports a *sticky* element with a backdrop-filter child glitching or
  disappearing past a scroll threshold.
- An Apple forum thread reports large-blur fixed elements rendering wrongly
  on iOS 26.2 with the compact or bottom tab bar in Safari.
- No authoritative source documents jank for a small `position: fixed` blurred
  bar. iOS composites it on the GPU, and Safari's own UI uses the same effect.
  Firefox bugs show whole-page repaint on scroll, but that is Gecko-specific.

**Confidence**: medium.

**Sources**
- https://webkit.org/blog/15443/news-from-wwdc24-webkit-in-safari-18-beta/
- https://bugs.webkit.org/show_bug.cgi?id=224899
- https://bugs.webkit.org/show_bug.cgi?id=298709
- https://developer.apple.com/forums/thread/813733

**Implication for Lekka**
- Write both properties with **literal values**, not `var()`:
  `-webkit-backdrop-filter: blur(20px) saturate(180%); backdrop-filter: ...;`
- Use `position: fixed` (not `sticky`) on the tab bar, and keep the blur
  radius modest.
- Provide a solid-background fallback through
  `@supports not (backdrop-filter: blur(1px))` and under
  `prefers-reduced-transparency`.
- Keep the blur off large or full-screen layers.

**Device check needed**
- Scroll a list of 500 entries quickly under the blurred bar. Watch for
  dropped frames, flicker, or the bar vanishing.
- Toggle Reduce Transparency and confirm the solid fallback appears.

---

## 5. Haptics

**Finding**
- `navigator.vibrate` is **not supported** in iOS Safari (caniuse up to 26.x;
  W3C implementation report). WebKit has never shipped it and opposes it.
- `<input type=checkbox switch>` arrived in Safari 17.4. Haptic feedback when
  the *user* toggles it was added in Safari 18 (iOS).
- The "hidden switch plus `label.click()`" trick is real, and libraries such
  as `ios-haptics` used it. WebKit then fixed bug 285120 ("haptic feedback for
  switch should require user activation", Jan 2025).
- **Current WebKit source** only triggers the haptic when the click is
  **trusted** (`isSwitch() && state.trusted` leads to
  `didToggleForClick`), and the Click trigger also requires
  `processingUserGesture()`. A script-dispatched `label.click()` is untrusted,
  so it gives no haptic.
- The `ios-haptics` README now says the trick "only works on iOS 17.4 to
  26.4" and that Apple patched it in iOS 26.5.
- A haptic tick while dragging across chart bars (`touchmove`, with no click)
  was never possible with this trick.

**Confidence**: high. Source, bug and library agree.

**Sources**
- https://caniuse.com/vibration
- https://w3c.github.io/vibration/reports/implementation.html
- https://webkit.org/blog/15054/an-html-switch-control/
- https://webkit.org/blog/15443/news-from-wwdc24-webkit-in-safari-18-beta/
- https://bugs.webkit.org/show_bug.cgi?id=285120
- https://unpkg.com/ios-haptics@3.1.1/README.md
- WebKit source: `Source/WebCore/html/CheckboxInputType.cpp` and
  `CheckboxSwitch.cpp`

**Implication for Lekka**
- **Do not build chart-scrub haptics.** The brief says to add them only if a
  reliable method exists, and none does.
- Native `<input type=checkbox switch>` toggles in Settings get a free,
  genuine haptic when the user taps them. Use real switches there.
- Keep a no-op `haptic()` helper that calls `navigator.vibrate` where it
  exists (Chrome on Android or desktop), so call sites stay in place.

**Device check needed**
- None for scrubbing.
- Optionally confirm that a real tap on a Settings switch gives a tick.

---

## 6. GitHub Pages origin and renaming the repository

**Finding**
- Project sites are served at `https://<owner>.github.io/<repository>`, so
  every project site of one account shares the single origin
  `https://<owner>.github.io`. A user site, if one exists, shares it too.
  IndexedDB, the Cache API and service-worker registrations are per origin,
  so all those sites can read each other's data.
- GitHub docs: after a rename, everything redirects "with the exception of
  project site URLs". The old `/lekka/` path returns 404 from Pages. GitHub
  recommends a custom domain so a rename doesn't change the URL.
- Effect on an installed app:
  - The origin is unchanged, so the IndexedDB data still exists *in that
    storage container*.
  - **On iOS each Home Screen web app has its own storage, separate from
    Safari** (WebKit tracking-prevention page; WebKit bug 181849). If the app
    is re-installed from the new path, the new app gets new, empty storage.
    The old data stays only inside the old icon's container.
  - The old icon keeps launching `/lekka/`. While its service worker is
    registered, it is served offline from the cached shell. A service-worker
    update that hits a 404 does **not** unregister the worker; the old one
    stays active. So the old icon probably keeps working on cached code, but
    can never update. Device check needed.

**Confidence**
- The shared origin and "no Pages redirect": high.
- The behaviour of the old icon after a rename: medium.

**Sources**
- https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages
- https://docs.github.com/en/repositories/creating-and-managing-repositories/renaming-a-repository
- https://webkit.org/tracking-prevention/
- https://bugs.webkit.org/show_bug.cgi?id=181849
- https://web.dev/articles/service-worker-lifecycle
- https://lists.w3.org/Archives/Public/public-webapps-github/2017Nov/0565.html

**Implication for Lekka**
- Name the database and caches distinctly: database `lekka-db`, caches
  `lekka-shell-v<n>`. Only delete caches with that prefix on service-worker
  activate. **Never call `caches.keys()` and delete everything**, because that
  would wipe other projects on the same origin.
- Register the service worker with an explicit `scope: '/lekka/'`.
- Put "Never rename the repository" in the README and in the deploy notes.
- Tell the owner that the way to move is: back up from the old icon, install
  the new one, and restore. This is already in the §8 install-time notice.
- Optionally, a custom domain later would remove the shared-origin exposure.

**Device check needed**
- None before launch. Renaming is out of scope; don't rename the real repo to
  test it.

---

## 7. Extras

### 7a. `CompressionStream('gzip')`
- **Finding**: supported in Safari and iOS Safari from 16.4 (March 2023)
  through 26.x. **Confidence**: high.
- **Sources**: https://caniuse.com/mdn-api_compressionstream and
  https://web-platform-dx.github.io/web-features-explorer/features/compression-streams
- **Implication**: fine for compressing internal snapshots. Keep snapshot
  compression *off* the share path, because of the 5 s activation window in
  item 2. Store a `format` field so that an uncompressed fallback is possible.

### 7b. Playwright `page.clock`
- **Finding**: added in Playwright 1.45 (June 2024). It overrides `Date`,
  timers, `requestAnimationFrame` and `performance`.
  - `setFixedTime` fixes only the date.
  - `install()` must come before any other clock call, and enables
    `pauseAt`, `fastForward` and `runFor`.
- **Confidence**: high.
- **Sources**: https://playwright.dev/docs/clock and
  https://playwright.dev/docs/api/class-clock
- **Implication**: use it for the "last backed up N days ago" prompt, for the
  daily snapshot, and for month-boundary and recurrence tests. Call
  `install({ time })` before `page.goto`.

### 7c. CSP via `<meta>`
- **Finding**:
  - Under CSP3, `frame-ancestors`, `report-uri` and `sandbox` are ignored in
    `<meta>`, and report-only cannot be set there.
  - `worker-src` governs `serviceWorker.register`, falling back to
    `child-src`, then `script-src`, then `default-src`.
  - `manifest-src` falls back to `default-src`.
  - So `default-src 'self'` allows a same-origin service worker and manifest.
  - A page's meta CSP does not govern the service worker's own fetches. The
    worker takes its policy from its own response headers, and GitHub Pages
    sends none.
  - CSP blocks `style=""` attributes in markup and `<style>` elements without
    `'unsafe-inline'`, but **not** styles set through the CSSOM, which is
    what React does.
- **Confidence**: high for the meta limits and fallbacks. Medium for the
  claim about service-worker scope: the Service Workers spec wasn't read in
  full.
- **Sources**: https://www.w3.org/TR/CSP3/ and
  https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CSP
- **Implication**: a suitable policy is

  ```
  default-src 'self'; script-src 'self'; style-src 'self';
  img-src 'self' data: blob:; connect-src 'self'; worker-src 'self';
  manifest-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'
  ```

  - Clickjacking protection (`frame-ancestors`) is not available on Pages.
    That is acceptable for an app with no login.
  - The Vite production build must not emit inline scripts. Check the built
    `index.html` in CI.
  - The CSP adds no protection inside the service worker, so keep the worker
    minimal (precache and cache-first, with no data handling).

### 7d. Manifest `id`, `scope` and `start_url` on a sub-path
- **Finding**: a relative `id` is resolved against the **origin** of
  `start_url`, not its path. `"id": "lekka"` becomes
  `https://<owner>.github.io/lekka`, and `"id": "foo"` would be `/foo`. If
  `id` is omitted, `start_url` is used. A different `id` makes browsers treat
  the app as a separate one. The spec advises always declaring `scope`. With
  no `scope`, it falls back to the `start_url` directory. iOS 26 no longer
  requires a manifest. **Confidence**: high.
- **Sources**:
  https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Manifest/Reference/id,
  https://www.w3.org/TR/appmanifest/ and
  https://webkit.org/blog/17333/webkit-features-in-safari-26-0/
- **Implication**: use

  ```
  "id": "/lekka/", "start_url": "/lekka/", "scope": "/lekka/",
  "display": "standalone"
  ```

  Set these once and never change them. Use the same `scope` for the service
  worker. Keep `start_url` free of query strings, so the "always open on
  Transactions" rule is done in app code rather than the URL.

---

## Device checklist (Settings › Device Diagnostics in the installed app; also standalone at `/lekka/diag.html`)

1. Show `navigator.standalone`, `matchMedia('(display-mode: standalone)')`
   and the user agent / iOS version.
2. Show `storage.persisted()`, call `storage.persist()`, and show its result.
   Show `persisted()` again after a relaunch. Show
   `storage.estimate()` (usage and quota).
3. Run 50 IndexedDB writes with `durability:'strict'` and 50 with
   `'relaxed'` on a throwaway database (`lekka-diag`). Show p50 and p95 times,
   and show `tx.durability` to confirm it is honoured. Then delete the
   database.
4. Kill test: write a marker with strict durability. The user force-quits
   within 1 s of seeing "Done". On relaunch, show whether the marker exists.
5. Share test A: `canShare({files:[json]})` with an `application/json` file
   of about 1 MB, shared synchronously on tap. The user confirms "Save to
   Files" is offered and saves the file. Re-open it through
   `<input type=file>` and compare the SHA-256.
6. Share test B: the same with `text/plain` and a `.json` name.
7. Share test C: share after `await sleep(300)` (should work) and after
   `await sleep(6000)` (should fail with `NotAllowedError`). Show the error
   names.
8. Download test: `<a download>` with a blob in standalone mode. The user
   reports what happens: nothing, a preview, or stranded.
9. `CompressionStream('gzip')` round-trip of 1 MB of JSON. Show the sizes and
   the time.
10. Blur test: a fixed bar with `-webkit-backdrop-filter` and `backdrop-filter`
    over a list of 500 rows. The user flicks fast and reports any flicker or
    vanishing. Show `CSS.supports('backdrop-filter','blur(1px)')`.
11. Haptic sanity: a real `<input type=checkbox switch>`. The user taps it
    (a tick is expected), then the page calls `label.click()` (no tick is
    expected).
12. Show `crypto.randomUUID` and the `structuredClone` availability. The data
    layer depends on both.

### Pushed pages in Settings (decisions #21; by hand, on the iPhone)

13. Edge swipe back on Expense Tags, from the installed app: it follows the
    finger, pops past a third, springs back short of it, and scrolling up
    and down from the edge still scrolls.
14. The same with the keyboard up (a tag name being edited): the swipe pops,
    the new name is kept, and nothing jumps vertically as the keyboard goes.
15. Open `/lekka/diag.html` (so the app has session history), come back with
    "‹ Back to Lekka", push a page and swipe back: does iOS's own back swipe
    compete with Lekka's? Note which one wins.
16. In a Safari tab (not installed): the same swipe; note whether Safari
    navigates back instead.
