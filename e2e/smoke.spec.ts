import { expect, test } from '@playwright/test';
import { collectErrors, nav, restoreFile, startFresh, storedSettings, syntheticBackup } from './helpers.ts';

const TABS = ['Transactions', 'Insights', 'History', 'Settings'] as const;

test('loads on Transactions and switches tabs', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/lekka/');
  await startFresh(page);
  await expect(page.getByRole('heading', { level: 1, name: 'Transactions' })).toBeAttached();
  await expect(nav(page)).toBeVisible();
  await expect(nav(page).getByRole('button', { name: 'Transactions' })).toHaveAttribute('aria-current', 'page');

  for (const name of TABS.slice(1)) {
    await nav(page).getByRole('button', { name }).click();
    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
    await expect(nav(page).getByRole('button', { name })).toHaveAttribute('aria-current', 'page');
  }
  await nav(page).getByRole('button', { name: 'Transactions' }).click();
  await expect(page.getByTestId('amount-tile')).toBeVisible();
  expect(errors).toEqual([]);
});

test('tab bar is fixed and keeps its labels while scrolling (phone only)', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'phone layout only');
  await page.goto('/lekka/');
  // History needs some data to scroll through.
  await restoreFile(page, syntheticBackup(120));
  await expect(nav(page)).toBeVisible();
  await nav(page).getByRole('button', { name: 'History' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'History' })).toBeVisible();
  const bar = nav(page);
  await expect(bar).toHaveCSS('position', 'fixed');
  const before = (await bar.boundingBox())?.height ?? 0;
  await page.evaluate(() => window.scrollTo(0, 400));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(300);
  await page.waitForTimeout(300);
  expect((await bar.boundingBox())?.height).toBe(before);
  await expect(bar.locator('.tabbar__label').first()).toHaveCSS('opacity', '1');
  await expect(bar.locator('.tabbar__label', { hasText: 'Settings' })).toBeVisible();
  // Icon and label sit inside the pill's height, the icon above its label.
  for (const tab of await bar.getByRole('button').all()) {
    const [t, icon, label] = [await tab.boundingBox(), await tab.locator('svg').boundingBox(), await tab.locator('.tabbar__label').boundingBox()];
    if (!t || !icon || !label) throw new Error('no box');
    expect(icon.width).toBe(28);
    expect(icon.y).toBeGreaterThanOrEqual(t.y);
    expect(label.y).toBeGreaterThanOrEqual(icon.y + icon.height);
    expect(label.y + label.height).toBeLessThanOrEqual(t.y + t.height);
  }
});

test('wide layout shows the sidebar instead of the tab bar', async ({ page, isMobile }) => {
  test.skip(isMobile, 'wide layout only');
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/lekka/');
  await startFresh(page);
  await expect(page.locator('.sidebar')).toBeVisible();
  // Every item, so its hover fill and click area, is as wide as the selected fill.
  const fill = await page.locator('.sidebar__fill').boundingBox();
  for (const item of await page.locator('.sidebar__item').all()) {
    const box = await item.boundingBox();
    expect([box?.x, box?.width]).toEqual([fill?.x, fill?.width]);
  }
  await expect(page.locator('.tabbar')).toBeHidden();
});

for (const touch of [false, true]) {
  test.describe(touch ? 'wide, touch' : 'wide, mouse', () => {
    test.use({ viewport: { width: 1180, height: 820 }, hasTouch: touch, isMobile: touch });
    test('the selected fill sits on the selected item', async ({ page, browserName }) => {
      test.skip(browserName !== 'chromium', 'pointer type is emulated in Chromium only');
      await page.goto('/lekka/');
      await startFresh(page);
      await nav(page).getByRole('button', { name: 'Settings' }).click();
      const item = page.locator('.sidebar__item.is-active');
      expect((await item.boundingBox())?.height).toBe(touch ? 44 : 36);
      // Polled: the fill slides there.
      await expect
        .poll(async () => {
          const [f, i] = [await page.locator('.sidebar__fill').boundingBox(), await item.boundingBox()];
          return f && i ? Math.max(Math.abs(f.y - i.y), Math.abs(f.height - i.height)) : 99;
        })
        .toBeLessThan(0.5);
    });
  });
}

