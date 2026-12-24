// The entry screen (BRIEF §7.1): the most important flows in the app.
import { expect, test, type Page } from '@playwright/test';
import { figuresForPeriod } from '../src/core/figures.ts';
import { buildIndex } from '../src/core/index-data.ts';
import { formatMoney, roundRupees } from '../src/core/money.ts';
import { periodContaining } from '../src/core/periods.ts';
import type { Entry, LocalDate, Series, Tag } from '../src/core/types.ts';
import { collectErrors, nav, restoreFile, startFresh, syntheticBackup } from './helpers.ts';

interface Db {
  tags: Tag[];
  entries: Entry[];
  series: Series[];
}

/** Every record in lekka-db, read directly (independent of any screen). */
function readDb(page: Page): Promise<Db> {
  return page.evaluate(
    () =>
      new Promise<Db>((resolve, reject) => {
        const req = indexedDB.open('lekka-db');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['tags', 'entries', 'series'], 'readonly');
          const out = { tags: [], entries: [], series: [] } as unknown as Db;
          for (const s of ['tags', 'entries', 'series'] as const) {
            const r = tx.objectStore(s).getAll();
            r.onsuccess = () => {
              (out as unknown as Record<string, unknown>)[s] = r.result;
            };
          }
          tx.oncomplete = () => {
            db.close();
            resolve(out);
          };
        };
      }),
  );
}

function browserToday(page: Page): Promise<LocalDate> {
  return page.evaluate(() => {
    const d = new Date();
    const p = (n: number): string => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }) as Promise<LocalDate>;
}

/** The sentence the header must show: core's M-period under/over (decisions #5). */
async function expectedHeader(page: Page): Promise<string> {
  const db = await readDb(page);
  const today = await browserToday(page);
  const v = figuresForPeriod(buildIndex(db), periodContaining('M', today)).underOver;
  return `${formatMoney(Math.abs(v), '₹')} ${roundRupees(v) < 0 ? 'over' : 'under'} budget this month`;
}

async function expectHeaderMatchesCore(page: Page): Promise<void> {
  const want = await expectedHeader(page);
  await expect(page.getByTestId('budget-header')).toHaveText(want);
}

async function typeKeys(page: Page, digits: string): Promise<void> {
  for (const c of digits) await page.getByTestId(`key-${c}`).click();
}

function chip(page: Page, name: string) {
  return page.getByTestId('chips').getByRole('button', { name: new RegExp(`^${name}, `) });
}

const amount = (page: Page) => page.getByTestId('amount');

