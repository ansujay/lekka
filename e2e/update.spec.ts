// A real update, from one service worker to the next: the built site is served
// from a small server here, so that a "new version" can be released mid-test.
import { createServer, type Server } from 'node:http';
import { readFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { extname, join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { collectErrors, nav, openSettings, startFresh, storedSettings } from './helpers.ts';

const TYPES: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
};

let server: Server;
let url = '';
/** Changes sw.js as a new build would: another version, so another cache. */
let release: 'old' | 'new' | 'new-silent' = 'old';

test.beforeEach(async () => {
  release = 'old';
  server = createServer((req, res) => {
    const path = new URL(req.url ?? '/', 'http://localhost').pathname.replace(/^\/lekka\//, '') || 'index.html';
    readFile(join('dist', path)).then(
      (body) => {
        let out: Buffer | string = body;
        if (path === 'sw.js' && release !== 'old') {
          out = body.toString().replace(/const VERSION = '[^']+'/, "const VERSION = 'ffffffffffff'");
          if (release === 'new-silent') out = out.replace("!== 'activate'", "!== 'never'");
        }
        res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
        res.end(out);
      },
      () => res.writeHead(404).end(),
    );
  });
  await new Promise<void>((r) => server.listen(0, 'localhost', r));
  url = `http://localhost:${(server.address() as AddressInfo).port}/lekka/`;
});

test.afterEach(async () => {
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
});

const shells = (page: Page) => page.evaluate(async () => (await caches.keys()).filter((k) => k.startsWith('lekka-shell-')));

/** Opens the app on the old version, then releases a new one and waits until it is ready. */
async function openWithUpdate(page: Page, kind: 'new' | 'new-silent' = 'new'): Promise<void> {
  await page.goto(url);
  await startFresh(page);
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
  release = kind;
  await page.evaluate(async () => void (await (await navigator.serviceWorker.ready).update()));
  await openSettings(page);
  await expect(page.getByTestId('update-ready')).toContainText('Update Ready');
}

test('Update switches to the new version and keeps what was just changed', async ({ page }) => {
  const errors = collectErrors(page);
  await openWithUpdate(page);
  expect(await shells(page)).toHaveLength(2);
  await page.getByRole('radio', { name: 'Nudget' }).click();
  await page.evaluate(() => Object.assign(window, { before: true }));
  await page.getByTestId('update-ready').getByRole('button', { name: 'Update' }).click();
  // Reloaded by itself, on the new version, with the old one's files gone.
  await expect.poll(() => page.evaluate(() => 'before' in window).catch(() => true)).toBe(false);
  await expect(nav(page)).toBeVisible();
  expect(await shells(page)).toEqual(['lekka-shell-ffffffffffff']);
  await expect(page.locator('html')).toHaveAttribute('data-palette', 'nudget');
  expect(await storedSettings(page)).toMatchObject({ palette: 'nudget' });
  await openSettings(page);
  await expect(page.getByTestId('update-ready')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('Update warns about a typed amount, and waits for other Lekka windows', async ({ page, context }) => {
  await openWithUpdate(page);
  const row = page.getByTestId('update-ready');
  await nav(page).getByRole('button', { name: 'Transactions' }).click();
  for (const d of ['2', '5', '0']) await page.getByRole('button', { name: d, exact: true }).click();
  await openSettings(page);
  await expect(row).toContainText('The ₹250 typed in Transactions is not saved and will be cleared.');

  const other = await context.newPage();
  await other.goto(url);
  await row.getByRole('button', { name: 'Update' }).click();
  await expect(row).toContainText('Close other Lekka windows, then try again.');
  expect(await shells(page)).toHaveLength(2);
  await other.close();
  await page.evaluate(() => Object.assign(window, { before: true }));
  await row.getByRole('button', { name: 'Update' }).click();
  await expect.poll(() => page.evaluate(() => 'before' in window).catch(() => true)).toBe(false);
  await expect.poll(() => shells(page)).toEqual(['lekka-shell-ffffffffffff']);
});

test('if the switch does not happen, the row asks to close and reopen', async ({ page }) => {
  await openWithUpdate(page, 'new-silent');
  const row = page.getByTestId('update-ready');
  await row.getByRole('button', { name: 'Update' }).click();
  await expect(row.getByRole('button', { name: 'Updating…' })).toBeVisible();
  await expect(row).toContainText('Close and reopen Lekka to update.', { timeout: 8000 });
  await expect(row.getByRole('button')).toHaveCount(0);
});
