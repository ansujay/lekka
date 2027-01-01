// Save Location (decisions #35). Location is emulated in Chromium; where a
// test needs to control the answer, navigator.geolocation is replaced.
import { expect, test, type Page } from '@playwright/test';
import { backToSettings, collectErrors, nav, openData, openSettings, startFresh, storedSettings, watchCsp } from './helpers';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)';

interface Geo {
  calls: number;
  answer: (r: { lat: number; lng: number; acc: number } | number) => void;
}

/** Location answers only when the test says so (window.__geo). */
async function controlLocation(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const waiting: [PositionCallback, PositionErrorCallback | null | undefined][] = [];
    const geo = {
      calls: 0,
      answer(r: { lat: number; lng: number; acc: number } | number) {
        for (const [ok, no] of waiting.splice(0)) {
          if (typeof r === 'number') no?.({ code: r } as GeolocationPositionError);
          else ok({ coords: { latitude: r.lat, longitude: r.lng, accuracy: r.acc }, timestamp: 0 } as GeolocationPosition);
        }
      },
    };
    (window as unknown as { __geo: typeof geo }).__geo = geo;
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition: (ok: PositionCallback, no?: PositionErrorCallback | null) => {
          geo.calls++;
          waiting.push([ok, no]);
        },
      },
    });
  });
}
const calls = (page: Page) => page.evaluate(() => (window as unknown as { __geo: Geo }).__geo.calls);
const answer = (page: Page, r: { lat: number; lng: number; acc: number } | number) =>
  page.evaluate((v) => (window as unknown as { __geo: Geo }).__geo.answer(v), r);
const HERE = { lat: 12.345678, lng: 65.432109, acc: 12 };

function entries(page: Page): Promise<{ amountMinor: number; place?: unknown }[]> {
  return page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const req = indexedDB.open('lekka-db');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const all = db.transaction('entries', 'readonly').objectStore('entries').getAll();
          all.onsuccess = () => {
            db.close();
            resolve(all.result as { amountMinor: number }[]);
          };
        };
      }),
  );
}

const locationSwitch = (page: Page) => page.getByRole('switch', { name: 'Save Location' });

/** Settings › Save Location, from anywhere. */
async function openLocation(page: Page): Promise<void> {
  await openSettings(page);
  const row = page.getByRole('button', { name: /^Save Location/ });
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
  // Clear of the floating tab bar (see submitSwitch).
  await row.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await row.click();
  await expect(page.getByRole('region', { name: 'Save Location' })).toBeVisible();
  await expect(page.locator('.stack__page')).not.toHaveClass(/is-frozen/);
}

const toggle = (page: Page): Promise<void> => locationSwitch(page).click();

async function add(page: Page, digit: string): Promise<void> {
  await nav(page).getByRole('button', { name: 'Transactions' }).click();
  await page.keyboard.press(digit);
  await page.locator('.chip').filter({ hasText: 'Food' }).click();
  await expect(page.getByTestId('entry-status')).toContainText(`₹${digit}`);
}

async function openEntry(page: Page, amount: string) {
  await nav(page).getByRole('button', { name: 'History' }).click();
  await page.getByRole('button', { name: new RegExp(`₹${amount}\\b`) }).first().click();
  const sheet = page.getByTestId('edit-sheet');
  await expect(sheet).toBeVisible();
  return sheet;
}

