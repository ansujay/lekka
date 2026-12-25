import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  collectErrors,
  nav,
  openData,
  openSettings,
  openTagsSheet,
  restoreFile,
  startFresh,
  syntheticBackup,
  watchCsp,
} from './helpers.ts';

// The Tags sheet opens from Edit Tags on Transactions; Settings pushes the
// same editor as a page (settings-nav.spec.ts).
const openTags = openTagsSheet;

/** Opens the Archived section if it is collapsed. */
async function expandArchived(sheet: Locator, count: number): Promise<void> {
  const toggle = sheet.getByRole('button', { name: new RegExp(`^Archived \\(${count}\\)`) });
  await expect(toggle).toBeVisible();
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
}

/** Waits for a moving value (the sheet's top edge) to stop, and returns it. */
async function resting(read: () => Promise<number>): Promise<number> {
  let last = await read();
  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 100));
    const now = await read();
    if (Math.abs(now - last) < 0.5) return now;
    last = now;
  }
  return last;
}

/**
 * The top edge of the half detent for this viewport, from the live geometry:
 * half shows max(360, 50% of the viewport), capped at the panel's full height
 * (src/ui/sheetMath.ts). Hard-coded pixels only fit one device: on the
 * iPhone 15 profile (393x659) half sits at y=299, on 393x852 at y=426.
 */
async function halfTop(dialog: Locator): Promise<number> {
  return dialog.evaluate((el) => {
    const vh = window.innerHeight;
    const full = (el as HTMLElement).offsetHeight;
    return vh - Math.min(full, Math.max(360, vh * 0.5));
  });
}

async function names(page: Page): Promise<string[]> {
  return page
    .getByRole('dialog')
    .locator('.tag-row__name')
    .evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value));
}

