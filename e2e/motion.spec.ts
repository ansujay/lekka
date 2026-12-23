// Motion (docs/motion.md, Phase 8a): animations only show a change; they
// never delay or swallow input, never leave wrong text behind, and the
// History list adds up while rows collapse and come back.
import { expect, test, type Page } from '@playwright/test';
import { nav, startFresh } from './helpers.ts';

async function typeKeys(page: Page, digits: string): Promise<void> {
  for (const d of digits) await page.getByTestId(`key-${d}`).dispatchEvent('pointerdown', { pointerType: 'touch', isPrimary: true });
}

function chip(page: Page, name: string) {
  return page.getByTestId('chips').getByRole('button', { name: `${name}, expense tag` });
}

const amount = (page: Page) => page.getByTestId('amount');

async function save(page: Page, digits: string, tag: string): Promise<void> {
  await typeKeys(page, digits);
  await chip(page, tag).click();
  await expect(amount(page)).toHaveText('₹0');
}

/** Every rolling figure on the page: [text read by VoiceOver and textContent, glyphs drawn]. */
function rolls(page: Page): Promise<[string, string][]> {
  return page.evaluate(() =>
    [...document.querySelectorAll('.roll')].map((r) => [
      r.querySelector('.sr-only')?.textContent ?? '',
      [...r.querySelectorAll<HTMLElement>('.roll__g .rl')].map((s) => s.dataset['c'] ?? '').join(''),
    ]),
  );
}

const rupees = (s: string): number => Number(s.replace(/[^\d]/g, '')) * (/[−-]/.test(s) ? -1 : 1);