test('off by default: nothing is asked and nothing is kept', async ({ page }) => {
  await controlLocation(page);
  await page.goto('/lekka/');
  await startFresh(page);
  await add(page, '5');
  expect(await calls(page)).toBe(0);
  expect((await entries(page))[0]).not.toHaveProperty('place');
  const sheet = await openEntry(page, '5');
  await expect(sheet.getByTestId('edit-added')).toBeVisible();
  await expect(sheet.getByTestId('edit-location')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await openLocation(page);
  await expect(locationSwitch(page)).not.toBeChecked();
});

test('on: the entry is saved at once, the place follows, and Location opens Google Maps', async ({ page }) => {
  const errors = collectErrors(page);
  const csp = await watchCsp(page);
  await controlLocation(page);
  await page.goto('/lekka/');
  await startFresh(page);
  await openLocation(page);
  await toggle(page);
  await expect(locationSwitch(page)).toBeChecked();
  await expect.poll(() => calls(page)).toBe(1); // asked here, not at the first entry
  await answer(page, HERE);
  await expect.poll(async () => (await storedSettings(page)).saveLocation).toBe(true);

  await add(page, '7'); // the announcement means it is stored, with the location still unknown
  await expect.poll(() => calls(page)).toBe(2);
  expect((await entries(page))[0]).not.toHaveProperty('place');

  // Found while the entry is open: the row arrives, and the sheet has nothing to save.
  const sheet = await openEntry(page, '7');
  await answer(page, HERE);
  const link = sheet.getByTestId('edit-location');
  await expect(link).toHaveAttribute(
    'href',
    'https://www.google.com/maps/search/?api=1&query=12.34568%2C65.43211',
  );
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
  await expect.poll(async () => (await entries(page))[0]?.place).toEqual({ lat: 12.34568, lng: 65.43211, acc: 12 });
  expect(errors).toEqual([]);
  expect(await csp()).toEqual([]);
});

test('no place: refused later, found too late, or the entry was deleted meanwhile', async ({ page }) => {
  await controlLocation(page);
  await page.clock.install();
  await page.goto('/lekka/');
  await startFresh(page);
  await openLocation(page);
  await toggle(page);
  await answer(page, HERE);

  await add(page, '3');
  await expect.poll(() => calls(page)).toBe(2);
  await answer(page, 1);

  await add(page, '4');
  await expect.poll(() => calls(page)).toBe(3);
  await page.clock.fastForward(61_000); // the phone was put away
  await answer(page, HERE);

  await add(page, '6');
  await expect.poll(() => calls(page)).toBe(4);
  const sheet = await openEntry(page, '6');
  await sheet.getByRole('button', { name: 'Delete Transaction' }).click();
  await expect(sheet).toBeHidden();
  await answer(page, HERE);

  // A later entry gets its place, so the earlier ones had their chance.
  await add(page, '8');
  await expect.poll(() => calls(page)).toBe(5);
  await answer(page, HERE);
  await expect
    .poll(async () => (await entries(page)).filter((e) => e.place).map((e) => e.amountMinor))
    .toEqual([800]);
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
});

test('an entry for another day has no place', async ({ page }) => {
  await controlLocation(page);
  await page.goto('/lekka/');
  await startFresh(page);
  await openLocation(page);
  await toggle(page);
  await answer(page, HERE);
  await nav(page).getByRole('button', { name: 'Transactions' }).click();
  await page.getByRole('button', { name: /Date and Repeat/ }).click();
  const options = page.getByRole('dialog');
  await options.locator('input[type="date"]').fill('2026-01-05');
  await page.keyboard.press('Escape');
  await expect(options).toBeHidden();
  await add(page, '9');
  await expect.poll(async () => (await entries(page)).length).toBe(1);
  // The next entry, for today, asks once: the one for another day never did.
  await add(page, '1');
  await expect.poll(async () => (await entries(page)).length).toBe(2);
  await expect.poll(() => calls(page)).toBe(2);
});

test('refused when turning on: the switch goes back and says what to do', async ({ page }) => {
  await controlLocation(page);
  await page.goto('/lekka/');
  await startFresh(page);
  await openLocation(page);
  await toggle(page);
  await answer(page, 1);
  await expect(locationSwitch(page)).not.toBeChecked();
  await expect(page.getByText('Location is off for Lekka.')).toBeVisible();
  await expect.poll(async () => (await storedSettings(page)).saveLocation).toBe(false);
});

test.describe('on iPhone', () => {
  test.use({ userAgent: IPHONE });

  test('the Safari step shows while it is on', async ({ page }) => {
    await controlLocation(page);
    await page.goto('/lekka/');
    await startFresh(page);
    await openLocation(page);
    const sub = page.getByTestId('location-page');
    const title = sub.getByRole('heading', { name: 'Allow Location in Safari' });
    await expect(title).toHaveCount(0);
    await toggle(page);
    await answer(page, HERE);
    await expect(title).toBeVisible();
    // Already in Safari: there is no address to go to.
    await expect(sub.locator('ol li')).toHaveCount(2);
    await page.getByRole('button', { name: 'Back to Settings' }).click();
    await expect(page.getByRole('button', { name: /^Save Location/ })).toContainText('On');
  });

  test('from the Home Screen app it gives the address, ready to copy', async ({ page, context, browserName }) => {
    if (browserName === 'chromium') await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { configurable: true, value: true }));
    await controlLocation(page);
    await page.goto('/lekka/');
    await startFresh(page);
    await openLocation(page);
    await toggle(page);
    await answer(page, HERE);
    const sub = page.getByTestId('location-page');
    const { host, origin } = new URL(page.url());
    await expect(sub.locator('ol li').first()).toContainText(`${host}/lekka`);
    if (browserName !== 'chromium') return;
    await sub.getByRole('button', { name: 'Copy Address' }).click();
    await expect(sub.getByRole('button', { name: 'Copied' })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`${origin}/lekka/`);
  });

  test('refused: says so, and the steps are still offered', async ({ page }) => {
    await controlLocation(page);
    await page.goto('/lekka/');
    await startFresh(page);
    await openLocation(page);
    await toggle(page);
    await answer(page, 1);
    await expect(locationSwitch(page)).not.toBeChecked();
    await expect(page.getByText('Location is off for Lekka.')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Allow Location in Safari' })).toBeVisible();
  });
});

