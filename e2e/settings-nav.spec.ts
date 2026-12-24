// Pages pushed inside Settings (docs/design.md 8.16): a chevron row pushes a
// page with "‹ Settings"; Escape, the back button, an edge swipe or tapping
// the Settings tab again pops it. Rows that act or start a task have no
// chevron. Touches go through CDP (Chromium phone project only).
import { expect, test, type CDPSession, type Locator, type Page } from '@playwright/test';
import {
  collectErrors,
  nav,
  openSettings,
  openTagsPage,
  openTagsSheet,
  restoreFile,
  startFresh,
  syntheticBackup,
  watchCsp,
} from './helpers.ts';

const settingsTitle = (page: Page): Locator => page.getByRole('heading', { level: 1, name: 'Settings' });

async function names(sub: Locator): Promise<string[]> {
  return sub.locator('.tag-row__name').evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value));
}

/** Where a box comes to rest horizontally (two readings 80 ms apart agree). */
async function restingX(el: Locator): Promise<number> {
  let last = (await el.boundingBox())?.x ?? NaN;
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 80));
    const now = (await el.boundingBox())?.x ?? NaN;
    if (Math.abs(now - last) < 0.5) return now;
    last = now;
  }
  return last;
}

/** A one-finger touch drag through `points`; `hold` ms still before lifting (no flick). */
async function touchDrag(cdp: CDPSession, points: readonly { x: number; y: number }[], hold = 0): Promise<void> {
  const [first, ...rest] = points;
  if (!first) return;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [first] });
  for (const p of rest) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [p] });
    await new Promise((r) => setTimeout(r, 16));
  }
  if (hold) await new Promise((r) => setTimeout(r, hold));
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

function line(from: { x: number; y: number }, to: { x: number; y: number }, steps: number) {
  return Array.from({ length: steps + 1 }, (_, i) => ({
    x: from.x + ((to.x - from.x) * i) / steps,
    y: from.y + ((to.y - from.y) * i) / steps,
  }));
}

test.describe('Settings rows', () => {
  test('a chevron only on rows that push; actions end in “…” and have none', async ({ page }) => {
    await page.goto('/lekka/');
    await startFresh(page);
    await openSettings(page);
    for (const name of ['Expense Tags', 'Income Tags', 'Device Diagnostics']) {
      const row = page.getByRole('button', { name, exact: true });
      await expect(row).toHaveClass(/row-action--nav/);
      await expect(row.locator('.row-action__chev')).toHaveCount(1);
    }
    for (const name of ['Back Up Now', 'Restore from Backup…', 'Export CSV', 'Import from Nudget…']) {
      const row = page.getByRole('button', { name: new RegExp(`^${name}`) });
      await expect(row).toBeVisible();
      await expect(row).not.toHaveClass(/row-action--nav/);
      await expect(row.locator('.row-action__chev')).toHaveCount(0);
    }
    // No link out of the app any more.
    await expect(page.locator('a[href$="diag.html"]')).toHaveCount(0);
  });

  test('the welcome screen words its choices the same way', async ({ page }) => {
    await page.goto('/lekka/');
    await expect(page.getByRole('button', { name: /^Restore from Backup…/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Import from Nudget…/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Start Fresh / })).toBeVisible();
  });
});