test('both themes render, and the chosen theme persists', async ({ page }) => {
  await page.goto('/lekka/');
  await startFresh(page);
  const bg = (): Promise<string> => page.evaluate(() => getComputedStyle(document.body).backgroundColor);

  await page.emulateMedia({ colorScheme: 'light' });
  expect(await bg()).toBe('rgb(255, 255, 255)');
  await page.emulateMedia({ colorScheme: 'dark' });
  expect(await bg()).toBe('rgb(29, 30, 32)');

  // Manual override beats the system scheme.
  await nav(page).getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('radio', { name: 'Light' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  expect(await bg()).toBe('rgb(255, 255, 255)');
  // Stored in settings: a reload keeps it.
  await expect.poll(() => storedSettings(page)).toMatchObject({ theme: 'light' });
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await nav(page).getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByRole('radio', { name: 'Light' })).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('radio', { name: 'System' }).click();
  await expect(page.locator('html')).not.toHaveAttribute('data-theme');
  expect(await bg()).toBe('rgb(29, 30, 32)');
});

test('a colour theme applies everywhere, in light and dark, and persists', async ({ page }) => {
  const errors = collectErrors(page);
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await page.goto('/lekka/');
  await startFresh(page);
  const html = page.locator('html');
  const bg = (): Promise<string> => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const chrome = (scheme: string): Promise<string | null> =>
    page.locator(`meta[name="theme-color"][media*="${scheme}"]`).getAttribute('content');
  const swatch = (name: string) => page.getByRole('radio', { name }).locator('.swatch__tile').first();

  await nav(page).getByRole('button', { name: 'Settings' }).click();
  const themes = page.getByRole('radiogroup', { name: 'Theme' });
  await expect(themes.getByRole('radio')).toHaveText([
    /Graphite/, /Nudget/, /Ink/, /Filter Coffee/,
  ]);
  await expect(themes.getByRole('radio', { name: 'Graphite' })).toHaveAttribute('aria-checked', 'true');
  await expect(html).toHaveAttribute('data-palette', 'graphite');

  await themes.getByRole('radio', { name: 'Nudget' }).click();
  await expect(html).toHaveAttribute('data-palette', 'nudget');
  expect(await bg()).toBe('rgb(255, 255, 255)');
  expect([await chrome('light'), await chrome('dark')]).toEqual(['#ffffff', '#000000']);
  // The previews keep their own colours whatever the current theme.
  await expect(swatch('Nudget')).toHaveCSS('background-color', 'rgb(0, 242, 182)');
  await expect(swatch('Graphite')).toHaveCSS('background-color', 'rgb(210, 65, 69)');

  // It follows the system's scheme, and the manual one.
  await page.emulateMedia({ colorScheme: 'dark' });
  expect(await bg()).toBe('rgb(0, 0, 0)');
  await expect(swatch('Graphite')).toHaveCSS('background-color', 'rgb(79, 166, 228)');
  await page.getByRole('radio', { name: 'Light' }).click();
  expect(await bg()).toBe('rgb(255, 255, 255)');
  await expect(swatch('Graphite')).toHaveCSS('background-color', 'rgb(210, 65, 69)');

  // Arrow keys move and select.
  await themes.getByRole('radio', { name: 'Nudget' }).focus();
  await page.keyboard.press('ArrowLeft');
  await expect(themes.getByRole('radio', { name: 'Graphite' })).toBeFocused();
  await expect(html).toHaveAttribute('data-palette', 'graphite');
  await themes.getByRole('radio', { name: 'Nudget' }).click();

  // A theme chosen at the row's end is fully in view, clear of the edge.
  const last = themes.getByRole('radio', { name: 'Filter Coffee' });
  await last.click();
  await expect
    .poll(() => last.evaluate((el) => (el.parentElement?.getBoundingClientRect().right ?? 0) - el.getBoundingClientRect().right))
    .toBeGreaterThan(8);
  await themes.getByRole('radio', { name: 'Nudget' }).click();

  // Stored in settings: a reload keeps it, and the tile has the theme's own colours.
  await expect.poll(() => storedSettings(page)).toMatchObject({ palette: 'nudget', theme: 'light' });
  await page.reload();
  await expect(html).toHaveAttribute('data-palette', 'nudget');
  const tile = page.getByTestId('amount-tile');
  await expect(tile).toHaveCSS('background-color', 'rgb(0, 242, 182)');
  await tile.click();
  await expect(tile).toHaveCSS('background-color', 'rgb(0, 204, 255)');

  await nav(page).getByRole('button', { name: 'Settings' }).click();
  await themes.getByRole('radio', { name: 'Graphite' }).click();
  await expect(html).toHaveAttribute('data-palette', 'graphite');
  expect(await bg()).toBe('rgb(255, 255, 255)');
  expect(errors).toEqual([]);
});

test('a hidden theme that was chosen before is kept until another is chosen', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await page.goto('/lekka/');
  await startFresh(page);
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('lekka-db');
        open.onerror = () => reject(open.error ?? new Error('open failed'));
        open.onsuccess = () => {
          const tx = open.result.transaction('settings', 'readwrite');
          const store = tx.objectStore('settings');
          const cursor = store.openCursor();
          cursor.onsuccess = () => {
            const c = cursor.result;
            if (!c) return;
            const v = c.value as Record<string, unknown>;
            if ('submitOnTag' in v) c.update({ ...v, palette: 'lekka' });
            c.continue();
          };
          tx.oncomplete = () => {
            open.result.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error ?? new Error('write failed'));
        };
      }),
  );
  await page.reload();
  const html = page.locator('html');
  await expect(html).toHaveAttribute('data-palette', 'lekka');
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(242, 242, 246)');
  await nav(page).getByRole('button', { name: 'Settings' }).click();
  const themes = page.getByRole('radiogroup', { name: 'Theme' });
  await expect(themes.locator('[aria-checked="true"]')).toHaveCount(0);
  await themes.getByRole('radio', { name: 'Graphite' }).click();
  await expect(html).toHaveAttribute('data-palette', 'graphite');
  await expect.poll(() => storedSettings(page)).toMatchObject({ palette: 'graphite' });
});