test.describe('tags sheet', () => {
  test('add, rename, emoji, reorder, archive, restore, delete rules, and it all survives a reload', async ({ page }) => {
    const errors = collectErrors(page);
    const csp = await watchCsp(page);
    await page.goto('/lekka/');
    await startFresh(page);
    await openSettings(page);
    // Make every seed expense tag and the Salary income tag "used".
    await restoreFile(page, syntheticBackup(40));

    const sheet = await openTags(page, 'Expense');
    expect((await names(page)).slice(0, 3)).toEqual(['Food', 'Groceries', 'Home']);

    // Add: Enter adds, trims, prefills the emoji.
    const add = sheet.getByRole('textbox', { name: 'New Tag Name' });
    await add.fill('  Pets  ');
    await add.press('Enter');
    await expect(sheet.getByRole('textbox', { name: 'Rename Pets' })).toBeVisible();
    await expect(sheet.getByRole('textbox', { name: 'Emoji for Pets' })).toHaveValue('🐾');
    await expect(add).toHaveValue('');
    // Duplicates are refused, case-insensitively.
    await add.fill('pETs');
    await add.press('Enter');
    await expect(sheet.getByRole('alert')).toContainText('already exists');
    await add.fill('');

    // Rename inline.
    const name = sheet.getByRole('textbox', { name: 'Rename Pets' });
    await name.fill('Pet care');
    await name.press('Enter');
    await expect(sheet.getByRole('textbox', { name: 'Rename Pet care' })).toBeVisible();
    // Renaming onto an existing name is refused and reverts.
    const again = sheet.getByRole('textbox', { name: 'Rename Pet care' });
    await again.fill('food');
    await again.press('Enter');
    await expect(sheet.getByRole('alert')).toContainText('already exists');
    await expect(sheet.getByRole('textbox', { name: 'Rename Pet care' })).toHaveValue('Pet care');

    // Emoji: one grapheme only; text is ignored; empty clears.
    const emoji = sheet.getByRole('textbox', { name: 'Emoji for Pet care' });
    await emoji.fill('🐶');
    await expect(emoji).toHaveValue('🐶');
    await emoji.fill('x');
    await expect(emoji).toHaveValue('🐶');
    await emoji.fill('🐶🐱');
    await expect(emoji).toHaveValue('🐱');
    await emoji.fill('');
    await expect(emoji).toHaveValue('');
    await emoji.fill('🐕');

    // Reorder with the keyboard: Pet care is last (18th); move it up twice.
    const handle = sheet.getByRole('slider', { name: 'Reorder Pet care' });
    await handle.focus();
    await expect(handle).toHaveAttribute('aria-valuetext', 'Position 18 of 18');
    await handle.press('ArrowUp');
    await handle.press('ArrowUp');
    await expect(handle).toHaveAttribute('aria-valuetext', 'Position 16 of 18');
    await expect(sheet.getByRole('status')).toContainText('Pet care moved to position 16 of 18');
    await expect(handle).toBeFocused();
    // Alt+Arrow from the name field works too.
    await sheet.getByRole('textbox', { name: 'Rename Pet care' }).press('Alt+ArrowUp');
    await expect(handle).toHaveAttribute('aria-valuetext', 'Position 15 of 18');

    // Archive: leaves the list, appears under Archived, restores.
    await sheet.getByRole('button', { name: 'Archive Pet care' }).click();
    await expect(sheet.getByRole('textbox', { name: 'Rename Pet care' })).toHaveCount(0);
    await expandArchived(sheet, 1);
    await expect(sheet.locator('.tag-row__name-static', { hasText: 'Pet care' })).toBeVisible();
    await sheet.getByRole('button', { name: 'Restore Pet care' }).click();
    await expect(sheet.getByRole('textbox', { name: 'Rename Pet care' })).toBeVisible();

    // Delete is offered only for tags nothing uses: Food is used, Pet care is not.
    await sheet.getByRole('button', { name: 'Archive Food' }).click();
    await sheet.getByRole('button', { name: 'Archive Pet care' }).click();
    await expandArchived(sheet, 2);
    await expect(sheet.getByRole('button', { name: 'Restore Food' })).toBeVisible();
    await expect(sheet.getByRole('button', { name: 'Delete Food' })).toHaveCount(0);
    await expect(sheet.getByRole('button', { name: 'Delete Pet care' })).toBeVisible();
    // Deleting asks first.
    await sheet.getByRole('button', { name: 'Delete Pet care' }).click();
    await sheet.getByRole('button', { name: 'Cancel' }).click();
    await expect(sheet.getByRole('button', { name: 'Delete Pet care' })).toBeVisible();
    await sheet.getByRole('button', { name: 'Delete Pet care' }).click();
    await sheet.getByRole('button', { name: 'Confirm Delete Pet care' }).click();
    await expect(sheet.locator('.tag-row__name-static', { hasText: 'Pet care' })).toHaveCount(0);

    // A second tag to prove order, rename and emoji persist: rename Groceries, move Home up.
    const g = sheet.getByRole('textbox', { name: 'Rename Groceries' });
    await g.fill('Supermarket');
    await g.press('Enter');
    await sheet.getByRole('slider', { name: 'Reorder Home' }).press('ArrowUp');
    await sheet.getByRole('slider', { name: 'Reorder Home' }).press('ArrowUp');
    const before = await names(page);
    expect(before.slice(0, 2)).toEqual(['Home', 'Supermarket']);

    // Income Tags are separate: Salary is used, Bonus is not.
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    const income = await openTags(page, 'Income');
    expect(await names(page)).toEqual(['Salary', 'Bonus', 'Gift']);
    await income.getByRole('button', { name: 'Archive Salary' }).click();
    await income.getByRole('button', { name: 'Archive Bonus' }).click();
    await expandArchived(income, 2);
    await expect(income.getByRole('button', { name: 'Delete Salary' })).toHaveCount(0);
    await expect(income.getByRole('button', { name: 'Delete Bonus' })).toBeVisible();
    await income.getByRole('button', { name: 'Restore Salary' }).click();
    await expect(income.getByRole('textbox', { name: 'Rename Salary' })).toBeVisible();
    await page.keyboard.press('Escape');
    // The last durable write (Salary restored) must have committed before reloading.
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            new Promise<boolean>((resolve, reject) => {
              const req = indexedDB.open('lekka-db');
              req.onerror = () => reject(req.error);
              req.onsuccess = () => {
                const db = req.result;
                const all = db.transaction('tags', 'readonly').objectStore('tags').getAll();
                all.onsuccess = () => {
                  db.close();
                  const tags = all.result as { name: string; kind: string; archivedAt?: number }[];
                  resolve(tags.some((t) => t.kind === 'income' && t.name === 'Salary' && t.archivedAt === undefined));
                };
                all.onerror = () => reject(all.error);
              };
            }),
        ),
      )
      .toBe(true);

    // Durable: everything survives a reload.
    await page.reload();
    await openSettings(page);
    const reopened = await openTags(page, 'Expense');
    expect(await names(page)).toEqual(before);
    await expect(reopened.getByRole('textbox', { name: 'Rename Food' })).toHaveCount(0);
    await expandArchived(reopened, 1);
    await expect(reopened.getByRole('button', { name: 'Restore Food' })).toBeVisible();
    await page.keyboard.press('Escape');
    const inc = await openTags(page, 'Income');
    expect(await names(page)).toEqual(['Salary', 'Gift']);
    await expect(inc.getByRole('button', { name: /^Archived \(1\)/ })).toBeVisible();

    expect(await csp()).toEqual([]);
    expect(errors).toEqual([]);
  });

  test('dragging the handle reorders', async ({ page }) => {
    await page.goto('/lekka/');
    await startFresh(page);
    await openSettings(page);
    const sheet = await openTags(page, 'Income');
    const handle = sheet.getByRole('slider', { name: 'Reorder Salary' });
    // On a phone the sheet slides up (docs/motion.md S1): take the handle's place once it has arrived.
    await resting(async () => (await sheet.boundingBox())?.y ?? -1);
    const box = await handle.boundingBox();
    if (!box) throw new Error('no handle');
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + 30, { steps: 4 });
    await page.mouse.move(x, y + 110, { steps: 8 });
    await page.mouse.up();
    expect(await names(page)).toEqual(['Bonus', 'Gift', 'Salary']);
    await expect(sheet.getByRole('status')).toContainText('Salary moved to position 3 of 3');
    await page.reload();
    await openSettings(page);
    await openTags(page, 'Income');
    expect(await names(page)).toEqual(['Bonus', 'Gift', 'Salary']);
  });

  test('Escape in a name edit cancels the edit first, then closes the sheet', async ({ page }) => {
    await page.goto('/lekka/');
    await startFresh(page);
    await openSettings(page);
    const sheet = await openTags(page, 'Expense');
    const food = sheet.getByRole('textbox', { name: 'Rename Food' });
    await food.fill('Fooo');
    await food.press('Escape');
    await expect(sheet).toBeVisible();
    await expect(food).toHaveValue('Food');
    await food.press('Escape');
    await expect(sheet).toBeHidden();
  });
});

