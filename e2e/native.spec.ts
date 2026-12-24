// Native-app behaviour of the installed app: controls that own a drag keep it
// inside a sheet, tabs keep their place, re-tapping a tab scrolls to the top,
// a dismissing tap outside a menu does nothing else, and the keyboard room
// in sheets is zero with no keyboard. Real touches go through CDP (Chromium).
import { expect, test, type CDPSession, type Locator, type Page } from '@playwright/test';
import { collectErrors, nav, openSettings, restoreFile, startFresh } from './helpers.ts';
import { historyBackup, NOW, TZ } from './history-fixture.ts';

test.use({ timezoneId: TZ });

async function boot(page: Page, backup: string): Promise<void> {
  await page.clock.install({ time: NOW });
  await page.goto('/lekka/');
  await expect(page.getByRole('heading', { level: 1, name: 'Welcome to Lekka' })).toBeVisible();
  await restoreFile(page, backup);
  await expect(nav(page)).toBeVisible();
}

/** Where a moving box comes to rest (two readings 80 ms apart agree). */
async function atRest(el: Locator): Promise<{ x: number; y: number; width: number; height: number }> {
  for (let i = 0; i < 60; i++) {
    const a = await el.boundingBox();
    await new Promise((r) => setTimeout(r, 80));
    const b = await el.boundingBox();
    if (a && b && Math.abs(a.y - b.y) < 0.5) return b;
  }
  throw new Error('never came to rest');
}

/**
 * A one-finger touch drag through the given points, as real touch input.
 * Returns how far `watch` had moved (its top edge) with the finger still down:
 * a sheet springs back once let go, so only then does a drag show.
 */
async function touchDrag(cdp: CDPSession, points: readonly { x: number; y: number }[], watch: Locator): Promise<number> {
  const [first, ...rest] = points;
  if (!first) return 0;
  const top = async (): Promise<number> => (await watch.boundingBox())?.y ?? 0;
  const start = await top();
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [first] });
  for (const p of rest) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [p] });
    await new Promise((r) => setTimeout(r, 16));
  }
  const moved = Math.abs((await top()) - start);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  return moved;
}

function line(from: { x: number; y: number }, to: { x: number; y: number }, steps: number) {
  return Array.from({ length: steps + 1 }, (_, i) => ({
    x: from.x + ((to.x - from.x) * i) / steps,
    y: from.y + ((to.y - from.y) * i) / steps,
  }));
}

test.describe('sheet drags yield to controls that own the drag (touch)', () => {
  test.beforeEach(({ isMobile, browserName }) => {
    test.skip(!isMobile || browserName !== 'chromium', 'phone sheet, touch through CDP');
  });

  test('dragging a tag reorder handle reorders and does not move the sheet', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/lekka/');
    await startFresh(page);
    await openSettings(page);
    await page.getByRole('button', { name: /^Income Tags/ }).click();
    const sheet = page.getByRole('dialog', { name: 'Income Tags' });
    await expect(sheet).toBeVisible();
    const before = await atRest(sheet);
    const handle = sheet.getByRole('slider', { name: 'Reorder Salary' });
    const box = await handle.boundingBox();
    if (!box) throw new Error('no handle');
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    const cdp = await page.context().newCDPSession(page);
    // Down, as the list sits at its top: before the fix this pulled the sheet with it.
    expect(await touchDrag(cdp, line({ x, y }, { x, y: y + 110 }, 12), sheet)).toBeLessThan(1);
    const after = await atRest(sheet);
    expect(Math.abs(after.y - before.y)).toBeLessThan(1);
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole('status')).toContainText('Salary moved to position 3 of 3');
    expect(errors).toEqual([]);
  });

  test('sliding the savings slider with a downward drift does not move the sheet', async ({ page }) => {
    await page.goto('/lekka/');
    await startFresh(page);
    await page.getByTestId('amount-tile').click();
    await expect(page.getByTestId('amount-tile')).toHaveAttribute('data-mode', 'income');
    await page.getByTestId('options-button').click();
    const dialog = page.getByRole('dialog', { name: 'Income Options' });
    await expect(dialog).toBeVisible();
    const before = await atRest(dialog);
    const slider = dialog.getByLabel('Savings Percentage');
    const box = await slider.boundingBox();
    if (!box) throw new Error('no slider');
    const y = box.y + box.height / 2;
    const cdp = await page.context().newCDPSession(page);
    expect(await touchDrag(cdp, line({ x: box.x + 8, y }, { x: box.x + box.width * 0.6, y: y + 30 }, 12), dialog)).toBeLessThan(1);
    const after = await atRest(dialog);
    expect(Math.abs(after.y - before.y)).toBeLessThan(1);
    // The slider followed the finger.
    expect(Number(await slider.inputValue())).toBeGreaterThan(40);
    await expect(dialog).toBeVisible();
  });

  test('a mostly sideways move in a sheet body does not drag the sheet', async ({ page }) => {
    await page.goto('/lekka/');
    await startFresh(page);
    await openSettings(page);
    await page.getByRole('button', { name: /^Income Tags/ }).click();
    const sheet = page.getByRole('dialog', { name: 'Income Tags' });
    const before = await atRest(sheet);
    const body = sheet.locator('.sheet__body');
    const box = await body.boundingBox();
    if (!box) throw new Error('no body');
    const cdp = await page.context().newCDPSession(page);
    const from = { x: box.x + box.width * 0.2, y: box.y + 40 };
    expect(await touchDrag(cdp, line(from, { x: from.x + 160, y: from.y + 60 }, 12), sheet)).toBeLessThan(1);
    const after = await atRest(sheet);
    expect(Math.abs(after.y - before.y)).toBeLessThan(1);
  });
});

