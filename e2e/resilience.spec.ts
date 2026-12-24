// A code-split part of the app that cannot be fetched (offline before the
// service worker has it, or a chunk removed by a new deploy) must say so and
// offer a retry, never leave a blank screen or a tap that does nothing.
import { expect, test } from '@playwright/test';
import { collectErrors, nav, restoreFile, startFresh } from './helpers.ts';
import { NOW, smallBackup, TZ } from './history-fixture.ts';

// The page must fetch its chunks itself for the test to be able to fail them.
test.use({ serviceWorkers: 'block', timezoneId: TZ });

test('a screen whose code fails to load shows a retry, the rest of the app keeps working, and the retry loads it', async ({ page }) => {
  // From the start: the tabs' code is preloaded once the launch is over, and
  // that preload fails quietly.
  let failing = true;
  let attempts = 0;
  await page.route(/\/assets\/InsightsScreen-[^/]+\.js$/, (route) => {
    attempts++;
    return failing ? route.abort('internetdisconnected') : route.continue();
  });
  await page.goto('/lekka/');
  await startFresh(page);
  await expect.poll(() => attempts).toBeGreaterThan(0);
  await expect(page.getByTestId('chunk-error')).toHaveCount(0);

  await nav(page).getByRole('button', { name: 'Insights' }).click();
  const problem = page.getByTestId('chunk-error');
  await expect(problem.getByRole('alert')).toContainText('didn’t load');
  // The navigation is still there, and another screen opens.
  await nav(page).getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
  await expect(problem).toHaveCount(0);

  // Back on Insights it fails again (the failure is not cached for good)...
  await nav(page).getByRole('button', { name: 'Insights' }).click();
  await expect(problem).toBeVisible();
  await problem.getByRole('button', { name: 'Try Again' }).click();
  await expect(problem).toBeVisible();
  // ...and loads once the network is back.
  failing = false;
  await problem.getByRole('button', { name: 'Try Again' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Insights' })).toBeVisible();
  await expect(problem).toHaveCount(0);
});

test('Edit Transaction whose code fails to load says so over the page; Try Again opens the sheet', async ({ page }) => {
  await page.clock.install({ time: NOW });
  // From the start: the chunk is preloaded by the screens whose rows open it
  // (Today on wide screens, History), and that preload fails quietly.
  let failing = true;
  await page.route(/\/assets\/EditLayer-[^/]+\.js$/, (route) => (failing ? route.abort('internetdisconnected') : route.continue()));
  await page.goto('/lekka/');
  await expect(page.getByRole('heading', { level: 1, name: 'Welcome to Lekka' })).toBeVisible();
  await restoreFile(page, smallBackup());
  await expect(nav(page)).toBeVisible();

  await nav(page).getByRole('button', { name: 'History' }).click();
  const row = page.getByTestId('history-list').getByRole('button', { name: /^Food, ₹280, 14 Dec, note: lunch$/ });
  await row.click();
  const problem = page.getByTestId('chunk-error');
  await expect(problem.getByRole('alert')).toContainText('didn’t load');
  // "Not Now" puts it away and the list is usable again.
  await problem.getByRole('button', { name: 'Not Now' }).click();
  await expect(problem).toHaveCount(0);
  await row.click();
  await expect(problem).toBeVisible();
  failing = false;
  await problem.getByRole('button', { name: 'Try Again' }).click();
  await expect(page.getByRole('dialog', { name: 'Edit Transaction' })).toBeVisible();
  await expect(problem).toHaveCount(0);
});

test('with the network up, no chunk error ever shows and Edit opens from a preloaded chunk', async ({ page }) => {
  const errors = collectErrors(page);
  await page.clock.install({ time: NOW });
  const fetched = page.waitForResponse(/\/assets\/EditLayer-[^/]+\.js$/);
  await page.goto('/lekka/');
  await expect(page.getByRole('heading', { level: 1, name: 'Welcome to Lekka' })).toBeVisible();
  await restoreFile(page, smallBackup());
  await nav(page).getByRole('button', { name: 'History' }).click();
  // Fetched when a screen with rows mounts (Today on wide, else History), before any row is tapped.
  expect((await fetched).ok()).toBe(true);
  await page.getByTestId('history-list').getByRole('button', { name: /^Food, ₹280, 14 Dec, note: lunch$/ }).click();
  await expect(page.getByRole('dialog', { name: 'Edit Transaction' })).toBeVisible();
  await expect(page.getByTestId('chunk-error')).toHaveCount(0);
  expect(errors).toEqual([]);
});