test.describe('motion', () => {
  test('a key pressed 50 ms after switching to Transactions registers', async ({ page }) => {
    await page.goto('/lekka/');
    await startFresh(page);
    const box = await page.getByTestId('key-7').boundingBox();
    if (!box) throw new Error('no key');
    await nav(page).getByRole('button', { name: 'Insights' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Insights' })).toBeVisible();

    // In one task: switch, wait 50 ms, then hit-test the key's centre and press what is there.
    const hit = await page.evaluate(async () => {
      const tab = [...document.querySelectorAll<HTMLButtonElement>('nav[aria-label="Main"] button')].find((b) =>
        b.textContent?.includes('Transactions'),
      );
      tab?.click();
      await new Promise((r) => setTimeout(r, 50));
      const key = document.querySelector<HTMLElement>('[data-testid="key-7"]');
      if (!key) return 'no key';
      const r = key.getBoundingClientRect();
      const el = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      if (!el || !(el === key || key.contains(el))) return `covered by ${el?.className ?? 'nothing'}`;
      el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', isPrimary: true }));
      return 'key';
    });
    expect(hit).toBe('key');
    await expect(amount(page)).toHaveText('₹7');

    // And a real pointer, 50 ms after a real tab tap, at the place the key was before.
    await nav(page).getByRole('button', { name: 'History' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'History' })).toBeVisible();
    await nav(page).getByRole('button', { name: 'Transactions' }).click();
    await page.waitForTimeout(50);
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(amount(page)).toHaveText('₹77');
  });

  test('reduced motion: nothing on Transactions animates a transform after a save', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/lekka/');
    await startFresh(page);
    await expect(page.getByTestId('budget-header')).toContainText('budget this month');
    await typeKeys(page, '480');
    await chip(page, 'Food').click();
    // Sample every frame for 700 ms after the save: any running animation or
    // transition on the screen may change opacity or colour, never transform.
    const moving = await page.evaluate(
      () =>
        new Promise<string[]>((resolve) => {
          const seen = new Set<string>();
          const t0 = performance.now();
          const tick = (): void => {
            for (const a of document.getAnimations()) {
              const effect = a.effect as KeyframeEffect | null;
              const target = effect?.target;
              if (!effect || !target || !target.closest('.tx')) continue;
              const frames = effect.getKeyframes();
              const css = a as Animation & { transitionProperty?: string };
              const props = new Set([...frames.flatMap((f) => Object.keys(f)), css.transitionProperty ?? '']);
              if (props.has('transform') || props.has('translate') || props.has('scale')) {
                seen.add(`${target.className}${effect.pseudoElement ?? ''}`);
              }
            }
            if (performance.now() - t0 < 700) requestAnimationFrame(tick);
            else resolve([...seen]);
          };
          requestAnimationFrame(tick);
        }),
    );
    expect(moving).toEqual([]);
    await expect(amount(page)).toHaveText('₹0');
    await expect(page.getByTestId('budget-header')).toHaveText('₹480 over budget this month');
  });

  test('digit rolls leave the right text: Transactions header, Insights headlines, History totals', async ({ page }) => {
    await page.goto('/lekka/');
    await startFresh(page);
    const header = page.getByTestId('budget-header');
    await expect(header).toContainText('budget this month');
    await save(page, '1250', 'Food');
    // While it rolls (straight after the save) and after: the text is the final value.
    await expect(header).toHaveText('₹1,250 over budget this month');
    await page.waitForTimeout(700);
    await save(page, '30', 'Transport');
    await expect(header).toHaveText('₹1,280 over budget this month');
    for (const [text, glyphs] of await rolls(page)) expect(glyphs).toBe(text);
    await page.waitForTimeout(700);
    for (const [text, glyphs] of await rolls(page)) expect(glyphs).toBe(text);

    await nav(page).getByRole('button', { name: 'Insights' }).click();
    await expect(page.getByTestId('summary-spending-figure')).toHaveText('₹1,280');
    await page.getByRole('radiogroup', { name: 'Period' }).getByRole('radio', { name: 'Year' }).click();
    await expect(page.getByTestId('summary-spending-figure')).toHaveText('₹1,280');
    await page.getByRole('radiogroup', { name: 'Period' }).getByRole('radio', { name: 'Day' }).click();
    await expect(page.getByTestId('summary-budget-figure')).toContainText('over');
    for (const [text, glyphs] of await rolls(page)) expect(glyphs).toBe(text);
    await page.waitForTimeout(700);
    const all = await rolls(page);
    expect(all.length).toBeGreaterThan(4);
    for (const [text, glyphs] of all) expect(glyphs).toBe(text);
    // Back to the month the header shows: the two agree.
    await page.getByRole('radiogroup', { name: 'Period' }).getByRole('radio', { name: 'Month' }).click();
    await expect(page.getByTestId('summary-budget-figure')).toHaveText('₹1,280 over');

    await nav(page).getByRole('button', { name: 'History' }).click();
    const totals = page.getByTestId('history-list').locator('.hcard-head__totals').first();
    await expect(totals).toHaveText('−₹1,280');
    for (const [text, glyphs] of await rolls(page)) expect(glyphs).toBe(text);
  });

  test('History: during and after a delete and its Undo, the rows add up to the card total', async ({ page }) => {
    await page.goto('/lekka/');
    await startFresh(page);
    await save(page, '1250', 'Food');
    await save(page, '30', 'Transport');
    await save(page, '77', 'Home');
    await nav(page).getByRole('button', { name: 'History' }).click();
    const list = page.getByTestId('history-list');
    await expect(list.locator('.hcard-head__totals').first()).toHaveText('−₹1,357');

    // Per frame, for 1.5 s: the card's total against the rows that are still
    // in it (a collapsing ghost is not), and whether a ghost was seen.
    const watch = (): Promise<{ bad: string[]; frames: number; ghosts: number }> =>
      page.evaluate(
        () =>
          new Promise((resolve) => {
            const bad: string[] = [];
            let frames = 0;
            let ghosts = 0;
            const t0 = performance.now();
            const num = (s: string): number => Number(s.replace(/[^\d]/g, ''));
            const tick = (): void => {
              frames++;
              const total = document.querySelector('.hcard-head__totals .amount--expense .sr-only')?.textContent ?? '';
              const rows = [...document.querySelectorAll('.hi--row:not(.hi--ghost) .hrow__amount')].map((e) =>
                num(e.textContent ?? ''),
              );
              if (document.querySelector('.hi--ghost')) ghosts++;
              const sum = rows.reduce((a, b) => a + b, 0);
              if (sum !== num(total)) bad.push(`${Math.round(performance.now() - t0)}ms: rows ${sum} ≠ ${total}`);
              if (performance.now() - t0 < 1500) requestAnimationFrame(tick);
              else resolve({ bad, frames, ghosts });
            };
            requestAnimationFrame(tick);
          }),
      );

    await list.getByRole('button', { name: /^Transport, ₹30/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Edit Transaction' });
    await expect(dialog).toBeVisible();
    await page.waitForTimeout(500); // presented
    const during = watch();
    await dialog.getByRole('button', { name: 'Delete Transaction' }).click();
    const del = await during;
    expect(del.bad).toEqual([]);
    expect(del.ghosts).toBeGreaterThan(0); // the row collapsed in place rather than vanishing
    await expect(list.locator('.hcard-head__totals').first()).toHaveText('−₹1,327');
    await expect(list.locator('.hi--ghost')).toHaveCount(0);
    expect(rupees(await list.locator('.hcard-head__totals').first().innerText())).toBe(-1327);

    const restoring = watch();
    await page.getByTestId('undo-banner').getByRole('button', { name: 'Undo' }).click();
    const undo = await restoring;
    expect(undo.bad).toEqual([]);
    await expect(list.locator('.hcard-head__totals').first()).toHaveText('−₹1,357');
    await expect(list.getByRole('button', { name: /^Transport, ₹30/ })).toBeVisible();
    for (const [text, glyphs] of await rolls(page)) expect(glyphs).toBe(text);
  });

  test('a released sheet drag springs back to its detent; dragged away, a key works right after', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'phone sheet only');
    await page.goto('/lekka/');
    await startFresh(page);
    await page.getByTestId('options-button').click();
    const sheet = page.getByTestId('options-sheet');
    await expect(sheet).toBeVisible();
    await page.waitForTimeout(500);
    const handle = page.locator('.sheet__handle');
    const hb = await handle.boundingBox();
    if (!hb) throw new Error('no handle');
    const x = hb.x + hb.width / 2;
    const y = hb.y + 10;
    // A slow drag down a little: it springs back to where it was.
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + 40, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(700);
    expect(Math.abs(((await handle.boundingBox())?.y ?? 0) - hb.y)).toBeLessThan(1.5);
    // Dragged most of the way down it springs out (the flick velocity is
    // covered by the spring unit tests: timing it here is flaky under load).
    const sb = await sheet.boundingBox();
    if (!sb) throw new Error('no sheet');
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + sb.height * 0.7, { steps: 6 });
    await page.mouse.up();
    await expect(page.locator('.sheet-root')).toHaveCount(0);
    await typeKeys(page, '4');
    await expect(amount(page)).toHaveText('₹4');
  });
});