test('works offline after the first load', async ({ page, context }) => {
  const errors = collectErrors(page);
  await page.goto('/lekka/');
  await startFresh(page);
  // Wait for the service worker to install and take control.
  await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise<void>((resolve) => {
        navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), { once: true });
        void reg.active;
      });
    }
  });
  await expect
    .poll(async () => page.evaluate(async () => (await caches.keys()).filter((k) => k.startsWith('lekka-')).length))
    .toBeGreaterThan(0);

  await context.setOffline(true);
  await page.reload();
  // Data (the seeded tags) is still there: no first-run screen.
  await expect(page.getByTestId('amount-tile')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Welcome to Lekka' })).toHaveCount(0);
  // A lazily loaded tab chunk also comes from the precache.
  await nav(page).getByRole('button', { name: 'Insights' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Insights' })).toBeVisible();
  // Any other navigation inside the scope falls back to the app shell.
  await page.goto('/lekka/some/deep/link?x=1');
  await expect(page.getByTestId('amount-tile')).toBeVisible();
  // Only this app's caches exist, all named lekka-shell-<version>.
  const names = await page.evaluate(async () => caches.keys());
  expect(names.length).toBe(1);
  expect(names[0]).toMatch(/^lekka-shell-[0-9a-f]{12}$/);
  // diag page is precached too.
  await page.goto('/lekka/diag.html');
  await expect(page.getByRole('heading', { name: 'Lekka diagnostics' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('manifest and diag page', async ({ page, request }) => {
  const res = await request.get('/lekka/manifest.webmanifest');
  const m = (await res.json()) as Record<string, unknown>;
  expect([m['id'], m['start_url'], m['scope']]).toEqual(['/lekka/', '/lekka/', '/lekka/']);
  const errors = collectErrors(page);
  await page.goto('/lekka/diag.html');
  await expect(page.getByText('crypto.randomUUID: true')).toBeVisible();
  await page.getByRole('button', { name: /Run commit latency/ }).click();
  await expect(page.getByText(/^idb read-back: 40 records/)).toBeVisible();
  expect(errors).toEqual([]);
});

test('built pages carry the CSP and no inline script or style', async ({ request }) => {
  for (const path of ['/lekka/', '/lekka/diag.html']) {
    const html = await (await request.get(path)).text();
    expect(html).toContain('http-equiv="Content-Security-Policy"');
    expect(html).toContain("script-src 'self'");
    // Every <script> has a src; no <style> blocks or style="" attributes.
    expect(html).not.toMatch(/<script(?![^>]*\ssrc=)[^>]*>/);
    expect(html).not.toMatch(/<style[\s>]/);
    expect(html).not.toMatch(/\sstyle="/);
  }
});

test('the first tap on each tab shows it at once, and its code waits for the launch to finish', async ({ page }) => {
  await page.goto('/lekka/');
  await startFresh(page);
  await page.reload();
  await expect(nav(page)).toBeVisible();
  const tabs = ['Insights', 'History', 'Settings'] as const;
  // Each tab's code arrives without a tap.
  await page.waitForFunction(
    (names) => {
      const urls = performance.getEntriesByType('resource').map((r) => r.name);
      return names.every((n) => urls.some((u) => u.includes(`/${n}Screen-`) && u.endsWith('.js')));
    },
    tabs,
  );
  const early = await page.evaluate(() => {
    const ready = performance.getEntriesByName('lekka-data-ready')[0]?.startTime ?? Infinity;
    return performance
      .getEntriesByType('resource')
      .filter((r) => /\/(Insights|History|Settings)Screen-/.test(r.name) && r.startTime < ready)
      .map((r) => r.name);
  });
  expect(early, 'nothing extra is fetched before the data is in').toEqual([]);
  await page.waitForTimeout(300); // the fetched modules run

  // The blank fallback must never be put on screen, not even for a frame.
  await page.evaluate(() => {
    const w = window as unknown as { __blank: number };
    w.__blank = 0;
    new MutationObserver(() => {
      if (document.querySelector('main > .screen[aria-busy="true"]:empty')) w.__blank++;
    }).observe(document.body, { childList: true, subtree: true });
  });
  for (const t of tabs) {
    await nav(page).getByRole('button', { name: t }).click();
    await expect(page.getByRole('heading', { level: 1, name: t })).toBeVisible();
  }
  expect(await page.evaluate(() => (window as unknown as { __blank: number }).__blank)).toBe(0);
});