test.describe('sheet drags from the content still work (touch)', () => {
  test('a downward pull in the body at its top drags the sheet', async ({ page, isMobile, browserName }) => {
    test.skip(!isMobile || browserName !== 'chromium', 'phone sheet, touch through CDP');
    await page.goto('/lekka/');
    await startFresh(page);
    await openSettings(page);
    await page.getByRole('button', { name: /^Income Tags/ }).click();
    const sheet = page.getByRole('dialog', { name: 'Income Tags' });
    await atRest(sheet);
    const box = await sheet.locator('.sheet__body').boundingBox();
    if (!box) throw new Error('no body');
    const cdp = await page.context().newCDPSession(page);
    const from = { x: box.x + box.width * 0.5, y: box.y + 20 };
    expect(await touchDrag(cdp, line(from, { x: from.x + 10, y: from.y + 80 }, 12), sheet)).toBeGreaterThan(30);
  });
});

/** The first History row whose top is below the compact bar: its key and where it sits. */
function firstVisibleRow(page: Page) {
  return page.evaluate(() => {
    for (const b of document.querySelectorAll<HTMLElement>('[data-testid="history-list"] [data-key]')) {
      const r = b.getBoundingClientRect();
      if (r.top >= 120 && r.height > 0) return { key: b.dataset['key'] ?? '', top: Math.round(r.top) };
    }
    return null;
  });
}

