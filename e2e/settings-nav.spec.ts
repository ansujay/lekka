// Pages pushed inside Settings (docs/design.md 8.16): a chevron row pushes a
// page with "‹ Settings"; Escape, the back button, an edge swipe or tapping
// the Settings tab again pops it. Rows that act or start a task have no
// chevron. Touches go through CDP (Chromium phone project only).
import { expect, test, type CDPSession, type Locator, type Page } from '@playwright/test';
import {
  collectErrors,
  nav,
  backToSettings,
  openData,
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
  // Each touch carries its own time, 16 ms apart, so the finger's speed does
  // not depend on how busy the machine running the test is.
  let at = Date.now() / 1000;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [first], timestamp: at });
  for (const p of rest) {
    at += 0.016;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [p], timestamp: at });
    await new Promise((r) => setTimeout(r, 16));
  }
  if (hold) await new Promise((r) => setTimeout(r, hold));
  at += (hold || 1) / 1000;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [], timestamp: at });
}

function line(from: { x: number; y: number }, to: { x: number; y: number }, steps: number) {
  return Array.from({ length: steps + 1 }, (_, i) => ({
    x: from.x + ((to.x - from.x) * i) / steps,
    y: from.y + ((to.y - from.y) * i) / steps,
  }));
}

/**
 * Applies the app's own `display-mode: standalone` rules, as if it ran from
 * the Home Screen (no browser lets a test emulate that media feature).
 */
async function asInstalled(page: Page): Promise<void> {
  const applied = await page.evaluate(() => {
    let n = 0;
    for (const sheet of document.styleSheets) {
      for (const rule of sheet.cssRules) {
        if (rule instanceof CSSMediaRule && /display-mode:\s*standalone/.test(rule.media.mediaText)) {
          rule.media.mediaText = 'all';
          n++;
        }
      }
    }
    return n;
  });
  expect(applied).toBeGreaterThan(0);
}

/** Taps Back without moving focus (as a tap on iOS, which does not blur the field being typed in). */
async function backNoBlur(page: Page): Promise<void> {
  await page.evaluate(() => document.querySelector<HTMLElement>('.subpage-bar__back')?.click());
}

/** Taps a tab in the tab bar from inside the page (no wait for anything). */
async function tapTab(page: Page, label: string): Promise<void> {
  await page.evaluate((l) => {
    const bar = document.querySelector('nav[aria-label="Main"]');
    [...(bar?.querySelectorAll('button') ?? [])].find((b) => b.textContent?.includes(l))?.click();
  }, label);
}

/** Puts a finger down at the leading edge and drags it to `x`, without lifting. */
async function holdSwipe(cdp: CDPSession, x: number, y = 420): Promise<void> {
  const pts = line({ x: 6, y }, { x, y: y + 4 }, 8);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pts[0] ?? { x: 6, y }] });
  for (const p of pts.slice(1)) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [p] });
    await new Promise((r) => setTimeout(r, 16));
  }
  // Held still, so the release is no flick.
  await new Promise((r) => setTimeout(r, 150));
}

/** Taps a push row and, `ms` later (inside the move), runs `then` in the page. Reports whether the move was still running. */
async function midPush(page: Page, id: string, ms: number, then: 'escape' | 'history' | 'settings'): Promise<boolean> {
  return page.evaluate(
    async ([rowId, wait, action]) => {
      document.querySelector<HTMLElement>(`[data-push="${rowId}"]`)?.click();
      await new Promise((r) => setTimeout(r, wait));
      const layer = document.querySelector('.stack__page');
      const moving = !!layer?.classList.contains('is-frozen') && layer.getAnimations().length > 0;
      if (action === 'escape') {
        (document.activeElement ?? document.body).dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
        );
      } else {
        const label = action === 'history' ? 'History' : 'Settings';
        const nav = document.querySelector('nav[aria-label="Main"]');
        [...(nav?.querySelectorAll('button') ?? [])].find((b) => b.textContent?.includes(label))?.click();
      }
      return moving;
    },
    [id, ms, then] as const,
  );
}