test.describe('pushed pages', () => {
  test('push and pop with the back button: focus moves in and comes back, the root keeps its place', async ({
    page,
  }) => {
    const errors = collectErrors(page);
    await page.goto('/lekka/');
    await startFresh(page);
    await openSettings(page);
    const row = page.getByRole('button', { name: 'Income Tags', exact: true });
    await row.scrollIntoViewIfNeeded();
    await page.evaluate(() => window.scrollBy(0, 40));
    const y = await page.evaluate(() => window.scrollY);
    await row.click();
    const sub = page.getByRole('region', { name: 'Income Tags' });
    await expect(sub.getByRole('heading', { level: 1, name: 'Income Tags' })).toBeFocused();
    await expect(settingsTitle(page)).toBeHidden();
    expect(await names(sub)).toEqual(['Salary', 'Bonus', 'Gift']);
    // The page starts at the top, and the root's content is out of the way.
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
    await expect(page.getByRole('button', { name: 'Export CSV' })).toBeHidden();

    await sub.getByRole('button', { name: 'Back to Settings' }).click();
    await expect(sub).toBeHidden();
    await expect(settingsTitle(page)).toBeAttached();
    await expect(row).toBeFocused();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeCloseTo(y, -1);
    expect(errors).toEqual([]);
  });

  test('Escape pops (after cancelling a name edit first)', async ({ page }) => {
    await page.goto('/lekka/');
    await startFresh(page);
    const sub = await openTagsPage(page, 'Expense');
    const food = sub.getByRole('textbox', { name: 'Rename Food' });
    await food.fill('Fooo');
    await food.press('Escape');
    await expect(sub).toBeVisible();
    await expect(food).toHaveValue('Food');
    await food.press('Escape');
    await expect(sub).toBeHidden();
    await expect(page.getByRole('button', { name: 'Expense Tags', exact: true })).toBeFocused();
  });

  test('tapping the Settings tab again pops to the root', async ({ page }) => {
    await page.goto('/lekka/');
    await startFresh(page);
    const sub = await openTagsPage(page, 'Expense');
    await nav(page).getByRole('button', { name: 'Settings' }).click();
    await expect(sub).toBeHidden();
    await expect(settingsTitle(page)).toBeVisible();
  });

  test('switching tabs and back keeps the page; a reload starts on Transactions', async ({ page }) => {
    await page.goto('/lekka/');
    await startFresh(page);
    const sub = await openTagsPage(page, 'Expense');
    await nav(page).getByRole('button', { name: 'History' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'History' })).toBeVisible();
    await nav(page).getByRole('button', { name: 'Settings' }).click();
    await expect(sub.getByRole('heading', { level: 1, name: 'Expense Tags' })).toBeVisible();
    await expect(settingsTitle(page)).toBeHidden();
    // And it still pops back to the root, with focus on the row.
    await sub.getByRole('button', { name: 'Back to Settings' }).click();
    await expect(settingsTitle(page)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Expense Tags', exact: true })).toBeFocused();

    await openTagsPage(page, 'Income');
    await page.reload();
    await expect(page.getByTestId('amount-tile')).toBeVisible();
    await openSettings(page);
    await expect(page.getByRole('region', { name: 'Income Tags' })).toHaveCount(0);
  });

  test('under reduced motion the page crossfades instead of sliding', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/lekka/');
    await startFresh(page);
    await openSettings(page);
    await page.getByRole('button', { name: 'Expense Tags', exact: true }).click();
    const layer = page.locator('.stack__page');
    // Mid-move it fades and never leaves its place.
    const moves = await layer.evaluate((el) =>
      el.getAnimations().map((a) => Object.keys((a as Animation & { effect: KeyframeEffect }).effect.getKeyframes()[0] ?? {})),
    );
    expect(moves.flat()).not.toContain('transform');
    await expect(layer).not.toHaveClass(/is-frozen/);
    const main = await page.locator('main.app__main').boundingBox();
    expect((await layer.boundingBox())?.x).toBe(main?.x);
    await page.getByRole('button', { name: 'Back to Settings' }).click();
    await expect(settingsTitle(page)).toBeVisible();
    await expect(layer).toHaveCount(0);
  });

  test('Edit Tags on Transactions still opens the sheet', async ({ page }) => {
    await page.goto('/lekka/');
    await startFresh(page);
    const sheet = await openTagsSheet(page, 'Expense');
    await expect(sheet).toHaveAttribute('aria-modal', 'true');
    await expect(sheet.getByRole('textbox', { name: 'Rename Food' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
  });

  test('the tag editor works on the page: add, and drag to reorder', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/lekka/');
    await startFresh(page);
    const sub = await openTagsPage(page, 'Income');
    await sub.getByRole('textbox', { name: 'New Tag Name' }).fill('Interest');
    await sub.getByRole('button', { name: 'Add', exact: true }).click();
    await expect.poll(() => names(sub)).toEqual(['Salary', 'Bonus', 'Gift', 'Interest']);

    const handle = sub.getByRole('slider', { name: 'Reorder Salary' });
    const box = await handle.boundingBox();
    if (!box) throw new Error('no handle');
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + 30, { steps: 4 });
    await page.mouse.move(x, y + 110, { steps: 8 });
    await page.mouse.up();
    await expect.poll(() => names(sub)).toEqual(['Bonus', 'Gift', 'Salary', 'Interest']);
    await expect(sub.getByRole('status')).toContainText('Salary moved to position 3 of 4');
    await expect(sub).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('Device Diagnostics shows the checks in the app, within the CSP', async ({ page }) => {
    const errors = collectErrors(page);
    const csp = await watchCsp(page);
    await page.goto('/lekka/');
    await startFresh(page);
    await openSettings(page);
    await page.getByRole('button', { name: 'Device Diagnostics' }).click();
    const sub = page.getByRole('region', { name: 'Device Diagnostics' });
    await expect(sub.getByRole('heading', { level: 1, name: 'Device Diagnostics' })).toBeFocused();
    await expect(sub.getByText('crypto.randomUUID: true')).toBeVisible();
    await expect(sub.getByRole('heading', { level: 2, name: '1. Environment' })).toBeVisible();
    // The standalone page's own heading is not repeated under the bar.
    await expect(sub.getByRole('heading', { name: 'Lekka diagnostics' })).toHaveCount(0);
    await sub.getByRole('button', { name: /Run commit latency/ }).click();
    await expect(sub.getByText(/^idb read-back: 40 records/)).toBeVisible();
    await sub.getByRole('button', { name: 'Back to Settings' }).click();
    await expect(settingsTitle(page)).toBeVisible();
    // Its styles stay inside it: the root's rows are unchanged.
    await expect(page.getByRole('button', { name: 'Export CSV' })).toHaveCSS('border-radius', '0px');
    expect(await csp()).toEqual([]);
    expect(errors).toEqual([]);
  });

  test('a long root list comes back where it was after a page', async ({ page }) => {
    await page.goto('/lekka/');
    await startFresh(page);
    await openSettings(page);
    await restoreFile(page, syntheticBackup(10));
    const row = page.getByRole('button', { name: 'Device Diagnostics' });
    await row.scrollIntoViewIfNeeded();
    const y = await page.evaluate(() => window.scrollY);
    expect(y).toBeGreaterThan(100);
    await row.click();
    const sub = page.getByRole('region', { name: 'Device Diagnostics' });
    await expect(sub.getByText('crypto.randomUUID: true')).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 300));
    await page.keyboard.press('Escape');
    await expect(sub).toBeHidden();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeCloseTo(y, -1);
    await expect(row).toBeInViewport();
  });
});