test.describe('Transactions entry', () => {
  test('adds an expense with digits and one tag tap; it persists across a reload', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/lekka/');
    await startFresh(page);
    await expect(page.getByTestId('amount-tile')).toHaveAttribute('data-mode', 'expense');
    await expect(amount(page)).toHaveText('₹0');
    await typeKeys(page, '280');
    await expect(amount(page)).toHaveText('₹280');
    await page.getByTestId('memo').fill('lunch');
    await chip(page, 'Food').click();
    // Reset after the durable save: ₹0, memo cleared, mode unchanged.
    await expect(amount(page)).toHaveText('₹0');
    await expect(page.getByTestId('memo')).toHaveValue('');
    await expect(page.getByTestId('entry-status')).toHaveText('Saved ₹280, Food');

    const db = await readDb(page);
    const today = await browserToday(page);
    expect(db.entries).toHaveLength(1);
    expect(db.entries[0]).toMatchObject({
      kind: 'expense',
      tagId: 'seed-expense-food',
      amountMinor: 28000,
      date: today,
      memo: 'lunch',
    });
    await expect(page.getByTestId('budget-header')).toHaveText('₹280 over budget this month');
    await expectHeaderMatchesCore(page);

    await page.reload();
    await expect(page.getByTestId('budget-header')).toHaveText('₹280 over budget this month');
    expect((await readDb(page)).entries).toHaveLength(1);
    // Always opens in expense mode at ₹0.
    await expect(page.getByTestId('amount-tile')).toHaveAttribute('data-mode', 'expense');
    await expect(amount(page)).toHaveText('₹0');
    expect(errors).toEqual([]);
  });

  test('adds a repeating income through the ⋯ sheet (monthly, 20% saved); the header reflects it', async ({ page }) => {
    await page.goto('/lekka/');
    await startFresh(page);
    await page.getByTestId('amount-tile').click();
    await expect(page.getByTestId('amount-tile')).toHaveAttribute('data-mode', 'income');
    await typeKeys(page, '50000');
    await page.getByTestId('options-button').click();
    const sheet = page.getByTestId('options-sheet');
    await expect(sheet).toBeVisible();
    await sheet.getByLabel('Repeat').selectOption('monthly');
    await sheet.getByLabel('Savings Percentage').fill('20');
    await expect(sheet.getByTestId('split-spending')).toHaveText('₹40,000');
    await expect(sheet.getByTestId('split-savings')).toHaveText('₹10,000');
    await sheet.getByRole('button', { name: 'Done' }).click();
    await expect(sheet).toBeHidden();
    await expect(page.getByTestId('amount-tile')).toContainText('₹40,000 after 20% saved');
    await chip(page, 'Salary').click();
    await expect(amount(page)).toHaveText('₹0');
    // Mode stays income; repeat is back to Never.
    await expect(page.getByTestId('amount-tile')).toHaveAttribute('data-mode', 'income');
    await expect(page.getByTestId('options-button')).toHaveAttribute('aria-label', 'Date and Repeat');

    const db = await readDb(page);
    expect(db.entries).toHaveLength(0);
    expect(db.series).toHaveLength(1);
    expect(db.series[0]).toMatchObject({
      kind: 'income',
      tagId: 'seed-income-salary',
      amountMinor: 5_000_000,
      frequency: 'monthly',
      startDate: await browserToday(page),
      savingsPct: 20,
    });
    expect(db.series[0]).not.toHaveProperty('endDate');
    await expect(page.getByTestId('budget-header')).toHaveText('₹40,000 under budget this month');
    await expectHeaderMatchesCore(page);
  });

  test('rapid typing "1234" and a tag tap in the same frame loses nothing', async ({ page }) => {
    await page.goto('/lekka/');
    await startFresh(page);
    await expect(chip(page, 'Food')).toBeVisible();
    await page.evaluate(() => {
      const down = (id: string): void => {
        const el = document.querySelector(`[data-testid="${id}"]`);
        if (!el) throw new Error(id);
        el.dispatchEvent(
          new PointerEvent('pointerdown', {
            bubbles: true,
            pointerType: 'touch',
            isPrimary: true,
          }),
        );
        el.dispatchEvent(
          new PointerEvent('pointerup', {
            bubbles: true,
            pointerType: 'touch',
            isPrimary: true,
          }),
        );
      };
      // One task, no frame in between: four digits, then the tag.
      down('key-1');
      down('key-2');
      down('key-3');
      down('key-4');
      (document.querySelector('[data-tag-id="seed-expense-food"]') as HTMLButtonElement).click();
    });
    await expect(page.getByTestId('entry-status')).toHaveText('Saved ₹1,234, Food');
    const db = await readDb(page);
    expect(db.entries.map((e) => e.amountMinor)).toEqual([123400]);
  });

  test('back-to-back entries, including digits typed while a save commits', async ({ page }) => {
    await page.goto('/lekka/');
    await startFresh(page);
    await typeKeys(page, '10');
    await chip(page, 'Food').click();
    await typeKeys(page, '20');
    await chip(page, 'Transport').click();
    await typeKeys(page, '30');
    await chip(page, 'Groceries').click();
    // Fired in one task: the save, then a digit typed before its commit is durable.
    await typeKeys(page, '45');
    await page.evaluate(() => {
      (document.querySelector('[data-tag-id="seed-expense-home"]') as HTMLButtonElement).click();
      document.querySelector('[data-testid="key-7"]')?.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          pointerType: 'touch',
          isPrimary: true,
        }),
      );
    });
    // The buffered digit shows once the tile resets.
    await expect(amount(page)).toHaveText('₹7');
    const db = await readDb(page);
    const got = db.entries.map((e) => [e.tagId, e.amountMinor]).sort();
    expect(got).toEqual(
      [
        ['seed-expense-food', 1000],
        ['seed-expense-groceries', 3000],
        ['seed-expense-home', 4500],
        ['seed-expense-transport', 2000],
      ].sort(),
    );
    await expect(page.getByTestId('budget-header')).toHaveText('₹105 over budget this month');
  });

  test('amount 0 does not save and ✓ looks disabled', async ({ page }) => {
    await page.goto('/lekka/');
    await startFresh(page);
    await expect(page.getByTestId('key-save')).toHaveAttribute('aria-disabled', 'true');
    await chip(page, 'Food').click();
    await expect(page.getByTestId('key-save')).toHaveAttribute('aria-disabled', 'true');
    expect((await readDb(page)).entries).toHaveLength(0);
  });

  test('with "Submit Expense When Tagged" off, a tag selects and ✓ saves', async ({ page }) => {
    await page.goto('/lekka/');
    await startFresh(page);
    await nav(page).getByRole('button', { name: 'Settings' }).click();
    await page.getByRole('switch', { name: /Submit Expense When Tagged/ }).click();
    await nav(page).getByRole('button', { name: 'Transactions' }).click();
    await typeKeys(page, '99');
    await chip(page, 'Health').click();
    await expect(chip(page, 'Health')).toHaveAttribute('aria-pressed', 'true');
    expect((await readDb(page)).entries).toHaveLength(0);
    await page.getByTestId('key-save').click();
    await expect(amount(page)).toHaveText('₹0');
    expect((await readDb(page)).entries.map((e) => e.tagId)).toEqual(['seed-expense-health']);
    await expect(chip(page, 'Health')).toHaveAttribute('aria-pressed', 'false');
  });

  test('keyboard: digits type, Enter moves to the tags, Enter on a tag saves', async ({ page, isMobile }) => {
    test.skip(isMobile, 'laptop keyboard');
    await page.goto('/lekka/');
    await startFresh(page);
    await expect(chip(page, 'Food')).toBeVisible();
    await page.keyboard.type('4500');
    await page.keyboard.press('Backspace');
    await expect(amount(page)).toHaveText('₹450');
    await page.keyboard.press('Enter');
    await expect(chip(page, 'Food')).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(chip(page, 'Groceries')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(amount(page)).toHaveText('₹0');
    expect((await readDb(page)).entries.map((e) => [e.tagId, e.amountMinor])).toEqual([
      ['seed-expense-groceries', 45000],
    ]);
    // Escape clears the amount.
    await page.keyboard.type('12');
    await page.keyboard.press('Escape');
    await expect(amount(page)).toHaveText('₹0');
  });

  test('phone: expense chips fill the two rows column by column, in tag order', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'phone layout only');
    await page.goto('/lekka/');
    await startFresh(page);
    await expect(chip(page, 'Food')).toBeVisible();
    const db = await readDb(page);
    const ids = db.tags
      .filter((t) => t.kind === 'expense' && !t.archivedAt && !t.deletedAt)
      .sort((a, b) => a.order - b.order)
      .map((t) => t.id);
    const rowIds = (n: number) =>
      page.locator('.chips__row').nth(n).locator('[data-tag-id]').evaluateAll((els) => els.map((el) => el.getAttribute('data-tag-id')));
    expect(await rowIds(0)).toEqual(ids.filter((_, i) => i % 2 === 0));
    expect(await rowIds(1)).toEqual(ids.filter((_, i) => i % 2 === 1));
    // The two most-used slots sit at the start of each row, one above the other.
    const [a, b] = await Promise.all(
      ids.slice(0, 2).map((id) => page.locator(`.chip[data-tag-id="${id}"]`).boundingBox()),
    );
    expect(Math.abs((a?.x ?? 0) - (b?.x ?? 1))).toBeLessThan(1);
    expect(b!.y).toBeGreaterThan(a!.y);
    // Arrow keys follow the layout: Down to the tag below, Right two along.
    await page.locator(`.chip[data-tag-id="${ids[0]}"]`).focus();
    await page.keyboard.press('ArrowDown');
    await expect(page.locator(`.chip[data-tag-id="${ids[1]}"]`)).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(page.locator(`.chip[data-tag-id="${ids[3]}"]`)).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(page.locator(`.chip[data-tag-id="${ids[2]}"]`)).toBeFocused();
  });

  test('a key held down for a long time still counts once', async ({ page }) => {
    await page.goto('/lekka/');
    await startFresh(page);
    const box = await page.getByTestId('key-5').boundingBox();
    if (!box) throw new Error('no key');
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(1700);
    await page.mouse.up();
    await expect(amount(page)).toHaveText('₹5');
    // Keyboard activation (a click with no pointer press) still types.
    await page.getByTestId('key-5').focus();
    await page.keyboard.press('Space');
    await expect(amount(page)).toHaveText('₹55');
  });

  test('a save made while the previous one commits does not inherit its note or repeat', async ({ page }) => {
    await page.goto('/lekka/');
    await startFresh(page);
    await typeKeys(page, '999');
    await page.getByTestId('memo').fill('rent share');
    await page.getByTestId('options-button').click();
    const sheet = page.getByTestId('options-sheet');
    await sheet.getByLabel('Repeat').selectOption('monthly');
    await sheet.getByRole('button', { name: 'Done' }).click();
    await expect(sheet).toBeHidden();
    // One task: save the repeating item, type 7, save again before the first commit is durable.
    await page.evaluate(() => {
      const tap = (id: string): void =>
        (document.querySelector(`[data-tag-id="${id}"]`) as HTMLButtonElement).click();
      tap('seed-expense-home');
      document
        .querySelector('[data-testid="key-7"]')
        ?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', isPrimary: true }));
      tap('seed-expense-transport');
    });
    await expect(amount(page)).toHaveText('₹0');
    await expect(page.getByTestId('memo')).toHaveValue('');
    await expect.poll(async () => (await readDb(page)).entries.length).toBe(1);
    const db = await readDb(page);
    expect(db.series).toHaveLength(1);
    expect(db.series[0]).toMatchObject({ tagId: 'seed-expense-home', amountMinor: 99900, memo: 'rent share' });
    expect(db.entries[0]).toMatchObject({ tagId: 'seed-expense-transport', amountMinor: 700 });
    expect(db.entries[0]).not.toHaveProperty('memo');
  });

  test('a closing sheet never swallows a key press', async ({ page }) => {
    await page.goto('/lekka/');
    await startFresh(page);
    await page.getByTestId('options-button').click();
    const sheet = page.getByTestId('options-sheet');
    await expect(sheet).toBeVisible();
    // In the same task as Done, the key under the finger must be the key, not the scrim.
    const hit = await page.evaluate(async () => {
      const done = [...document.querySelectorAll('[data-testid="options-sheet"] button')].find(
        (b) => b.textContent === 'Done',
      ) as HTMLButtonElement;
      done.click();
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      const key = document.querySelector('[data-testid="key-5"]') as HTMLElement;
      const r = key.getBoundingClientRect();
      const el = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return el === key || key.contains(el);
    });
    expect(hit).toBe(true);
  });

  test('a due backup shows as a dot on Settings, and moves nothing', async ({ page }) => {
    await page.goto('/lekka/');
    await startFresh(page);
    await expect(page.getByTestId('nav-badge')).toHaveCount(0);
    const before = await page.getByTestId('key-5').boundingBox();
    await nav(page).getByRole('button', { name: 'Settings' }).click();
    // 60 entries that are in no backup made on this device: past the 50-entry mark.
    await restoreFile(page, syntheticBackup(60));
    await nav(page).getByRole('button', { name: 'Transactions' }).click();
    const settings = nav(page).getByRole('button', { name: 'Settings, backup due' });
    await expect(settings).toBeVisible();
    await expect(nav(page).getByTestId('nav-badge')).toBeVisible();
    expect(await page.getByTestId('key-5').boundingBox()).toEqual(before);
    await settings.click();
    await expect(page.getByText(/not in a backup/)).toBeVisible();
    await expect(nav(page).getByTestId('nav-badge')).toHaveCount(0);
  });

  test('wide: today’s entries list beside the entry card', async ({ page, isMobile }) => {
    test.skip(isMobile, 'wide layout only');
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/lekka/');
    await startFresh(page);
    await expect(page.getByText('Nothing yet today')).toBeVisible();
    await typeKeys(page, '250');
    await chip(page, 'Food').click();
    await expect(page.getByTestId('today-list')).toContainText('Food');
    await expect(page.getByTestId('today-list')).toContainText('−₹250');
  });

  test('nothing moves: no layout shift from navigation through three saves', async ({ page }) => {
    await page.goto('/lekka/');
    await startFresh(page);
    await page.addInitScript(() => {
      const w = window as unknown as {
        __shifts: { value: number; recent: boolean; sources: string[] }[];
      };
      w.__shifts = [];
      new PerformanceObserver((list) => {
        for (const e of list.getEntries() as (PerformanceEntry & {
          value: number;
          hadRecentInput: boolean;
          sources?: { node?: Node | null }[];
        })[]) {
          const sources = (e.sources ?? []).map((s) => {
            const n = s.node ?? null;
            const el = n instanceof Element ? n : (n?.parentElement ?? null);
            return el?.closest('.today') ? 'today' : `${el?.className ?? '?'}: ${n?.textContent ?? ''}`;
          });
          w.__shifts.push({
            value: e.value,
            recent: e.hadRecentInput,
            sources,
          });
        }
      }).observe({ type: 'layout-shift', buffered: true });
    });
    await page.reload();
    const boxes = (): Promise<unknown> =>
      page.evaluate(() =>
        ['amount-tile', 'memo', 'chips', 'key-1', 'key-save', 'options-button'].map((id) => {
          const r = document.querySelector(`[data-testid="${id}"]`)?.getBoundingClientRect();
          return r ? [id, r.x, r.y, r.width, r.height] : [id, null];
        }),
      );
    await expect(page.getByTestId('amount-tile')).toBeVisible();
    const first = await boxes();
    await expect(page.getByTestId('budget-header')).toContainText('budget this month');
    for (const [digits, tag] of [
      ['120', 'Food'],
      ['75', 'Transport'],
      ['3400', 'Groceries'],
    ] as const) {
      await typeKeys(page, digits);
      await chip(page, tag).click();
      await expect(amount(page)).toHaveText('₹0');
    }
    await page.waitForTimeout(1200); // let the reset animation and the "Saved" label finish
    const shifts = await page.evaluate(
      () =>
        (
          window as unknown as {
            __shifts: { value: number; recent: boolean; sources: string[] }[];
          }
        ).__shifts,
    );
    // CLS (shifts not caused by the user's own input) is zero. Shifts right
    // after input are only the typed numeral and sentence re-centring as their
    // text changes, and, on wide screens, a new Today row sliding in.
    const cls = shifts.filter((s) => !s.recent).reduce((a, s) => a + s.value, 0);
    const total = shifts.reduce((a, s) => a + s.value, 0);
    test.info().annotations.push({
      type: 'layout-shift',
      description: `CLS ${cls}; input-driven text reflow ${total.toFixed(4)}`,
    });
    expect(shifts.filter((s) => !s.recent)).toEqual([]);
    expect(cls).toBe(0);
    const structural = shifts
      .flatMap((s) => s.sources)
      .filter((x) => x !== 'today' && !/^(tile__|tx-header__)/.test(x));
    expect(structural).toEqual([]);
    // And the controls sit exactly where they were at first paint.
    expect(await boxes()).toEqual(first);
  });
});

