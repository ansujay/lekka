# Lekka

A personal expense and income tracker, built as an installable web app.
All data stays in the browser on each device; the hosted site is static files.

The project has not been built yet. [BRIEF.md](BRIEF.md) is the full
specification and the starting point for implementation.

This repository is public. Do not commit real financial data, exports or
backups.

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
  `--project=chromium --project=chromium-mobile` where it cannot run.
- `/lekka/diag.html` is the device checklist page (storage, IndexedDB
  durability, share sheet, blur performance). Open it from the Home Screen icon.
- `node scripts/make-icons.mjs` regenerates the app icons in `public/icons/`.
- The site is served from `/lekka/` and shares its origin with other GitHub
  Pages projects of the same account. **Never rename the repository.** Caches
  are prefixed `lekka-` and the database is named `lekka`.
- Pages must be set to "GitHub Actions" as the source in the repository settings.
  The `CI` workflow deploys a push to `main` only after every check passes.
