<img src="public/icons/icon.svg" alt="" width="80" height="80">

# Lekka

A personal expense and income tracker, built as an installable web app.
All data stays in the browser on each device; the hosted site is static files.

## Status

Version 1.2.3. Every phase of the brief is built.

- Transactions: keypad entry, tags, note, repeating items, budget header.
- History: virtualised list, filters, grouping, edit and delete.
- Insights: period summaries, tag breakdown, charts.
- Data: backup and restore, CSV export, internal snapshots, import from Nudget.
- Save Location (optional, off by default): remembers where an entry was added; opens in Google Maps.
- Settings: light and dark, four colour themes, currency symbol, tag editor, About page, device diagnostics.
- Offline-first PWA: installable, works without a connection.

[BRIEF.md](BRIEF.md) is the full specification. Design and decisions are in
`docs/`.

## Open it from Control Centre (iPhone)

With Lekka on the Home Screen, make a shortcut in the Shortcuts app with the
Open URLs action and `webapp://ansujay.github.io/lekka/`, then add it to
Control Centre. An `https://` link would open Safari's separate, empty copy.
Apple does not document `webapp://`, so an iOS update could break it. If Lekka
opens empty, add nothing there and open it from the Home Screen: the data is
still in that copy.

## Privacy

All data stays on the device, in the browser database (IndexedDB, named
`lekka-db`). There is no server and no analytics. Backups are files you
choose where to keep. One thing leaves the device, and only on a tap: Location
on an entry opens that one place in Google Maps.

This repository is public. **Never commit real financial data**, exports or
backups; `npm run check:data` fails if CSV or backup files are tracked.

## Development

Requires Node 22 and npm.

```
npm ci
npm run dev          # Vite dev server at http://localhost:5173/lekka/
npm run lint
npm run typecheck
npm test             # unit tests (Vitest)
npm run build        # static site in dist/
npm run check:size   # initial JS must stay under 150 KB gzipped
npm run check:data   # fails if CSV or backup files are tracked
npm run test:e2e     # Playwright against the built site (vite preview)
```

- Playwright projects: `chromium` (desktop), `chromium-mobile` (iPhone-sized
  viewport) and `Mobile Safari` (real WebKit). WebKit needs system libraries
  (`npx playwright install --with-deps webkit`, needs sudo on Linux); use
  `--project=chromium --project=chromium-mobile` where it cannot run. CI runs
  WebKit too, and a deploy waits for it.
- The device checklist (storage, IndexedDB durability, share sheet, blur
  performance) is a page in the app, Settings › About › Device Diagnostics,
  and also opens standalone at `/lekka/diag.html`, for when the app itself
  cannot start. Both render `src/diag/checks.ts`.
- `node scripts/make-icons.mjs` regenerates the app icons in `public/icons/`.
- `node scripts/make-themes.mjs` regenerates the colour themes in `src/ui/themes.css`.
- The site is served from `/lekka/` and shares its origin with other GitHub
  Pages projects of the same account. **Never rename the repository.** Caches
  are prefixed `lekka-` and the database is named `lekka-db`.
- Pages must be set to "GitHub Actions" as the source in the repository settings.
  The `CI` workflow deploys a push to `main` only after every check passes.
