// History and Edit Transaction (BRIEF §7.4, §7.5, §11): the main flows,
// checked against the core module run in Node on the data read back from
// IndexedDB, so the screen and the figures can never silently disagree.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { figuresForPeriod } from '../src/core/figures.ts';
import { historyCard, historySummaries, type HistoryQuery } from '../src/core/history.ts';
import { buildIndex } from '../src/core/index-data.ts';
import { formatMoney } from '../src/core/money.ts';
import { periodContaining } from '../src/core/periods.ts';
import type { Dataset, Entry, LocalDate, Series, Tag } from '../src/core/types.ts';
import { collectErrors, nav, restoreFile } from './helpers.ts';
import { historyBackup, NOW, smallBackup, TODAY, TZ } from './history-fixture.ts';

test.use({ timezoneId: TZ });

const ALL: HistoryQuery = { grouping: 'date', view: 'all', search: '' };

/** Every record in lekka-db, read directly (independent of any screen). */
function readDb(page: Page): Promise<Dataset> {
  return page.evaluate(
    () =>
      new Promise<Dataset>((resolve, reject) => {
        const req = indexedDB.open('lekka-db');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['tags', 'entries', 'series'], 'readonly');
          const out: { tags: Tag[]; entries: Entry[]; series: Series[] } = { tags: [], entries: [], series: [] };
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

async function boot(page: Page, backup: string): Promise<void> {
  await page.clock.install({ time: NOW });
  await page.goto('/lekka/');
  await expect(page.getByRole('heading', { level: 1, name: 'Welcome to Lekka' })).toBeVisible();
  await restoreFile(page, backup);
  await expect(nav(page)).toBeVisible();
}

async function openHistory(page: Page): Promise<Locator> {
  await nav(page).getByRole('button', { name: 'History' }).click();
  const list = page.getByTestId('history-list');
  await expect(list).toBeVisible();
  return list;
}

const period = (page: Page, name: string) => page.getByRole('radiogroup', { name: 'Period' }).getByRole('radio', { name });

/** The card header (title + totals) for a title. */
function cardHead(list: Locator, title: string): Locator {
  return list.locator('.hcard-head').filter({ has: list.page().getByRole('heading', { level: 2, name: title, exact: true }) });
}

function totalsText(income: number, spending: number): RegExp {
  const parts: string[] = [];
  if (income > 0) parts.push(`\\+${escape(formatMoney(income, '₹'))}`);
  if (spending > 0 || income <= 0) parts.push(`−${escape(formatMoney(spending, '₹'))}`);
  return new RegExp(`^${parts.join('')}$`);
}
function escape(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function chooseFilter(page: Page, name: string): Promise<void> {
  await page.getByTestId('history-filter').click();
  await page.getByRole('menuitemradio', { name }).click();
  await expect(page.getByRole('menu')).toBeHidden();
}

/**
 * Row labels matching `re` across the whole list. The list is virtualised, so
 * this scrolls through it, collecting what each window renders.
 */
async function collectRows(page: Page, re: RegExp): Promise<string[]> {
  const seen = new Set<string>();
  await page.evaluate(() => scrollTo(0, 0));
  for (let i = 0; i < 200; i++) {
    for (const l of await page.getByTestId('history-list').locator('button[aria-label]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? ''))) {
      if (re.test(l)) seen.add(l);
    }
    const done = await page.evaluate(() => {
      const max = document.documentElement.scrollHeight - innerHeight;
      if (scrollY >= max - 1) return true;
      scrollBy(0, Math.round(innerHeight * 0.8));
      return false;
    });
    if (done) break;
    await page.waitForTimeout(50);
  }
  await page.evaluate(() => scrollTo(0, 0));
  return [...seen];
}

const sheet = (page: Page) => page.getByRole('dialog', { name: 'Edit Transaction' });

test.describe('History', () => {
  test('cards per period, newest first, with totals equal to core figures (M and Y)', async ({ page }) => {
    const errors = collectErrors(page);
    await boot(page, smallBackup());
    const list = await openHistory(page);
    const ix = buildIndex(await readDb(page));

    // The list is virtualised: only the cards near the viewport are in the DOM.
    const titles = await list.getByRole('heading', { level: 2 }).allTextContents();
    expect(titles.slice(0, 3)).toEqual(['December', 'November', 'October']);
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    await expect(list.getByRole('heading', { level: 3, name: 'Thu 1 Jan' })).toBeVisible();
    await page.evaluate(() => scrollTo(0, 0));
    for (const [title, date] of [
      ['December', '2026-12-01'],
      ['November', '2026-11-01'],
      ['October', '2026-10-01'],
    ] as const) {
      const f = figuresForPeriod(ix, periodContaining('M', date as LocalDate));
      await expect(cardHead(list, title).locator('.hcard-head__totals')).toHaveText(totalsText(f.income, f.spending));
    }

    await period(page, 'Year').click();
    const y = figuresForPeriod(ix, periodContaining('Y', TODAY));
    await expect(cardHead(list, '2026').locator('.hcard-head__totals')).toHaveText(totalsText(y.income, y.spending));
    // A monthly series is twelve separate occurrence rows in Y view.
    await expect(list.getByRole('heading', { level: 2, name: '2026' })).toBeVisible();
    expect(await collectRows(page, /^Salary, repeating monthly, income ₹60,000, /)).toHaveLength(12);
    // The yearly item falls once in the year, on its anniversary.
    expect(await collectRows(page, /^Entertainment, repeating yearly, ₹499, /)).toEqual(['Entertainment, repeating yearly, ₹499, 15 Mar, note: Streaming']);
    expect(errors).toEqual([]);
  });

  test('D view: a collapsed Repeating group at the top of the card, expanding in place', async ({ page }) => {
    await boot(page, smallBackup());
    const list = await openHistory(page);
    await period(page, 'Day').click();
    const ix = buildIndex(await readDb(page));
    const card = historyCard(ix, periodContaining('D', TODAY), ALL);
    if (card.grouping !== 'date' || !card.repeating) throw new Error('expected a Repeating group');

    const group = list.getByTestId('repeating-group').first();
    await expect(group).toHaveAttribute('aria-expanded', 'false');
    await expect(group).toContainText(`Repeating · ${card.repeating.count}`);
    // Share rows are hidden until it is opened.
    await expect(list.getByRole('button', { name: /share of ₹499 yearly/ })).toHaveCount(0);
    await group.click();
    await expect(group).toHaveAttribute('aria-expanded', 'true');
    await expect(list.getByRole('button', { name: /^Entertainment, repeating yearly, ₹1, share of ₹499 yearly/ })).toHaveCount(1);
    await expect(list.getByText('₹20,000 monthly · Rent')).toBeVisible();
    const f = figuresForPeriod(ix, periodContaining('D', TODAY));
    await expect(cardHead(list, 'Today').locator('.hcard-head__totals')).toHaveText(totalsText(f.income, f.spending));
    // The card's title is the date, so the day's one-off sits under it with no date divider.
    await expect(list.getByRole('button', { name: /^Groceries, ₹920, 23 Dec, note: veggies$/ })).toBeVisible();
    await expect(list.getByRole('heading', { level: 3 })).toHaveCount(0);
    // Keyboard: Enter on the focused group toggles it back.
    await group.focus();
    await page.keyboard.press('Enter');
    await expect(group).toHaveAttribute('aria-expanded', 'false');
  });

  test('Group by Tag: percentages of the totals shown, income first; filters persist after a reload', async ({ page }) => {
    await boot(page, smallBackup());
    const list = await openHistory(page);
    await chooseFilter(page, 'Group by Tag');
    const ix = buildIndex(await readDb(page));
    const card = historyCard(ix, periodContaining('M', TODAY), { ...ALL, grouping: 'tag' });
    if (card.grouping !== 'tag') throw new Error('expected a tag card');
    const rows = list.locator('.hrow--tag');
    await expect(rows.first()).toBeVisible();
    const want = card.tags.map((g) => `${Math.round(g.percent)}% of ${g.kind === 'income' ? 'earnings' : 'spending'}`);
    const got = (await rows.allTextContents()).slice(0, want.length);
    for (let i = 0; i < want.length; i++) expect(got[i]).toContain(want[i] ?? '?');
    expect(got[0]).toContain('Salary');

    // Expand two tags at once; each lists its entries in place.
    const home = list.getByRole('button', { name: /^Home, ₹20,000, / }).first();
    const groceries = list.getByRole('button', { name: /^Groceries, / }).first();
    await home.click();
    await groceries.click();
    await expect(home).toHaveAttribute('aria-expanded', 'true');
    await expect(groceries).toHaveAttribute('aria-expanded', 'true');
    await expect(list.getByRole('button', { name: /^Groceries, ₹920, 23 Dec, note: veggies$/ })).toBeVisible();

    await chooseFilter(page, 'View Recurring');
    await expect(page.getByTestId('history-filter')).toHaveAttribute('aria-label', 'Filter, View Recurring');
    await page.reload();
    await expect(nav(page)).toBeVisible();
    const again = await openHistory(page);
    await page.getByTestId('history-filter').click();
    await expect(page.getByRole('menuitemradio', { name: 'Group by Tag' })).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByRole('menuitemradio', { name: 'View Recurring' })).toHaveAttribute('aria-checked', 'true');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toBeHidden();
    await expect(page.getByTestId('history-filter')).toBeFocused();
    // Recurring only: no one-off tag (Groceries) in December.
    await expect(again.locator('.hrow--tag').first()).toBeVisible();
    await expect(again.getByRole('button', { name: /^Groceries, / })).toHaveCount(0);
  });

  test('search filters rows and card totals (memo and tag name)', async ({ page }) => {
    await boot(page, smallBackup());
    const list = await openHistory(page);
    const ix = buildIndex(await readDb(page));
    await page.getByTestId('history-search').fill('lunch');
    const s = historySummaries(ix, 'M', { ...ALL, search: 'lunch' }, TODAY);
    expect(s).toHaveLength(1);
    await expect(list.getByRole('heading', { level: 2 })).toHaveText(['December']);
    await expect(cardHead(list, 'December').locator('.hcard-head__totals')).toHaveText(totalsText(s[0]!.income, s[0]!.spending));
    await expect(list.getByRole('button', { name: /^Food, ₹280, 14 Dec, note: lunch$/ })).toBeVisible();
    await expect(list.getByRole('button', { name: /^Transport/ })).toHaveCount(0);

    // Tag name matches too, across every month the series ran.
    await page.getByTestId('history-search').fill('home');
    const sh = historySummaries(ix, 'M', { ...ALL, search: 'home' }, TODAY);
    await expect(list.getByRole('heading', { level: 2 })).toHaveCount(sh.length);
    await expect(cardHead(list, 'December').locator('.hcard-head__totals')).toHaveText(totalsText(sh[0]!.income, sh[0]!.spending));

    await page.getByTestId('history-search').fill('zzz');
    await expect(page.getByText('No matches')).toBeVisible();
  });
});

test.describe('Edit Transaction', () => {
  test('edit a one-off: amount, date and tag persist', async ({ page }) => {
    const errors = collectErrors(page);
    await boot(page, smallBackup());
    const list = await openHistory(page);
    await list.getByRole('button', { name: /^Food, ₹280, 14 Dec, note: lunch$/ }).click();
    const dlg = sheet(page);
    await expect(dlg).toBeVisible();
    await expect(dlg.getByTestId('edit-sheet')).toHaveAttribute('data-variant', 'entry-expense');
    // Save is off until something changes.
    await expect(dlg.getByRole('button', { name: 'Save', exact: true })).toHaveAttribute('aria-disabled', 'true');
    await dlg.getByTestId('edit-amount').fill('315');
    await dlg.getByLabel('Date').fill('2026-12-15');
    await dlg.getByRole('button', { name: 'Clear tag' }).click();
    await expect(dlg.getByRole('button', { name: /^Tag/ })).toHaveAttribute('aria-expanded', 'true');
    await dlg.getByRole('radiogroup', { name: 'Tag' }).getByRole('radio', { name: /Groceries/ }).click();
    await dlg.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(dlg).toBeHidden();
    await expect(list.getByRole('button', { name: /^Groceries, ₹315, 15 Dec, note: lunch$/ })).toBeVisible();

    const stored = (await readDb(page)).entries.find((e) => e.id === 's-e-1');
    expect(stored).toMatchObject({ amountMinor: 31_500, date: '2026-12-15', tagId: 'seed-expense-groceries', memo: 'lunch' });
    await page.reload();
    const again = await openHistory(page);
    await expect(again.getByRole('button', { name: /^Groceries, ₹315, 15 Dec, note: lunch$/ })).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('delete a one-off at once, then Undo brings it back', async ({ page }) => {
    await boot(page, smallBackup());
    const list = await openHistory(page);
    const row = list.getByRole('button', { name: /^Transport, ₹150, 20 Dec$/ });
    await row.click();
    await sheet(page).getByRole('button', { name: 'Delete Transaction' }).click();
    await expect(sheet(page)).toBeHidden();
    await expect(row).toHaveCount(0);
    const banner = page.getByTestId('undo-banner');
    await expect(banner).toContainText('Transaction deleted');
    expect((await readDb(page)).entries.find((e) => e.id === 's-e-2')?.deletedAt).toBeDefined();
    await banner.getByRole('button', { name: 'Undo' }).click();
    await expect(row).toBeVisible();
    await expect(banner).toBeHidden();
    await expect.poll(async () => (await readDb(page)).entries.find((e) => e.id === 's-e-2')?.deletedAt).toBeUndefined();
  });

  test('edit a series from a date onward: the old series ends the day before, a new one starts (BRIEF §11)', async ({ page }) => {
    await boot(page, smallBackup());
    const list = await openHistory(page);
    // Tapping an occurrence edits the series.
    await list.getByRole('button', { name: /^Home, repeating monthly, ₹20,000, 5 Dec, note: Rent$/ }).click();
    const dlg = sheet(page);
    await expect(dlg.getByTestId('edit-sheet')).toHaveAttribute('data-variant', 'series-expense');
    await expect(dlg.getByLabel('Start Date')).toHaveValue('2026-06-05');
    await expect(dlg.getByRole('button', { name: /End Date: None/ })).toBeVisible();
    await expect(dlg.getByLabel('Repeats')).toHaveValue('monthly');
    await dlg.getByTestId('edit-amount').fill('22000');
    await dlg.getByRole('button', { name: 'Save', exact: true }).click();

    const ask = page.getByRole('dialog', { name: 'Apply change' });
    await expect(ask).toBeVisible();
    await expect(ask.getByRole('radio', { name: /From a date onward/ })).toBeChecked();
    // Decisions #15: the default is the next due date (5 Jan), not today.
    await expect(ask.getByLabel('From', { exact: true })).toHaveValue('2027-01-05');
    await expect(ask.getByRole('button', { name: 'Today' })).toBeVisible();
    await ask.getByLabel('From', { exact: true }).fill('2026-12-01');
    await expect(ask.getByRole('alert')).toContainText('ends 30 Nov 2026');
    await ask.getByRole('button', { name: 'Save' }).click();
    await expect(ask).toBeHidden();
    await expect(dlg).toBeHidden();

    const series = (await readDb(page)).series.filter((s) => s.tagId === 'seed-expense-home' && !s.deletedAt);
    expect(series).toHaveLength(2);
    const old = series.find((s) => s.id === 's-s-rent');
    const created = series.find((s) => s.id !== 's-s-rent');
    expect(old).toMatchObject({ amountMinor: 2_000_000, startDate: '2026-06-05', endDate: '2026-11-30' });
    expect(created).toMatchObject({ amountMinor: 2_200_000, startDate: '2026-12-01', frequency: 'monthly', memo: 'Rent' });
    expect(created?.endDate).toBeUndefined();

    // History shows both: the new amount in December, the old one before.
    await expect(list.getByRole('button', { name: /^Home, repeating monthly, ₹22,000, 1 Dec, note: Rent$/ })).toBeVisible();
    await expect(list.getByRole('button', { name: /^Home, repeating monthly, ₹20,000, 5 Nov, note: Rent$/ })).toBeVisible();
    await period(page, 'Year').click();
    await expect(list.getByRole('heading', { level: 2, name: '2026' })).toBeVisible();
    // The period switch animates in: read once the list has settled.
    await expect.poll(async () => (await collectRows(page, /^Home, repeating monthly, ₹20,000, /)).length).toBe(6);
    expect(await collectRows(page, /^Home, repeating monthly, ₹22,000, /)).toEqual(['Home, repeating monthly, ₹22,000, 1 Dec, note: Rent']);
  });

  test('edit a series from a date onward: the Today shortcut replaces the next-due default (decisions #15)', async ({ page }) => {
    await boot(page, smallBackup());
    const list = await openHistory(page);
    await list.getByRole('button', { name: /^Home, repeating monthly, ₹20,000, 5 Dec, note: Rent$/ }).click();
    const dlg = sheet(page);
    await dlg.getByTestId('edit-amount').fill('22000');
    await dlg.getByRole('button', { name: 'Save', exact: true }).click();

    const ask = page.getByRole('dialog', { name: 'Apply change' });
    const from = ask.getByLabel('From', { exact: true });
    await expect(from).toHaveValue('2027-01-05');
    await ask.getByRole('button', { name: 'Today' }).click();
    await expect(from).toHaveValue(TODAY);
    await expect(ask.getByRole('button', { name: 'Today' })).toBeHidden();
    await expect(ask.getByRole('alert')).toContainText('ends 22 Dec 2026');
    await ask.getByRole('button', { name: 'Save' }).click();
    await expect(dlg).toBeHidden();

    const series = (await readDb(page)).series.filter((s) => s.tagId === 'seed-expense-home' && !s.deletedAt);
    expect(series.find((s) => s.id === 's-s-rent')).toMatchObject({ amountMinor: 2_000_000, endDate: '2026-12-22' });
    expect(series.find((s) => s.id !== 's-s-rent')).toMatchObject({ amountMinor: 2_200_000, startDate: TODAY });
  });

  test('delete a series asks first and offers an End Date instead', async ({ page }) => {
    await boot(page, smallBackup());
    const list = await openHistory(page);
    await list.getByRole('button', { name: /^Home, repeating monthly, ₹20,000, 5 Dec/ }).click();
    const dlg = sheet(page);
    await dlg.getByRole('button', { name: 'Delete Repeating Item' }).click();
    const ask = page.getByRole('dialog', { name: 'Delete repeating item?' });
    await expect(ask).toContainText('including past ones');
    await ask.getByRole('button', { name: 'Set End Date Instead' }).click();
    await expect(ask).toBeHidden();
    await expect(dlg.getByRole('textbox', { name: 'End Date' })).toHaveValue(TODAY);
    await expect(dlg.getByRole('textbox', { name: 'End Date' })).toBeFocused();
    await dlg.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(dlg).toBeHidden();
    expect((await readDb(page)).series.find((s) => s.id === 's-s-rent')).toMatchObject({ endDate: TODAY });

    // Now delete it for real.
    await list.getByRole('button', { name: /^Home, repeating monthly, ₹20,000, 5 Dec/ }).click();
    await dlg.getByRole('button', { name: 'Delete Repeating Item' }).click();
    await page.getByRole('dialog', { name: 'Delete repeating item?' }).getByRole('button', { name: 'Delete Repeating Item' }).click();
    await expect(dlg).toBeHidden();
    await expect(list.getByRole('button', { name: /^Home, repeating/ })).toHaveCount(0);
    expect((await readDb(page)).series.find((s) => s.id === 's-s-rent')?.deletedAt).toBeDefined();
    await expect(page.getByTestId('undo-banner')).toContainText('Repeating item deleted');
  });

  test('closing with unsaved changes asks before discarding (Close and Escape)', async ({ page }) => {
    await boot(page, smallBackup());
    const list = await openHistory(page);
    const row = list.getByRole('button', { name: /^Food, ₹280, 14 Dec, note: lunch$/ });
    await row.click();
    const dlg = sheet(page);
    await dlg.getByLabel('Memo').fill('team lunch');
    await dlg.getByRole('button', { name: 'Close' }).click();
    const ask = page.getByRole('dialog', { name: 'Discard changes?' });
    await expect(ask).toBeVisible();
    await ask.getByRole('button', { name: 'Keep Editing' }).click();
    await expect(ask).toBeHidden();
    await expect(dlg.getByLabel('Memo')).toHaveValue('team lunch');
    // A tap on the scrim asks too (the drag-dismiss path calls the same onClose).
    await page.mouse.click(4, 4);
    await expect(ask).toBeVisible();
    await ask.getByRole('button', { name: 'Keep Editing' }).click();
    await expect(dlg).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(ask).toBeVisible();
    await ask.getByRole('button', { name: 'Discard Changes' }).click();
    await expect(dlg).toBeHidden();
    expect((await readDb(page)).entries.find((e) => e.id === 's-e-1')?.memo).toBe('lunch');
    // Focus returns to the row it was opened from.
    await expect(row).toBeFocused();
    // Unchanged: closes straight away.
    await page.keyboard.press('Enter');
    await expect(dlg).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dlg).toBeHidden();
  });

  test('tag picker: arrow keys move and select, Escape closes the picker only, focus returns to the Tag row', async ({ page }) => {
    await boot(page, smallBackup());
    const list = await openHistory(page);
    await list.getByRole('button', { name: /^Food, ₹280, 14 Dec, note: lunch$/ }).click();
    const dlg = sheet(page);
    const tagRow = dlg.getByRole('button', { name: /^Tag/ });
    await tagRow.click();
    const group = dlg.getByRole('radiogroup', { name: 'Tag' });
    // Focus lands on the chosen tag; only it is in the Tab order.
    await expect(group.getByRole('radio', { name: /Food/ })).toBeFocused();
    await expect(group.locator('[role="radio"][tabindex="0"]')).toHaveCount(1);
    await page.keyboard.press('ArrowRight');
    await expect(group.getByRole('radio', { name: /Groceries/ })).toBeFocused();
    await expect(group.getByRole('radio', { name: /Groceries/ })).toBeChecked();
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    // Wraps to the last tag.
    await expect(group.getByRole('radio', { name: /Miscellaneous/ })).toBeChecked();
    await page.keyboard.press('Home');
    await page.keyboard.press('ArrowDown');
    await expect(group.getByRole('radio', { name: /Groceries/ })).toBeChecked();
    // Escape closes the picker, not the sheet, and keeps the choice.
    await page.keyboard.press('Escape');
    await expect(group).toBeHidden();
    await expect(dlg).toBeVisible();
    await expect(page.getByRole('dialog', { name: 'Discard changes?' })).toBeHidden();
    await expect(tagRow).toBeFocused();
    await expect(tagRow).toContainText('Groceries');
    // Enter on a chip confirms and closes the picker.
    await page.keyboard.press('Enter');
    await expect(group.getByRole('radio', { name: /Groceries/ })).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');
    await expect(group).toBeHidden();
    await expect(tagRow).toContainText('Home');
    await dlg.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(dlg).toBeHidden();
    expect((await readDb(page)).entries.find((e) => e.id === 's-e-1')?.tagId).toBe('seed-expense-home');
  });

  test('a delete is announced through a status region that was already on the page, and so is the Undo', async ({ page }) => {
    await boot(page, smallBackup());
    const list = await openHistory(page);
    await list.getByRole('button', { name: /^Food, ₹280, 14 Dec, note: lunch$/ }).click();
    await page.keyboard.press('Escape');
    // Present and empty before anything is deleted.
    const status = page.getByTestId('edit-status');
    await expect(status).toHaveText('');
    await expect(status).toHaveAttribute('role', 'status');
    await list.getByRole('button', { name: /^Transport, ₹150, 20 Dec$/ }).click();
    await sheet(page).getByRole('button', { name: 'Delete Transaction' }).click();
    await expect(status).toHaveText('Transaction deleted. Undo is available for a few seconds.');
    await page.getByTestId('undo-banner').getByRole('button', { name: 'Undo' }).click();
    await expect(status).toHaveText('Restored.');
  });

  test('a series deleted in another tab while "Apply change" is open: both sheets close and nothing is written', async ({ page, context }) => {
    await boot(page, smallBackup());
    const list = await openHistory(page);
    await list.getByRole('button', { name: /^Home, repeating monthly, ₹20,000, 5 Dec, note: Rent$/ }).click();
    const dlg = sheet(page);
    await dlg.getByTestId('edit-amount').fill('22000');
    await dlg.getByRole('button', { name: 'Save', exact: true }).click();
    const ask = page.getByRole('dialog', { name: 'Apply change' });
    await expect(ask).toBeVisible();

    // The same app in a second tab deletes the series.
    const other = await context.newPage();
    await other.clock.install({ time: NOW });
    await other.goto('/lekka/');
    const otherList = await openHistory(other);
    await otherList.getByRole('button', { name: /^Home, repeating monthly, ₹20,000, 5 Dec, note: Rent$/ }).click();
    await sheet(other).getByRole('button', { name: 'Delete Repeating Item' }).click();
    await other.getByRole('dialog', { name: 'Delete repeating item?' }).getByRole('button', { name: 'Delete Repeating Item' }).click();
    await expect(sheet(other)).toBeHidden();

    await expect(ask).toBeHidden();
    await expect(dlg).toBeHidden();
    await expect(list.getByRole('button', { name: /^Home, repeating/ })).toHaveCount(0);
    const series = (await readDb(page)).series.filter((s) => s.tagId === 'seed-expense-home');
    expect(series).toHaveLength(1);
    expect(series[0]).toMatchObject({ id: 's-s-rent', amountMinor: 2_000_000 });
    expect(series[0]?.deletedAt).toBeDefined();
    await other.close();
  });

  test('a series that starts today is edited whole, without the "Apply change" question', async ({ page }) => {
    await boot(page, smallBackup());
    // Move the rent's start to today, then change its amount: no occurrence lies before today.
    const list = await openHistory(page);
    await list.getByRole('button', { name: /^Home, repeating monthly, ₹20,000, 5 Dec, note: Rent$/ }).click();
    const dlg = sheet(page);
    await dlg.getByLabel('Start Date').fill(TODAY);
    await dlg.getByTestId('edit-amount').fill('21000');
    await dlg.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(dlg).toBeHidden();
    await expect(page.getByRole('dialog', { name: 'Apply change' })).toBeHidden();
    const series = (await readDb(page)).series.filter((s) => s.tagId === 'seed-expense-home');
    expect(series).toHaveLength(1);
    expect(series[0]).toMatchObject({ id: 's-s-rent', startDate: TODAY, amountMinor: 2_100_000 });
  });

  test('an occurrence later in the current month is listed, counted and marked Upcoming', async ({ page }) => {
    await boot(page, smallBackup());
    const list = await openHistory(page);
    await list.getByRole('button', { name: /^Home, repeating monthly, ₹20,000, 5 Dec, note: Rent$/ }).click();
    const dlg = sheet(page);
    // Move the rent to the 28th: its December occurrence is now five days away.
    await dlg.getByLabel('Start Date').fill('2026-06-28');
    await dlg.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(dlg).toBeHidden();
    const row = list.getByRole('button', { name: /^Home, repeating monthly, ₹20,000, 28 Dec, upcoming, note: Rent$/ });
    await expect(row).toBeVisible();
    await expect(row).toContainText('Upcoming · Rent');
    const ix = buildIndex(await readDb(page));
    const f = figuresForPeriod(ix, periodContaining('M', TODAY));
    expect(f.spending).toBeGreaterThanOrEqual(2_000_000);
    await expect(cardHead(list, 'December').locator('.hcard-head__totals')).toHaveText(totalsText(f.income, f.spending));
  });

  test('income one-off shows the Budget split; a wide Today row opens the sheet', async ({ page }, info) => {
    await boot(page, smallBackup());
    if (info.project.name === 'chromium') {
      // Transactions on wide: today's rows open Edit Transaction.
      await page.getByTestId('today-list').getByRole('button', { name: /^Groceries, ₹920/ }).click();
      await expect(sheet(page).getByTestId('edit-sheet')).toHaveAttribute('data-variant', 'entry-expense');
      await page.keyboard.press('Escape');
      await expect(sheet(page)).toBeHidden();
    }
    const list = await openHistory(page);
    await list.getByRole('button', { name: /^Salary, repeating monthly, income ₹60,000, 1 Dec/ }).click();
    const dlg = sheet(page);
    await expect(dlg.getByTestId('edit-sheet')).toHaveAttribute('data-variant', 'series-income');
    await expect(dlg.getByText('Spending Money')).toBeVisible();
    await expect(dlg.getByRole('slider', { name: 'Savings percentage' })).toHaveValue('20');
    await dlg.getByRole('button', { name: 'Save 1% more' }).click();
    await dlg.getByRole('button', { name: 'Save', exact: true }).click();
    // A split change applies to the whole series without asking.
    await expect(dlg).toBeHidden();
    expect((await readDb(page)).series.find((s) => s.id === 's-s-salary')).toMatchObject({ savingsPct: 21, amountMinor: 6_000_000 });
  });
});

test.describe('History at scale', () => {
  test('5,500 entries over six years: renders fast and scrolls to the oldest card without long tasks', async ({ page }, info) => {
    test.setTimeout(120_000);
    await boot(page, historyBackup());
    // Let the restore's own follow-up work (snapshot, index) finish first.
    await page.waitForTimeout(1000);
    await page.evaluate(() => {
      const w = window as unknown as { __long: number[] };
      w.__long = [];
      try {
        new PerformanceObserver((l) => {
          for (const e of l.getEntries()) w.__long.push(e.duration);
        }).observe({ type: 'longtask', buffered: false });
      } catch {
        // Not measurable in this browser.
      }
    });
    // Wall time from the tap to the first card on screen (includes loading the chunk).
    const t0 = Date.now();
    const list = await openHistory(page);
    await expect(list.getByRole('heading', { level: 2, name: 'December' })).toBeVisible();
    const firstPaint = Date.now() - t0;
    await page.waitForTimeout(300);
    const longDuringOpen = await page.evaluate(() => (window as unknown as { __long: number[] }).__long.splice(0));
    // (Reading the database back is itself a long task, so it comes after.)
    const ix = buildIndex(await readDb(page));
    const s = historySummaries(ix, 'M', ALL, TODAY);
    expect(s[s.length - 1]?.period.start).toBe('2021-01-01');
    await page.evaluate(() => (window as unknown as { __long: number[] }).__long.splice(0));
    // Scroll to the very bottom in steps, one per frame, as a fling would.
    const scrolled = await page.evaluate(async () => {
      const frames: number[] = [];
      let last = performance.now();
      for (let i = 0; i < 2000; i++) {
        const max = document.documentElement.scrollHeight - innerHeight;
        if (scrollY >= max - 1) break;
        scrollBy(0, 1500);
        await new Promise((r) => requestAnimationFrame(r));
        const now = performance.now();
        frames.push(now - last);
        last = now;
      }
      frames.sort((a, b) => a - b);
      return { frames: frames.length, p95: frames[Math.floor(frames.length * 0.95)] ?? 0, max: frames[frames.length - 1] ?? 0 };
    });
    // The bottom of the oldest card: its first day.
    await expect(list.getByRole('heading', { level: 3, name: 'Fri 1 Jan 2021' })).toBeVisible();
    const longDuringScroll = await page.evaluate(() => (window as unknown as { __long: number[] }).__long.splice(0));

    // D view: about 2,200 cards, back to the first day.
    await page.evaluate(() => scrollTo(0, 0));
    await period(page, 'Day').click();
    await expect(list.getByRole('heading', { level: 2, name: 'Today' })).toBeVisible();
    await page.evaluate(async () => {
      for (let i = 0; i < 4000; i++) {
        const max = document.documentElement.scrollHeight - innerHeight;
        if (scrollY >= max - 1) break;
        scrollBy(0, 2500);
        await new Promise((r) => requestAnimationFrame(r));
      }
    });
    await expect(list.getByRole('heading', { level: 2, name: 'Fri 1 Jan 2021' })).toBeVisible();
    const longDuringD = await page.evaluate(() => (window as unknown as { __long: number[] }).__long.splice(0));
    const rendered = await list.locator('.hi').count();

    const report = {
      project: info.project.name,
      firstPaintMs: Math.round(firstPaint),
      scrollFrames: scrolled.frames,
      frameP95Ms: Math.round(scrolled.p95),
      frameMaxMs: Math.round(scrolled.max),
      longTasksOpen: longDuringOpen.map(Math.round),
      longTasksScrollM: longDuringScroll.map(Math.round),
      longTasksScrollD: longDuringD.map(Math.round),
      renderedItems: rendered,
    };
    info.annotations.push({ type: 'perf', description: JSON.stringify(report) });
    console.log('history perf', JSON.stringify(report));
    // A window, not the whole list, is in the DOM.
    expect(rendered).toBeLessThan(200);
    expect(firstPaint).toBeLessThan(1500);
    // Smoke thresholds. Run alone on a laptop this records no long task at all
    // (see the perf annotation); with every worker busy a CPU-starved frame can
    // pass 50 ms, so the hard limit only catches real stalls, such as building
    // every card at once (hundreds of ms).
    expect(Math.max(0, ...longDuringScroll, ...longDuringD)).toBeLessThan(400);
    expect(Math.max(0, ...longDuringOpen)).toBeLessThan(400);
  });

  test('editing a row deep in the list leaves it where it was on screen', async ({ page }) => {
    test.setTimeout(60_000);
    await boot(page, historyBackup());
    const list = await openHistory(page);
    await page.evaluate(() => scrollTo(0, 60_000));
    await page.waitForTimeout(400);
    const picked = await page.evaluate(() => {
      const mid = innerHeight / 2;
      for (const b of document.querySelectorAll<HTMLElement>('[data-testid="history-list"] button.hrow:not([aria-expanded])')) {
        const r = b.getBoundingClientRect();
        if (r.top > mid - 150 && r.top < mid + 150) {
          return { key: b.closest<HTMLElement>('[data-key]')?.dataset['key'] ?? '', top: r.top, y: scrollY };
        }
      }
      return null;
    });
    expect(picked).not.toBeNull();
    const row = list.locator(`[data-key="${picked!.key}"] button`);
    await row.click();
    await sheet(page).getByLabel('Memo').fill('moved?');
    await sheet(page).getByRole('button', { name: 'Save', exact: true }).click();
    await expect(sheet(page)).toBeHidden();
    await expect(row).toHaveAccessibleName(/note: moved\?$/);
    await page.waitForTimeout(300);
    const after = await row.evaluate((b) => b.getBoundingClientRect().top);
    expect(Math.abs(after - picked!.top)).toBeLessThan(2);
  });

  test('changing grouping deep in the list starts the new list from the newest card', async ({ page }) => {
    await boot(page, historyBackup());
    const list = await openHistory(page);
    await page.evaluate(() => scrollTo(0, 40_000));
    await page.waitForTimeout(300);
    await chooseFilter(page, 'Group by Tag');
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
    await expect(list.getByRole('heading', { level: 2 }).first()).toHaveText('December');
  });

  test('a focused row scrolled out of view keeps focus', async ({ page }) => {
    await boot(page, historyBackup());
    const list = await openHistory(page);
    const first = list.locator('button.hrow:not([aria-expanded])').first();
    await first.focus();
    const name = await first.getAttribute('aria-label');
    await page.evaluate(() => scrollTo(0, 20_000));
    await page.waitForTimeout(400);
    expect(await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))).toBe(name);
  });
});