test.describe('edge swipe back (touch)', () => {
  test.beforeEach(({ isMobile, browserName }) => {
    test.skip(!isMobile || browserName !== 'chromium', 'phone, touch through CDP');
  });

  test('a swipe from the leading edge follows the finger and pops past a third', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/lekka/');
    await startFresh(page);
    const sub = await openTagsPage(page, 'Expense');
    const layer = page.locator('.stack__page');
    expect(await restingX(layer)).toBe(0);
    const cdp = await page.context().newCDPSession(page);
    const pts = line({ x: 6, y: 420 }, { x: 156, y: 428 }, 10);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pts[0] ?? { x: 6, y: 420 }] });
    for (const p of pts.slice(1)) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [p] });
      await new Promise((r) => setTimeout(r, 16));
    }
    // Mid-swipe: the page is where the finger is, the root shows beside it.
    expect((await layer.boundingBox())?.x).toBeCloseTo(150, -1);
    await expect(settingsTitle(page)).toBeVisible();
    await new Promise((r) => setTimeout(r, 150));
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(sub).toBeHidden();
    await expect(settingsTitle(page)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Expense Tags', exact: true })).toBeFocused();
    expect(errors).toEqual([]);
  });

  test('a short swipe springs back; a quick flick pops', async ({ page }) => {
    await page.goto('/lekka/');
    await startFresh(page);
    const sub = await openTagsPage(page, 'Income');
    const layer = page.locator('.stack__page');
    const cdp = await page.context().newCDPSession(page);
    await touchDrag(cdp, line({ x: 6, y: 420 }, { x: 86, y: 424 }, 8), 150);
    await expect(sub).toBeVisible();
    expect(await restingX(layer)).toBe(0);
    await expect(settingsTitle(page)).toBeHidden();
    await expect(layer).not.toHaveClass(/is-frozen/);
    // Still a working page afterwards.
    expect(await names(sub)).toEqual(['Salary', 'Bonus', 'Gift']);

    // Short, but fast and rightward: a flick.
    await touchDrag(cdp, line({ x: 6, y: 420 }, { x: 96, y: 420 }, 3));
    await expect(sub).toBeHidden();
    await expect(settingsTitle(page)).toBeVisible();
  });

  test('swipes that are not edge swipes do nothing to the page', async ({ page }) => {
    await page.goto('/lekka/');
    await startFresh(page);
    await openSettings(page);
    await page.getByRole('button', { name: 'Device Diagnostics' }).click();
    const sub = page.getByRole('region', { name: 'Device Diagnostics' });
    const layer = page.locator('.stack__page');
    await expect(layer).not.toHaveClass(/is-frozen/);
    await expect(sub.getByText('crypto.randomUUID: true')).toBeVisible();
    const cdp = await page.context().newCDPSession(page);
    // Sideways from mid-screen: not from the edge.
    await touchDrag(cdp, line({ x: 120, y: 420 }, { x: 330, y: 420 }, 10), 100);
    // Up from the edge: a scroll, not a pop.
    await touchDrag(cdp, line({ x: 8, y: 700 }, { x: 14, y: 300 }, 10));
    await expect(sub).toBeVisible();
    expect(await restingX(layer)).toBe(0);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(50);
  });

  test('dragging a tag handle on the page reorders and does not pop it', async ({ page }) => {
    await page.goto('/lekka/');
    await startFresh(page);
    const sub = await openTagsPage(page, 'Income');
    const handle = sub.getByRole('slider', { name: 'Reorder Salary' });
    const box = await handle.boundingBox();
    if (!box) throw new Error('no handle');
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    const cdp = await page.context().newCDPSession(page);
    await touchDrag(cdp, line({ x, y }, { x: x + 4, y: y + 110 }, 12), 100);
    await expect(sub.getByRole('status')).toContainText('Salary moved to position 3 of 3');
    expect(await names(sub)).toEqual(['Bonus', 'Gift', 'Salary']);
    await expect(sub).toBeVisible();
    expect(await restingX(page.locator('.stack__page'))).toBe(0);
  });
});