test.describe('Transactions speed (BRIEF §7.1, §11)', () => {
  test.describe.configure({ mode: 'serial' });

  async function measure(page: Page): Promise<{
    interactive: number;
    tagsReady: number;
    save: number;
    total: number;
    steadySave: number;
  }> {
    await page.reload();
    await page.waitForFunction(() => performance.getEntriesByName('lekka-entry-interactive').length > 0);
    await expect(chip(page, 'Food')).toBeVisible();
    await typeKeys(page, '345');
    await chip(page, 'Food').click();
    await page.waitForFunction(() => performance.getEntriesByName('lekka-entry-save-committed').length > 0);
    // A second save once everything has loaded (the first can wait behind the
    // initial read of all records, which shares the object store).
    await page.waitForFunction(() => performance.getEntriesByName('lekka-data-ready').length > 0);
    await typeKeys(page, '60');
    await chip(page, 'Transport').click();
    await page.waitForFunction(() => performance.getEntriesByName('lekka-entry-save-committed').length > 1);
    return page.evaluate(() => {
      const t = (n: string, i = 0): number => performance.getEntriesByName(n)[i]?.startTime ?? NaN;
      return {
        interactive: t('lekka-entry-interactive'),
        tagsReady: t('lekka-tags-ready'),
        save: t('lekka-entry-save-committed') - t('lekka-entry-save-start'),
        total: t('lekka-entry-save-committed'),
        steadySave: t('lekka-entry-save-committed', 1) - t('lekka-entry-save-start', 1),
      };
    });
  }

  test('5,500 entries: interactive within 1 s under 4× CPU throttle; saves commit quickly', async ({
    page,
    browserName,
  }, info) => {
    test.skip(browserName !== 'chromium', 'CPU throttling needs CDP (Chromium)');
    test.setTimeout(120_000);
    await page.goto('/lekka/');
    await expect(page.getByRole('heading', { level: 1, name: 'Welcome to Lekka' })).toBeVisible();
    await restoreFile(page, syntheticBackup(5500, { idPrefix: 'perf' }));
    await expect(page.getByTestId('amount-tile')).toBeVisible();

    const plain = await measure(page);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    const throttled = await measure(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });

    const fmt = (m: typeof plain): string =>
      `interactive ${m.interactive.toFixed(0)} ms, tags ready ${m.tagsReady.toFixed(0)} ms, first save commit ${m.save.toFixed(1)} ms, nav→first saved ${m.total.toFixed(0)} ms, steady save commit ${m.steadySave.toFixed(1)} ms`;
    const line = `[perf ${info.project.name}] unthrottled: ${fmt(plain)} | 4× throttle: ${fmt(throttled)}`;
    console.log(line);
    info.annotations.push({ type: 'perf', description: line });

    expect((await readDb(page)).entries).toHaveLength(5504);
    expect(throttled.interactive).toBeLessThan(1000);
    expect(plain.interactive).toBeLessThan(1000);
    // A durable save is a single small transaction.
    expect(throttled.steadySave).toBeLessThan(250);
    expect(throttled.save).toBeLessThan(1000);
    await expectHeaderMatchesCore(page);
  });
});