test('a rough location says so beside the time', async ({ page }) => {
  await controlLocation(page);
  await page.goto('/lekka/');
  await startFresh(page);
  await openLocation(page);
  await toggle(page);
  await answer(page, HERE);
  await add(page, '2');
  await expect.poll(() => calls(page)).toBe(2);
  await answer(page, { ...HERE, acc: 3200 });
  const sheet = await openEntry(page, '2');
  await expect(sheet.getByTestId('edit-location')).toContainText('Google Maps');
  await expect(sheet.getByTestId('edit-added')).toContainText('. Location is approximate, within 3 km.');
});

test('a location can be removed, and only Save makes it so', async ({ page }) => {
  await controlLocation(page);
  await page.goto('/lekka/');
  await startFresh(page);
  await openLocation(page);
  await toggle(page);
  await answer(page, HERE);
  await add(page, '3');
  await expect.poll(() => calls(page)).toBe(2);
  await answer(page, HERE);
  await expect.poll(async () => (await entries(page))[0]?.place).toBeTruthy();

  let sheet = await openEntry(page, '3');
  await sheet.getByRole('button', { name: 'Remove Location' }).click();
  await expect(sheet.getByTestId('edit-location')).toHaveCount(0);
  await page.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Discard Changes' }).click();
  await expect(sheet).toBeHidden();

  sheet = await openEntry(page, '3');
  await expect(sheet.getByTestId('edit-location')).toBeVisible();
  await sheet.getByRole('button', { name: 'Remove Location' }).click();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(sheet).toBeHidden();
  await expect.poll(async () => (await entries(page))[0]).not.toHaveProperty('place');
  expect((await entries(page))[0]?.amountMinor).toBe(300);
});

test('saved locations can all be removed from Manage Data', async ({ page }) => {
  await controlLocation(page);
  await page.goto('/lekka/');
  await startFresh(page);
  await openLocation(page);
  await toggle(page);
  await answer(page, HERE);
  for (const [i, n] of ['3', '4'].entries()) {
    await add(page, n);
    await expect.poll(() => calls(page)).toBe(i + 2);
    await answer(page, HERE);
    await expect.poll(async () => (await entries(page)).filter((e) => e.place).length).toBe(i + 1);
  }
  await nav(page).getByRole('button', { name: 'Settings' }).click();
  await backToSettings(page);
  await openData(page);
  const row = page.getByRole('button', { name: 'Remove Saved Locations…' });
  await row.click();
  const sheet = page.getByRole('dialog', { name: 'Remove Locations?' });
  await expect(sheet).toContainText('from 2 entries');
  await sheet.getByRole('button', { name: 'Cancel' }).click();
  await expect(sheet).toBeHidden();
  expect((await entries(page)).filter((e) => e.place)).toHaveLength(2);
  await row.click();
  await sheet.getByRole('button', { name: 'Remove Locations' }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByText('Removed the location from 2 entries.')).toBeVisible();
  await expect(row).toHaveCount(0);
  const left = await entries(page);
  expect(left.map((e) => e.amountMinor).sort()).toEqual([300, 400]);
  expect(left.filter((e) => e.place)).toEqual([]);
});