test.describe('Settings rows', () => {
  test('a chevron only on rows that push; actions end in “…” and have none', async ({ page }) => {
    await page.goto('/lekka/');
    await startFresh(page);
    await openSettings(page);
    for (const name of ['Expense Tags', 'Income Tags', 'About Lekka', 'Device Diagnostics']) {
      const row = page.getByRole('button', { name, exact: true });
      await expect(row).toHaveClass(/row-action--nav/);
      await expect(row.locator('.row-action__chev')).toHaveCount(1);
    }
    await expect(page.getByRole('button', { name: /^Manage Data/ })).toHaveClass(/row-action--nav/);
    // The tasks themselves are on Manage Data.
    await expect(page.getByRole('button', { name: /^(Back Up Now|Restore from|Export CSV|Import from|Delete All)/ })).toHaveCount(0);
    await openData(page);
    for (const name of ['Back Up Now', 'Restore from Backup…', 'Export CSV', 'Import from Nudget…', 'Delete All Data…']) {
      const row = page.getByRole('button', { name: new RegExp(`^${name}`) });
      await expect(row).toBeVisible();
      await expect(row).not.toHaveClass(/row-action--nav/);
      await expect(row.locator('.row-action__chev')).toHaveCount(0);
    }
    await backToSettings(page);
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
    // Short enough that Settings scrolls.
    await page.setViewportSize({ width: page.viewportSize()?.width ?? 393, height: 560 });
    await openSettings(page);
    const row = page.getByRole('button', { name: 'Income Tags', exact: true });
    await row.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    // Playwright may scroll again before it clicks (when its first try finds the row still moving),
    // so the place to come back to is where the page is at the press itself.
    await page.evaluate(() => {
      addEventListener('pointerdown', () => { document.documentElement.dataset['pressY'] = String(window.scrollY); }, { capture: true, once: true });
    });
    await row.click();
    const y = await page.evaluate(() => Number(document.documentElement.dataset['pressY']));
    expect(y).toBeGreaterThan(0);
    const sub = page.getByRole('region', { name: 'Income Tags' });
    await expect(sub.getByRole('heading', { level: 1, name: 'Income Tags' })).toBeFocused();
    await expect(settingsTitle(page)).toBeHidden();
    expect(await names(sub)).toEqual(['Salary', 'Bonus', 'Gift']);
    // The page starts at the top, and the root's content is out of the way.
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
    await expect(page.getByRole('button', { name: /^Manage Data/ })).toBeHidden();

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
    // Read the move as soon as the tap is committed (React renders a click's
    // update in a microtask queued during the click; this one runs after it).
    const moves = await page.evaluate(async () => {
      document.querySelector<HTMLElement>('[data-push="tags-expense"]')?.click();
      await new Promise<void>((r) => queueMicrotask(r));
      const el = document.querySelector('.stack__page');
      return (el?.getAnimations() ?? []).map((a) =>
        Object.keys((a.effect as KeyframeEffect).getKeyframes()[0] ?? {}),
      );
    });
    const layer = page.locator('.stack__page');
    expect(moves.flat()).toContain('opacity');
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

  test('About Lekka explains the app; the Home Screen tips show only in a browser tab', async ({ page }) => {
    const errors = collectErrors(page);
    const csp = await watchCsp(page);
    await page.goto('/lekka/');
    await expect(page.getByTestId('install-tip')).toBeVisible();
    await startFresh(page);
    await openSettings(page);
    await page.getByRole('button', { name: 'About Lekka', exact: true }).click();
    const sub = page.getByRole('region', { name: 'About Lekka' });
    await expect(sub.getByRole('heading', { level: 1, name: 'About Lekka' })).toBeFocused();
    for (const name of ['Getting Started', 'How the Numbers Work', 'Your Data']) {
      await expect(sub.getByRole('heading', { level: 2, name })).toBeVisible();
    }
    // The icon really loaded.
    expect(await sub.locator('img').evaluate((i: HTMLImageElement) => i.decode().then(() => i.naturalWidth))).toBeGreaterThan(0);
    const install = sub.getByRole('heading', { name: 'Add It to Your Home Screen' });
    await expect(install).toBeVisible();
    await asInstalled(page);
    await expect(install).toBeHidden();
    await expect(sub.getByRole('heading', { name: 'Back Up Now and Then' })).toBeVisible();
    await sub.getByRole('button', { name: 'Back to Settings' }).click();
    await expect(page.getByRole('button', { name: 'About Lekka', exact: true })).toBeFocused();
    expect(await csp()).toEqual([]);
    expect(errors).toEqual([]);
  });

  test('the welcome screen’s Home Screen tip is gone once installed', async ({ page }) => {
    await page.goto('/lekka/');
    await expect(page.getByTestId('install-tip')).toBeVisible();
    await asInstalled(page);
    await expect(page.getByTestId('install-tip')).toBeHidden();
    await expect(page.getByRole('button', { name: /^Start Fresh / })).toBeVisible();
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
    await expect(page.getByRole('button', { name: /^Manage Data/ })).toHaveCSS('border-radius', '0px');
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

test.describe('pushed pages: interruptions and edits', () => {
  test('a pop during the push turns it round', async ({ page }) => {
    await page.goto('/lekka/');
    await startFresh(page);
    await openSettings(page);
    expect(await midPush(page, 'tags-income', 80, 'escape')).toBe(true);
    await expect(page.locator('.stack__page')).toHaveCount(0);
    await expect(settingsTitle(page)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Income Tags', exact: true })).toBeFocused();
    // And the Settings tab, tapped during a push, does the same.
    expect(await midPush(page, 'tags-expense', 80, 'settings')).toBe(true);
    await expect(page.locator('.stack__page')).toHaveCount(0);
    await expect(settingsTitle(page)).toBeVisible();
  });

  test('a double tap on a row pushes once, and the root takes no taps while a page is up', async ({ page }) => {
    await page.goto('/lekka/');
    await startFresh(page);
    await openSettings(page);
    await page.evaluate(() => {
      const row = document.querySelector<HTMLElement>('[data-push="tags-income"]');
      row?.click();
      row?.click();
      document.querySelector<HTMLElement>('[data-push="diagnostics"]')?.click();
    });
    await expect(page.locator('.stack__page')).toHaveCount(1);
    const sub = page.getByRole('region', { name: 'Income Tags' });
    await expect(sub).toBeVisible();
    expect(await page.locator('.stack__root').evaluate((el) => (el as HTMLElement).inert)).toBe(true);
    await expect(page.locator('.stack__page')).not.toHaveClass(/is-frozen/);
    await sub.getByRole('button', { name: 'Back to Settings' }).click();
    await expect(settingsTitle(page)).toBeVisible();
  });

  test('leaving the tab mid-push or mid-pop comes back to the right page at the right place', async ({ page }) => {
    await page.goto('/lekka/');
    await startFresh(page);
    await openSettings(page);
    await restoreFile(page, syntheticBackup(10));
    // The root's "Restored…" status line is not kept across tabs; let it go
    // first, so the root's height is the same before and after.
    await nav(page).getByRole('button', { name: 'History' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'History' })).toBeVisible();
    await nav(page).getByRole('button', { name: 'Settings' }).click();
    await expect(settingsTitle(page)).toBeVisible();
    const row = page.getByRole('button', { name: 'Device Diagnostics' });
    // Scrolled, but not to the very bottom: phone emulation brings a page left
    // at its bottom back a toolbar's height short on any tab (not this code).
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight - innerHeight - 120));
    const rootY = await page.evaluate(() => window.scrollY);
    expect(rootY).toBeGreaterThan(100);
    // Mid-push to History: back on Settings the page is up, at its top.
    expect(await midPush(page, 'diagnostics', 80, 'history')).toBe(true);
    await expect(page.getByRole('heading', { level: 1, name: 'History' })).toBeVisible();
    await nav(page).getByRole('button', { name: 'Settings' }).click();
    const sub = page.getByRole('region', { name: 'Device Diagnostics' });
    await expect(sub.getByRole('heading', { level: 1, name: 'Device Diagnostics' })).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
    // Mid-pop to History, with the page at its top (far from the root's
    // offset): back on Settings the root is up, where it was left.
    await page.evaluate(() => window.scrollTo(0, 0));
    const popMoving = await page.evaluate(async () => {
      document.querySelector<HTMLElement>('.subpage-bar__back')?.click();
      await new Promise((r) => setTimeout(r, 80));
      const layer = document.querySelector('.stack__page');
      const moving = !!layer?.classList.contains('is-frozen') && layer.getAnimations().length > 0;
      const nav = document.querySelector('nav[aria-label="Main"]');
      [...(nav?.querySelectorAll('button') ?? [])].find((b) => b.textContent?.includes('History'))?.click();
      return moving;
    });
    expect(popMoving).toBe(true);
    await expect(page.getByRole('heading', { level: 1, name: 'History' })).toBeVisible();
    await nav(page).getByRole('button', { name: 'Settings' }).click();
    await expect(settingsTitle(page)).toBeAttached();
    await expect(page.locator('.stack__page')).toHaveCount(0);
    // Exactly where it was.
    await expect.poll(async () => Math.abs((await page.evaluate(() => window.scrollY)) - rootY)).toBeLessThanOrEqual(2);
    await expect(row).toBeInViewport();
  });

  test('coming back to the tab finds a scrolled page where it was', async ({ page }) => {
    await page.goto('/lekka/');
    await startFresh(page);
    await openSettings(page);
    await page.getByRole('button', { name: 'Device Diagnostics' }).click();
    const sub = page.getByRole('region', { name: 'Device Diagnostics' });
    await expect(page.locator('.stack__page')).not.toHaveClass(/is-frozen/);
    await expect(sub.getByText('crypto.randomUUID: true')).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 500));
    await nav(page).getByRole('button', { name: 'Insights' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Insights' })).toBeVisible();
    await nav(page).getByRole('button', { name: 'Settings' }).click();
    await expect(sub).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeCloseTo(500, -1);
  });

  test('a name being typed is kept when the page goes back', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/lekka/');
    await startFresh(page);
    let sub = await openTagsPage(page, 'Expense');
    // Typed, never blurred or confirmed: Back, tapped without moving focus
    // (a tap on iOS does not blur).
    await sub.getByRole('textbox', { name: 'Rename Food' }).fill('Meals');
    await backNoBlur(page);
    await expect(settingsTitle(page)).toBeVisible();
    sub = await openTagsPage(page, 'Expense');
    expect((await names(sub))[0]).toBe('Meals');

    // Typed, then away to another tab without moving focus (a tap on iOS does not blur).
    await sub.getByRole('textbox', { name: 'Rename Groceries' }).fill('Market');
    await nav(page).getByRole('button', { name: 'History' }).evaluate((el: HTMLElement) => el.click());
    await expect(page.getByRole('heading', { level: 1, name: 'History' })).toBeVisible();
    await nav(page).getByRole('button', { name: 'Settings' }).click();
    await expect(sub).toBeVisible();
    expect((await names(sub)).slice(0, 2)).toEqual(['Meals', 'Market']);
    await page.reload();
    sub = await openTagsPage(page, 'Expense');
    const before = await names(sub);
    expect(before.slice(0, 2)).toEqual(['Meals', 'Market']);

    // Another tag's name, typed and left by Back: nothing is written.
    await sub.getByRole('textbox', { name: 'Rename Meals' }).fill('Market');
    await backNoBlur(page);
    await expect(settingsTitle(page)).toBeVisible();
    sub = await openTagsPage(page, 'Expense');
    expect(await names(sub)).toEqual(before);
    // The same, left by a tab switch (the row's own unmount, no blur at all).
    await sub.getByRole('textbox', { name: 'Rename Meals' }).fill('Market');
    await nav(page).getByRole('button', { name: 'History' }).evaluate((el: HTMLElement) => el.click());
    await expect(page.getByRole('heading', { level: 1, name: 'History' })).toBeVisible();
    await nav(page).getByRole('button', { name: 'Settings' }).click();
    await expect(sub).toBeVisible();
    expect(await names(sub)).toEqual(before);

    expect(errors).toEqual([]);
  });

  test('the root takes no taps from the moment Back is tapped until the pop is done', async ({ page }) => {
    await page.goto('/lekka/');
    await startFresh(page);
    await openTagsPage(page, 'Income');
    const during = await page.evaluate(async () => {
      document.querySelector<HTMLElement>('.subpage-bar__back')?.click();
      await new Promise<void>((r) => queueMicrotask(r));
      const root = document.querySelector<HTMLElement>('.stack__root');
      const layer = document.querySelector('.stack__page');
      return { inert: !!root?.inert, moving: (layer?.getAnimations().length ?? 0) > 0 };
    });
    expect(during).toEqual({ inert: true, moving: true });
    await expect(page.locator('.stack__page')).toHaveCount(0);
    expect(await page.locator('.stack__root').evaluate((el) => (el as HTMLElement).inert)).toBe(false);
    await expect(page.getByRole('button', { name: 'Income Tags', exact: true })).toBeFocused();
  });

  test('Escape under a “not saved” alert leaves the page up', async ({ page }) => {
    await page.goto('/lekka/');
    await startFresh(page);
    const sub = await openTagsPage(page, 'Expense');
    // Every write now fails, as it would with no space left (as storage.spec).
    await page.evaluate(() => {
      const orig = IDBDatabase.prototype.transaction;
      IDBDatabase.prototype.transaction = function (
        this: IDBDatabase,
        stores: string | string[],
        mode?: IDBTransactionMode,
        options?: IDBTransactionOptions,
      ) {
        const tx = orig.call(this, stores, mode, options);
        if (mode === 'readwrite') queueMicrotask(() => tx.abort());
        return tx;
      };
    });
    await sub.getByRole('textbox', { name: 'Rename Food' }).fill('Meals');
    await sub.getByRole('textbox', { name: 'Rename Food' }).press('Enter');
    const alert = page.getByRole('alertdialog', { name: 'Your last change was not saved' });
    await expect(alert).toBeVisible();
    await page.evaluate(() =>
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })),
    );
    await new Promise((r) => setTimeout(r, 400));
    await expect(sub).toBeVisible();
    await expect(page.locator('.stack__page')).not.toHaveClass(/is-frozen/);
    await alert.getByRole('button', { name: 'OK' }).click();
    await expect(alert).toBeHidden();
  });

  test('the location test logs whether iOS asked, and never the place', async ({ page, context, browserName }) => {
    test.skip(browserName !== 'chromium', 'location is emulated in Chromium');
    await context.grantPermissions(['geolocation']);
    await context.setGeolocation({ latitude: 12.3456, longitude: 65.4321, accuracy: 30 });
    await page.goto('/lekka/');
    await startFresh(page);
    await openSettings(page);
    await page.getByRole('button', { name: 'Device Diagnostics' }).click();
    const diag = page.getByTestId('diagnostics');
    await expect(diag).toContainText('location log: empty');
    await diag.getByRole('button', { name: 'Check Location' }).click();
    await expect(diag).toContainText('found, within 30 m');
    await diag.getByRole('button', { name: 'No Popup' }).click();
    await expect(diag).toContainText('asked 0 of 1');
    const stored = await page.evaluate(() => JSON.stringify({ ...localStorage }));
    expect(stored).toContain('lekka-diag-location');
    expect(stored).not.toMatch(/12\.34|65\.43/);
    await page.reload();
    await openSettings(page);
    await page.getByRole('button', { name: 'Device Diagnostics' }).click();
    await expect(diag).toContainText('asked 0 of 1');
  });

  test('wide: the page sits in the content column beside the sidebar', async ({ page, isMobile }) => {
    test.skip(isMobile, 'wide layout');
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/lekka/');
    await startFresh(page);
    const sub = await openTagsPage(page, 'Income');
    const layer = await page.locator('.stack__page').boundingBox();
    const sidebar = await page.locator('.sidebar').boundingBox();
    expect(layer?.x).toBe((sidebar?.x ?? 0) + (sidebar?.width ?? 0));
    // The bar is the page's header row, not fixed over the window.
    expect(await sub.locator('.subpage-bar').evaluate((el) => getComputedStyle(el).position)).toBe('relative');
    await expect(nav(page).getByRole('button', { name: 'Settings' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(settingsTitle(page)).toBeVisible();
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

  test('a quick flick pops even when the app is busy', async ({ page }) => {
    await page.goto('/lekka/');
    await startFresh(page);
    const sub = await openTagsPage(page, 'Income');
    // Every move is handled 120 ms late: the finger's own times still say it was fast.
    await page.evaluate(() => {
      document.addEventListener(
        'touchmove',
        () => {
          const until = performance.now() + 120;
          while (performance.now() < until);
        },
        { capture: true, passive: true },
      );
    });
    const cdp = await page.context().newCDPSession(page);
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

  test('a second finger during a swipe does not leave the page stuck', async ({ page }) => {
    await page.goto('/lekka/');
    await startFresh(page);
    const sub = await openTagsPage(page, 'Expense');
    const cdp = await page.context().newCDPSession(page);
    const a = (x: number) => ({ x, y: 420, id: 1 });
    const b = { x: 300, y: 600, id: 2 };
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [a(6)] });
    for (const x of [20, 40, 60, 80]) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [a(x)] });
      await new Promise((r) => setTimeout(r, 16));
    }
    // A second finger lands and lifts while the first is still dragging.
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [a(80), b] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [a(80)] });
    for (const x of [120, 160, 200]) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [a(x)] });
      await new Promise((r) => setTimeout(r, 16));
    }
    // The page follows the first finger, unless the browser cancelled the
    // touch when the second landed (Chromium's emulator does on slower CI
    // machines), in which case it springs back. Either is fine; what must
    // never happen is a page left frozen half-way.
    const following = ((await page.locator('.stack__page').boundingBox())?.x ?? 0) > 150;
    await new Promise((r) => setTimeout(r, 150));
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    if (following) {
      await expect(sub).toBeHidden();
    } else {
      await expect(page.locator('.stack__page')).not.toHaveClass(/is-frozen/);
      await expect(sub).toBeVisible();
      await sub.getByRole('button', { name: 'Back to Settings' }).click();
    }
    await expect(settingsTitle(page)).toBeVisible();
    // Nothing is left half-way: the next push and Back work.
    const again = await openTagsPage(page, 'Income');
    await again.getByRole('button', { name: 'Back to Settings' }).click();
    await expect(settingsTitle(page)).toBeVisible();
  });

  test('a cancelled swipe on a scrolled page leaves it where it was', async ({ page }) => {
    await page.goto('/lekka/');
    await startFresh(page);
    const sub = await openTagsPage(page, 'Expense');
    await page.evaluate(() => window.scrollTo(0, 200));
    const y = await page.evaluate(() => window.scrollY);
    expect(y).toBeGreaterThan(100);
    const cdp = await page.context().newCDPSession(page);
    await touchDrag(cdp, line({ x: 6, y: 300 }, { x: 80, y: 302 }, 8), 150);
    await expect(page.locator('.stack__page')).not.toHaveClass(/is-frozen/);
    await expect(sub).toBeVisible();
    expect(await page.evaluate(() => window.scrollY)).toBeCloseTo(y, 0);
  });

  test('under reduced motion the swipe still follows the finger and settles at once', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/lekka/');
    await startFresh(page);
    const sub = await openTagsPage(page, 'Expense');
    const cdp = await page.context().newCDPSession(page);
    await touchDrag(cdp, line({ x: 6, y: 420 }, { x: 70, y: 420 }, 8), 150);
    await expect(sub).toBeVisible();
    await expect(page.locator('.stack__page')).not.toHaveClass(/is-frozen/);
    await touchDrag(cdp, line({ x: 6, y: 420 }, { x: 220, y: 420 }, 10), 150);
    await expect(sub).toBeHidden();
    await expect(settingsTitle(page)).toBeVisible();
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
  test('tapping the Settings tab or Escape during a swipe pops from where the finger left it', async ({ page }) => {
    await page.goto('/lekka/');
    await startFresh(page);
    let sub = await openTagsPage(page, 'Expense');
    const cdp = await page.context().newCDPSession(page);
    // Short: let go, it would spring back. The Settings tab pops instead.
    await holdSwipe(cdp, 80);
    expect((await page.locator('.stack__page').boundingBox())?.x).toBeCloseTo(74, -1);
    await tapTab(page, 'Settings');
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(sub).toBeHidden();
    await expect(settingsTitle(page)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Expense Tags', exact: true })).toBeFocused();
    // Escape, the same.
    sub = await openTagsPage(page, 'Expense');
    await holdSwipe(cdp, 80);
    await page.evaluate(() =>
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })),
    );
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(sub).toBeHidden();
    await expect(settingsTitle(page)).toBeVisible();
    // Nothing left half-way.
    const again = await openTagsPage(page, 'Income');
    await again.getByRole('button', { name: 'Back to Settings' }).click();
    await expect(settingsTitle(page)).toBeVisible();
  });

  test('leaving the tab mid-swipe comes back to the page where it was', async ({ page }) => {
    await page.goto('/lekka/');
    await startFresh(page);
    const sub = await openTagsPage(page, 'Expense');
    // Not at the very bottom: Chromium's phone emulation brings a page left
    // at its bottom edge back short on any tab switch (its innerHeight is
    // 27px taller than the layout viewport); that is not the swipe's.
    await page.evaluate(() => window.scrollTo(0, 120));
    const y = await page.evaluate(() => window.scrollY);
    expect(y).toBe(120);
    const cdp = await page.context().newCDPSession(page);
    await holdSwipe(cdp, 90, 300);
    await expect(page.locator('.stack__page')).toHaveClass(/is-frozen/);
    await tapTab(page, 'History');
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(page.getByRole('heading', { level: 1, name: 'History' })).toBeVisible();
    await nav(page).getByRole('button', { name: 'Settings' }).click();
    await expect(sub).toBeVisible();
    await expect(page.locator('.stack__page')).not.toHaveClass(/is-frozen/);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeCloseTo(y, -1);

    // Let go past a third and leave while the page is still springing off:
    // back on Settings the root is up, where it was left (not the page's offset).
    await sub.getByRole('button', { name: 'Back to Settings' }).click();
    await expect(page.locator('.stack__page')).toHaveCount(0);
    await page.evaluate(() => window.scrollTo(0, 400));
    const rootY = await page.evaluate(() => window.scrollY);
    expect(rootY).toBe(400);
    // Pushed from the row where it is (openTagsPage would tap the Settings tab, which scrolls to the top).
    await page.evaluate(() => document.querySelector<HTMLElement>('[data-push="tags-expense"]')?.click());
    await expect(page.locator('.stack__page')).not.toHaveClass(/is-frozen/);
    await expect(sub.getByRole('heading', { level: 1, name: 'Expense Tags' })).toBeFocused();
    await page.evaluate(() => window.scrollTo(0, 120));
    await holdSwipe(cdp, 240, 300);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    const springing = await page.evaluate(() => {
      const moving = !!document.querySelector('.stack__page')?.classList.contains('is-frozen');
      const bar = document.querySelector('nav[aria-label="Main"]');
      [...(bar?.querySelectorAll('button') ?? [])].find((b) => b.textContent?.includes('History'))?.click();
      return moving;
    });
    expect(springing).toBe(true);
    await expect(page.getByRole('heading', { level: 1, name: 'History' })).toBeVisible();
    await nav(page).getByRole('button', { name: 'Settings' }).click();
    await expect(settingsTitle(page)).toBeAttached();
    await expect(page.locator('.stack__page')).toHaveCount(0);
    await expect.poll(async () => Math.abs((await page.evaluate(() => window.scrollY)) - rootY)).toBeLessThanOrEqual(40);
  });

  test('a cancelled touch (the system took it) springs back, even past a third', async ({ page }) => {
    await page.goto('/lekka/');
    await startFresh(page);
    const sub = await openTagsPage(page, 'Expense');
    const cdp = await page.context().newCDPSession(page);
    await holdSwipe(cdp, 260);
    expect((await page.locator('.stack__page').boundingBox())?.x).toBeGreaterThan(200);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
    await expect(page.locator('.stack__page')).not.toHaveClass(/is-frozen/);
    await expect(sub).toBeVisible();
    expect(await restingX(page.locator('.stack__page'))).toBe(0);
    await expect(settingsTitle(page)).toBeHidden();
  });

  test('a swipe whose end never arrives is settled by the next touch', async ({ page }) => {
    await page.goto('/lekka/');
    await startFresh(page);
    const sub = await openTagsPage(page, 'Expense');
    // A swipe whose touchend never reaches the document, as when the touched
    // node is removed mid-swipe on a phone. Chromium still delivers that end
    // to the document, so the swipe is made of synthetic touches with no end.
    await page.evaluate(async () => {
      const el = document.elementFromPoint(6, 420);
      if (!el?.closest('.stack__page')) throw new Error('not on the page');
      const send = (type: string, x: number): void => {
        const t = new Touch({ identifier: 41, target: el, clientX: x, clientY: 420 });
        el.dispatchEvent(new TouchEvent(type, { touches: [t], changedTouches: [t], bubbles: true, cancelable: true }));
      };
      send('touchstart', 6);
      for (let x = 30; x <= 230; x += 25) {
        send('touchmove', x);
        await new Promise((r) => setTimeout(r, 16));
      }
    });
    await new Promise((r) => setTimeout(r, 300));
    // Held where the finger left it, waiting for an end.
    expect((await page.locator('.stack__page').boundingBox())?.x).toBeGreaterThan(200);
    await expect(page.locator('.stack__page')).toHaveClass(/is-frozen/);
    // The next touch, anywhere, settles it (past a third: it pops).
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 300, y: 300 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(sub).toBeHidden();
    await expect(settingsTitle(page)).toBeVisible();
    const again = await openTagsPage(page, 'Income');
    await again.getByRole('button', { name: 'Back to Settings' }).click();
    await expect(settingsTitle(page)).toBeVisible();
  });

  test('under reduced motion a pop during a swipe fades the page from where the finger left it', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/lekka/');
    await startFresh(page);
    const sub = await openTagsPage(page, 'Expense');
    const cdp = await page.context().newCDPSession(page);
    await holdSwipe(cdp, 100);
    const during = await page.evaluate(async () => {
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      await new Promise<void>((r) => queueMicrotask(r));
      const layer = document.querySelector<HTMLElement>('.stack__page');
      const root = document.querySelector<HTMLElement>('.stack__root');
      return {
        x: layer?.getBoundingClientRect().left ?? NaN,
        rootX: root?.getBoundingClientRect().left ?? NaN,
        fades: (layer?.getAnimations() ?? []).some((a) => 'opacity' in ((a.effect as KeyframeEffect).getKeyframes()[0] ?? {})),
      };
    });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    expect(during.x).toBeGreaterThan(60);
    expect(during.rootX).toBe(0);
    expect(during.fades).toBe(true);
    await expect(sub).toBeHidden();
    await expect(settingsTitle(page)).toBeVisible();
  });
});