test.describe('tabs keep their place', () => {
  test('History scroll and an open group, and an open Insights card, survive switching tabs', async ({ page }) => {
    test.setTimeout(60_000);
    await boot(page, historyBackup());
    await nav(page).getByRole('button', { name: 'History' }).click();
    const list = page.getByTestId('history-list');
    await expect(list).toBeVisible();
    // Open the first Repeating group (it stays open across the switch).
    const group = list.locator('button.hrow[aria-expanded]').first();
    await group.click();
    await expect(group).toHaveAttribute('aria-expanded', 'true');
    const groupKey = await group.evaluate((b) => b.closest<HTMLElement>('[data-key]')?.dataset['key'] ?? '');

    // Scroll down the way a finger does, so the rows on the way are measured
    // (their real heights differ from the estimates the list starts with).
    for (let i = 0; i < 12; i++) {
      await page.evaluate(() => scrollBy(0, 500));
      await page.waitForTimeout(60);
    }
    await page.waitForTimeout(500);
    const y = await page.evaluate(() => scrollY);
    const row = await firstVisibleRow(page);
    expect(row).not.toBeNull();

    // To Insights, open a card, and back.
    await nav(page).getByRole('button', { name: 'Insights' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Insights' })).toBeVisible();
    const spending = page.getByTestId('summary-spending').locator('.icard__head');
    await spending.click();
    await expect(spending).toHaveAttribute('aria-expanded', 'true');
    await page.evaluate(() => scrollTo(0, 300));
    await page.waitForTimeout(200);
    const insightsY = await page.evaluate(() => scrollY);

    await nav(page).getByRole('button', { name: 'History' }).click();
    await expect(list).toBeVisible();
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(y);
    await page.waitForTimeout(300);
    expect(await firstVisibleRow(page)).toEqual(row);

    await page.evaluate(() => scrollTo(0, 0));
    await expect(list.locator(`[data-key="${groupKey}"] button.hrow[aria-expanded]`)).toHaveAttribute('aria-expanded', 'true');

    // Back to Insights: the card is still open, at the same place.
    await nav(page).getByRole('button', { name: 'Insights' }).click();
    await expect(page.getByTestId('summary-spending').locator('.icard__head')).toHaveAttribute('aria-expanded', 'true');
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(insightsY);
  });

  test('re-tapping the tab shown scrolls it to the top', async ({ page }) => {
    await boot(page, historyBackup());
    await nav(page).getByRole('button', { name: 'History' }).click();
    await expect(page.getByTestId('history-list')).toBeVisible();
    await page.evaluate(() => scrollTo(0, 3000));
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(3000);
    await nav(page).getByRole('button', { name: 'History' }).click();
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
    await expect(page.getByRole('heading', { level: 1, name: 'History' })).toBeVisible();
  });
});

test.describe('History Filter menu', () => {
  test('a tap outside the open menu only closes it', async ({ page }) => {
    await boot(page, historyBackup());
    await nav(page).getByRole('button', { name: 'History' }).click();
    const list = page.getByTestId('history-list');
    await expect(list).toBeVisible();
    const row = list.locator('button.hrow:not([aria-expanded])').nth(2);
    await expect(row).toBeVisible();
    await page.getByTestId('history-filter').click();
    await expect(page.getByRole('menu')).toBeVisible();
    const box = await row.boundingBox();
    if (!box) throw new Error('no row');
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(page.getByRole('menu')).toBeHidden();
    await page.waitForTimeout(300);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    // The next tap on the row does open it.
    await row.click();
    await expect(page.getByRole('dialog', { name: 'Edit Transaction' })).toBeVisible();
  });

  test('a tap on the tab bar while the menu is open only closes it', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'tab bar is the phone navigation');
    await boot(page, historyBackup());
    await nav(page).getByRole('button', { name: 'History' }).click();
    await page.getByTestId('history-filter').click();
    await expect(page.getByRole('menu')).toBeVisible();
    const tab = nav(page).getByRole('button', { name: 'Insights' });
    const box = await tab.boundingBox();
    if (!box) throw new Error('no tab');
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(page.getByRole('menu')).toBeHidden();
    await expect(page.getByRole('heading', { level: 1, name: 'History' })).toBeVisible();
  });
});

test.describe('keyboard room in sheets', () => {
  test('is 0 with no keyboard, and focusing a field changes nothing', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/lekka/');
    await startFresh(page);
    await openSettings(page);
    await page.getByRole('button', { name: /^Expense Tags/ }).click();
    const sheet = page.getByRole('dialog', { name: 'Expense Tags' });
    await expect(sheet).toBeVisible();
    const before = await atRest(sheet);
    const kb = () => page.locator('.sheet-root').evaluate((el) => getComputedStyle(el).getPropertyValue('--kb').trim());
    expect(await kb()).toBe('0px');
    const scrollTop = () => sheet.locator('.sheet__body').evaluate((b) => b.scrollTop);
    const top0 = await scrollTop();
    await sheet.locator('.tag-row__name').first().focus();
    await page.waitForTimeout(200);
    expect(await kb()).toBe('0px');
    expect(await scrollTop()).toBe(top0);
    expect(Math.abs((await atRest(sheet)).y - before.y)).toBeLessThan(1);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    expect(errors).toEqual([]);
  });
});