test.describe('sheet', () => {
  test('is a modal dialog: Escape closes, focus returns, scroll is locked, backdrop closes', async ({ page }) => {
    await page.goto('/lekka/');
    await startFresh(page);
    await openSettings(page);
    await nav(page).getByRole('button', { name: 'Transactions' }).click();
    const trigger = page.getByRole('button', { name: 'Edit Tags' });
    await trigger.focus();
    await trigger.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Expense Tags' });
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute('aria-modal', 'true');
    await expect(dialog).toBeFocused();
    expect(await page.evaluate(() => document.body.style.position)).toBe('fixed');
    expect(await page.evaluate(() => document.getElementById('root')?.hasAttribute('inert'))).toBe(true);

    // Focus is trapped: tabbing many times never leaves the dialog.
    for (let i = 0; i < 12; i++) await page.keyboard.press('Tab');
    expect(await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]'))).toBe(true);
    await page.keyboard.press('Shift+Tab');
    expect(await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]'))).toBe(true);

    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
    expect(await page.evaluate(() => document.body.style.position)).toBe('');
    expect(await page.evaluate(() => document.getElementById('root')?.hasAttribute('inert'))).toBe(false);

    await trigger.click();
    await expect(dialog).toBeVisible();
    await page.mouse.click(4, 4);
    await expect(dialog).toBeHidden();
  });

  test('fades under reduced motion', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/lekka/');
    await startFresh(page);
    await openSettings(page);
    const dialog = await openTags(page, 'Income');
    await expect(dialog).toHaveCSS('opacity', '1');
    await expect(dialog).toHaveCSS('transition-property', 'opacity');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  });

  test('phone: opens full, drags to half, drag down dismisses, backdrop-free grabber works', async ({
    page,
    isMobile,
  }) => {
    test.skip(!isMobile, 'phone layout only');
    await page.goto('/lekka/');
    await startFresh(page);
    await openSettings(page);
    const dialog = await openTags(page, 'Expense');
    const top = async (): Promise<number> => (await dialog.boundingBox())?.y ?? -1;
    await expect.poll(top).toBeLessThan(80); // full: just under the safe area
    await expect(dialog.locator('.sheet__grabber')).toBeVisible();

    const drag = async (fromY: number, dy: number): Promise<void> => {
      const x = 196;
      await page.mouse.move(x, fromY);
      await page.mouse.down();
      for (let i = 1; i <= 10; i++) {
        await page.mouse.move(x, fromY + (dy * i) / 10);
        await page.waitForTimeout(40);
      }
      await page.waitForTimeout(150); // come to rest: no flick
      await page.mouse.up();
    };
    const grab = (await top()) + 12;

    const halfY = await halfTop(dialog);
    expect(halfY).toBeGreaterThan(250); // a real move away from full, on any phone

    await drag(grab, 260); // slow, beyond halfway to half
    await expect.poll(top).toBeGreaterThan(halfY - 2); // half detent
    await expect.poll(top).toBeLessThan(halfY + 2);
    const half = await resting(top);
    await drag(half + 12, 40); // small slow pull stays at half
    await expect.poll(top).toBeCloseTo(half, -1);

    await drag(half + 12, 330); // well past 40% below half
    await expect(dialog).toBeHidden();
  });

  test('phone: a fast flick down from full goes to half; another dismisses', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'phone layout only');
    await page.goto('/lekka/');
    await startFresh(page);
    await openSettings(page);
    const dialog = await openTags(page, 'Income');
    const top = async (): Promise<number> => (await dialog.boundingBox())?.y ?? -1;
    await expect.poll(top).toBeLessThan(80);
    await resting(top);
    const flick = async (fromY: number): Promise<void> => {
      await page.mouse.move(196, fromY);
      await page.mouse.down();
      await page.mouse.move(196, fromY + 200); // one jump: a flick however loaded the machine is
      await page.mouse.up();
    };
    const halfY = await halfTop(dialog);
    expect(halfY).toBeGreaterThan(250);
    await flick((await top()) + 12);
    await expect.poll(top).toBeGreaterThan(halfY - 2); // half, not dismissed
    await expect.poll(top).toBeLessThan(halfY + 2);
    await expect(dialog).toBeVisible();
    await flick((await resting(top)) + 12);
    await expect(dialog).toBeHidden();
  });

  test('phone: Restore Backup fits its content, so its primary button shows without scrolling', async ({
    page,
    isMobile,
  }) => {
    test.skip(!isMobile, 'phone layout only');
    await page.goto('/lekka/');
    await startFresh(page);
    await openSettings(page);
    await openData(page);
    await page.getByTestId('restore-file').setInputFiles({
      name: 'lekka-backup-2026-12-01.json',
      mimeType: 'application/json',
      buffer: Buffer.from(syntheticBackup(3), 'utf8'),
    });
    const dialog = page.getByRole('dialog', { name: 'Restore Backup' });
    await expect(dialog).toBeVisible();
    await resting(async () => (await dialog.boundingBox())?.y ?? -1);
    const button = dialog.getByRole('button', { name: 'Merge Backup' });
    await expect(button).toBeInViewport({ ratio: 1 });
    expect(await dialog.locator('.sheet__body').evaluate((el) => el.scrollTop)).toBe(0);
    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect(dialog).toBeHidden();
  });

  test('wide: a centred dialog without a grabber', async ({ page, isMobile }) => {
    test.skip(isMobile, 'wide layout only');
    await page.goto('/lekka/');
    await startFresh(page);
    await openSettings(page);
    const dialog = await openTags(page, 'Expense');
    await expect(dialog.locator('.sheet__grabber')).toBeHidden();
    await expect(dialog).toHaveCSS('opacity', '1');
    const box = await dialog.boundingBox();
    const vp = page.viewportSize();
    expect(box && vp).toBeTruthy();
    if (!box || !vp) return;
    expect(box.width).toBeLessThanOrEqual(560);
    expect(Math.abs(box.x + box.width / 2 - vp.width / 2)).toBeLessThan(2);
    expect(Math.abs(box.y + box.height / 2 - vp.height / 2)).toBeLessThan(2);
    expect(box.height).toBeLessThanOrEqual(vp.height * 0.8 + 1);
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
    await expect(dialog).toBeHidden();
  });
});
