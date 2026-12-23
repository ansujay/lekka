import { expect, test, type Page } from '@playwright/test';
import { nav, openSettings, startFresh } from './helpers.ts';

const themeColors = (page: Page): Promise<string[]> =>
  page.evaluate(() => [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')].map((m) => m.content));

test('theme-color meta follows a manual theme, system restores it, and boot applies the cache', async ({ page }) => {
  await page.goto('/lekka/');
  await startFresh(page);
  expect(await themeColors(page)).toEqual(['#f2f2f6', '#0a0a0c']);
  await openSettings(page);
  await page.getByRole('radio', { name: 'Dark' }).click();
  await expect.poll(() => themeColors(page)).toEqual(['#0a0a0c', '#0a0a0c']);
  await page.reload();
  // The cached theme is applied before React renders.
  await expect.poll(() => themeColors(page)).toEqual(['#0a0a0c', '#0a0a0c']);
  await openSettings(page);
  await page.getByRole('radio', { name: 'Light' }).click();
  await expect.poll(() => themeColors(page)).toEqual(['#f2f2f6', '#f2f2f6']);
  await page.getByRole('radio', { name: 'System' }).click();
  await expect.poll(() => themeColors(page)).toEqual(['#f2f2f6', '#0a0a0c']);
});

test('theme radios: one Tab stop, arrow keys move the selection', async ({ page }) => {
  await page.goto('/lekka/');
  await startFresh(page);
  await openSettings(page);
  const system = page.getByRole('radio', { name: 'System' });
  const light = page.getByRole('radio', { name: 'Light' });
  const dark = page.getByRole('radio', { name: 'Dark' });
  await expect(system).toHaveAttribute('tabindex', '0');
  await expect(light).toHaveAttribute('tabindex', '-1');
  await system.focus();
  await page.keyboard.press('ArrowRight');
  await expect(light).toHaveAttribute('aria-checked', 'true');
  await expect(light).toBeFocused();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.keyboard.press('End');
  await expect(dark).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('ArrowRight');
  await expect(system).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('html')).not.toHaveAttribute('data-theme');
});

test('persistent storage status refreshes when the app returns to view', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __persisted: boolean };
    w.__persisted = false;
    // Patch the prototype: WebKit ignores own-property overrides on navigator.storage.
    const proto = Object.getPrototypeOf(navigator.storage) as StorageManager;
    Object.defineProperty(proto, 'persisted', { configurable: true, value: () => Promise.resolve(w.__persisted) });
    Object.defineProperty(proto, 'persist', { configurable: true, value: () => Promise.resolve(false) });
  });
  await page.goto('/lekka/');
  await startFresh(page);
  await openSettings(page);
  const status = page.getByTestId('persist-status');
  await expect(status).toHaveText(/Not protected/);
  await page.evaluate(() => {
    (window as unknown as { __persisted: boolean }).__persisted = true;
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('focus'));
  });
  await expect(status).toHaveText('Protected');
});

test('the tagged-submit toggle is a native switch', async ({ page }) => {
  await page.goto('/lekka/');
  await startFresh(page);
  await openSettings(page);
  await expect(page.getByRole('switch', { name: 'Submit expense when tagged' })).toHaveAttribute('switch', '');
});

test('no update cue when no new worker is waiting', async ({ page }) => {
  await page.goto('/lekka/');
  await startFresh(page);
  await nav(page).getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByTestId('update-ready')).toHaveCount(0);
});
