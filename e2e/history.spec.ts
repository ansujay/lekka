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
import { serializeBackup } from '../src/core/backup.ts';
import { defaultSettings } from '../src/core/types.ts';
import { collectErrors, nav, restoreFile } from './helpers.ts';
import { historyBackup, NOW, smallBackup, smallDataset, TODAY, TZ } from './history-fixture.ts';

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
 * Waits until the virtualised list has drawn the rows for where the page is
 * scrolled to. Right after a jump the DOM still holds the old window's rows.
 */
async function rowsDrawn(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const list = document.querySelector('[data-testid="history-list"]');
    if (!list) return false;
    const box = list.getBoundingClientRect();
    const from = Math.max(0, box.top);
    const to = Math.min(innerHeight, box.bottom);
    if (to <= from) return true;
    let top = Infinity;
    let bottom = -Infinity;
    for (const el of list.querySelectorAll('[data-key]')) {
      const b = el.getBoundingClientRect();
      top = Math.min(top, b.top);
      bottom = Math.max(bottom, b.bottom);
    }
    return top <= from + 40 && bottom >= to - 40;
  });
}

/**
 * Row labels matching `re` across the whole list. The list is virtualised, so
 * this scrolls through it, collecting what each window renders.
 */
async function collectRows(page: Page, re: RegExp): Promise<string[]> {
  const seen = new Set<string>();
  await page.evaluate(() => scrollTo(0, 0));
  for (let i = 0; i < 200; i++) {
    await rowsDrawn(page);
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

    await chooseFilter(page, 'View Repeating');
    await expect(page.getByTestId('history-filter')).toHaveAttribute('aria-label', 'Filter, View Repeating');
    await page.reload();
    await expect(nav(page)).toBeVisible();
    const again = await openHistory(page);
    await page.getByTestId('history-filter').click();
    await expect(page.getByRole('menuitemradio', { name: 'Group by Tag' })).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByRole('menuitemradio', { name: 'View Repeating' })).toHaveAttribute('aria-checked', 'true');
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

test.describe('History compact bar', () => {
  test('scrolled, the bar names the period on screen, with its year; at the top it says History', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'the compact bar is the phone layout');
    await boot(page, historyBackup({ entries: 600 }));
    await openHistory(page);
    const bar = page.locator('.navbar');
    const barTitle = page.getByTestId('navbar-title');
    // The bar is decoration: its text changes are never read out.
    await expect(bar).toHaveAttribute('aria-hidden', 'true');
    await expect(bar.locator('[aria-live]')).toHaveCount(0);
    await expect(bar).not.toHaveClass(/is-collapsed/);
    await expect(barTitle).toHaveText('History');

    for (const y of [1500, 4000, 9000]) {
      await page.evaluate((top) => scrollTo(0, top), y);
      await expect(bar).toHaveClass(/is-collapsed/);
      // The card under the bar's bottom edge: the list item there carries its
      // card's key ("M:2026-10-01"), whose month and year the bar must show.
      await expect
        .poll(
          () =>
            page.evaluate(() => {
              const edge = document.querySelector<HTMLElement>('.navbar')?.offsetHeight ?? 0;
              const under = [...document.querySelectorAll<HTMLElement>('.hi:not(.hi--ghost)')].find((el) => {
                const r = el.getBoundingClientRect();
                return r.top <= edge && r.bottom > edge;
              });
              const m = /\|M:(\d{4})-(\d{2})-01/.exec(under?.dataset['key'] ?? '');
              const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
              const expected = m ? `${months[Number(m[2]) - 1]} ${m[1]}` : '?';
              const text = document.querySelector('[data-testid="navbar-title"]')?.textContent ?? '';
              return text === expected ? 'ok' : `${expected} / ${text}`;
            }),
          { message: `bar title at ${y}` },
        )
        .toBe('ok');
    }

    await page.evaluate(() => scrollTo(0, 0));
    await expect(bar).not.toHaveClass(/is-collapsed/);
    await expect(barTitle).toHaveText('History');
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
    await dlg.getByRole('button', { name: 'Clear Tag' }).click();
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

  test('an entry says when it was added; a repeating item does not', async ({ page }) => {
    await boot(page, smallBackup());
    const list = await openHistory(page);
    const home = list.getByRole('button', { name: /^Home, repeating monthly/ }).first();
    await home.click();
    await expect(sheet(page).getByTestId('edit-sheet')).toBeVisible();
    await expect(sheet(page).getByTestId('edit-added')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(sheet(page)).toBeHidden();
    await list.getByRole('button', { name: /^Food, ₹280, 14 Dec, note: lunch$/ }).click();
    await expect(sheet(page).getByTestId('edit-added')).toHaveText(/^Added \d{1,2} \w{3,4} \d{4}, \d{1,2}:\d{2} [ap]m$/i);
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

    const ask = page.getByRole('dialog', { name: 'Apply Change' });
    await expect(ask).toBeVisible();
    await expect(ask.getByRole('radio', { name: /From a Date Onward/ })).toBeChecked();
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

    const ask = page.getByRole('dialog', { name: 'Apply Change' });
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
    const ask = page.getByRole('dialog', { name: 'Delete Repeating Item?' });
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
    await page.getByRole('dialog', { name: 'Delete Repeating Item?' }).getByRole('button', { name: 'Delete Repeating Item' }).click();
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
    await dlg.getByLabel('Note', { exact: true }).fill('team lunch');
    await dlg.getByRole('button', { name: 'Close' }).click();
    const ask = page.getByRole('dialog', { name: 'Discard Changes?' });
    await expect(ask).toBeVisible();
    await ask.getByRole('button', { name: 'Keep Editing' }).click();
    await expect(ask).toBeHidden();
    await expect(dlg.getByLabel('Note', { exact: true })).toHaveValue('team lunch');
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
    await expect(page.getByRole('dialog', { name: 'Discard Changes?' })).toBeHidden();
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

  test('a series deleted in another tab while "Apply Change" is open: both sheets close and nothing is written', async ({ page, context }) => {
    await boot(page, smallBackup());
    const list = await openHistory(page);
    await list.getByRole('button', { name: /^Home, repeating monthly, ₹20,000, 5 Dec, note: Rent$/ }).click();
    const dlg = sheet(page);
    await dlg.getByTestId('edit-amount').fill('22000');
    await dlg.getByRole('button', { name: 'Save', exact: true }).click();
    const ask = page.getByRole('dialog', { name: 'Apply Change' });
    await expect(ask).toBeVisible();

    // The same app in a second tab deletes the series.
    const other = await context.newPage();
    await other.clock.install({ time: NOW });
    await other.goto('/lekka/');
    const otherList = await openHistory(other);
    await otherList.getByRole('button', { name: /^Home, repeating monthly, ₹20,000, 5 Dec, note: Rent$/ }).click();
    await sheet(other).getByRole('button', { name: 'Delete Repeating Item' }).click();
    await other.getByRole('dialog', { name: 'Delete Repeating Item?' }).getByRole('button', { name: 'Delete Repeating Item' }).click();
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

  test('a series that starts today is edited whole, without the "Apply Change" question', async ({ page }) => {
    await boot(page, smallBackup());
    // Move the rent's start to today, then change its amount: no occurrence lies before today.
    const list = await openHistory(page);
    await list.getByRole('button', { name: /^Home, repeating monthly, ₹20,000, 5 Dec, note: Rent$/ }).click();
    const dlg = sheet(page);
    await dlg.getByLabel('Start Date').fill(TODAY);
    await dlg.getByTestId('edit-amount').fill('21000');
    await dlg.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(dlg).toBeHidden();
    await expect(page.getByRole('dialog', { name: 'Apply Change' })).toBeHidden();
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
    await expect(dlg.getByRole('slider', { name: 'Savings Percentage' })).toHaveValue('20');
    await dlg.getByRole('button', { name: 'Save 1% More' }).click();
    await dlg.getByRole('button', { name: 'Save', exact: true }).click();
    // A split change applies to the whole series without asking.
    await expect(dlg).toBeHidden();
    expect((await readDb(page)).series.find((s) => s.id === 's-s-salary')).toMatchObject({ savingsPct: 21, amountMinor: 6_000_000 });
  });
});

/** smallDataset with one tag renamed to a long single word, and a big amount on it today. */
function longNameBackup(): string {
  const d = smallDataset();
  const tags = d.tags.map((t) => (t.id === 'seed-expense-groceries' ? { ...t, name: 'Pneumonoultramicroscopic' } : t));
  const at = Date.UTC(2026, 11, 23, 8);
  const entries = [
    ...d.entries,
    {
      id: 's-e-big',
      kind: 'expense' as const,
      tagId: 'seed-expense-groceries',
      amountMinor: 123_456_700,
      date: TODAY,
      createdAt: at,
      updatedAt: at,
      memo: 'a memo long enough that it has to be cut with an ellipsis at large text sizes',
    },
  ];
  return serializeBackup({ ...d, tags, entries }, defaultSettings('synthetic-device'), NOW);
}

async function textSize(page: Page, pct: number): Promise<void> {
  await page.evaluate((v) => {
    document.documentElement.style.fontSize = `${v}%`;
  }, pct);
}

/** Every named element is one line (no word broken) and its amount sits fully inside its row. */
async function expectRowsIntact(scope: Locator, nameSel: string, amountSel: string): Promise<void> {
  await expect(scope.locator(nameSel).first()).toBeVisible();
  const bad = await scope.evaluate(
    (root, [n, a]) => {
      const out: string[] = [];
      for (const name of Array.from(root.querySelectorAll<HTMLElement>(n!))) {
        const cs = getComputedStyle(name);
        const lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.3;
        const oneLine = name.getBoundingClientRect().height <= lh * 1.5;
        const ellipsis = cs.textOverflow === 'ellipsis' && cs.whiteSpace === 'nowrap';
        if (!oneLine && !ellipsis) out.push(`name wraps: ${name.textContent}`);
        if (!ellipsis && name.scrollWidth > name.clientWidth + 1) out.push(`name overflows: ${name.textContent}`);
        const row = name.closest<HTMLElement>('button, [role="listitem"], .today-row') ?? name;
        const amount = row.querySelector<HTMLElement>(a!);
        if (amount) {
          const ar = amount.getBoundingClientRect();
          const rr = row.getBoundingClientRect();
          if (ar.right > rr.right + 0.5 || ar.left < rr.left - 0.5) out.push(`amount outside row: ${amount.textContent}`);
          if (amount.scrollWidth > amount.clientWidth + 1) out.push(`amount clipped: ${amount.textContent}`);
        }
      }
      return out;
    },
    [nameSel, amountSel],
  );
  expect(bad).toEqual([]);
}

test.describe('History at large text sizes (C1)', () => {
  for (const pct of [150, 200]) {
    test(`${pct}%: tag names stay whole words with an ellipsis and the amount stacks under the name`, async ({ page }, info) => {
      await boot(page, longNameBackup());
      await textSize(page, pct);
      const list = await openHistory(page);
      await expect(list.getByRole('heading', { level: 2, name: 'December' })).toBeVisible();
      const long = list.getByRole('button', { name: /^Pneumonoultramicroscopic, ₹12,34,567/ });
      await expect(long).toBeVisible();
      await expectRowsIntact(list, '.hrow__name', '.hrow__amount');
      const geo = await long.evaluate((b) => {
        const n = b.querySelector('.hrow__name')!.getBoundingClientRect();
        const a = b.querySelector('.hrow__amount')!.getBoundingClientRect();
        return { nameBottom: n.bottom, amountTop: a.top, nameRight: n.right, amountLeft: a.left };
      });
      // Narrow (phone): the amount starts below the name, not beside it. On the
      // wide layout the row is wide enough in rem terms to stay in one line.
      if (info.project.use.isMobile) expect(geo.amountTop).toBeGreaterThanOrEqual(geo.nameBottom - 1);
      else expect(geo.amountLeft).toBeGreaterThanOrEqual(geo.nameRight);
      await page.screenshot({ path: `test-results/hist-${pct}-${info.project.name}.png` });
      // The virtualiser measured the stacked rows: the list is as tall as its rows (no overlap).
      const overlap = await list.evaluate((l) => {
        const items = Array.from(l.querySelectorAll<HTMLElement>('.hi')).map((e) => e.getBoundingClientRect());
        items.sort((x, y) => x.top - y.top);
        return items.slice(1).filter((r, i) => r.top < items[i]!.bottom - 1.5).length;
      });
      expect(overlap).toBe(0);
    });
  }

  test('200% D view with a Repeating group open: no clipping, no overlap', async ({ page }) => {
    await boot(page, longNameBackup());
    await textSize(page, 200);
    const list = await openHistory(page);
    await period(page, 'Day').click();
    await expect(list.getByTestId('repeating-group').first()).toBeVisible();
    await list.getByTestId('repeating-group').first().click();
    await expectRowsIntact(list, '.hrow__name', '.hrow__amount, .hrow__totals');
    // The group expands with an animation: wait for the rows to come to rest
    // (however long that takes on this browser) rather than for a fixed time.
    const overlap = () =>
      list.evaluate((l) => {
        const items = Array.from(l.querySelectorAll<HTMLElement>('.hi')).map((e) => e.getBoundingClientRect());
        items.sort((x, y) => x.top - y.top);
        return items.slice(1).map((r, i) => [Math.round(r.top), Math.round(items[i]!.bottom)]).filter(([t, b]) => t! < b! - 1.5);
      });
    await expect.poll(overlap).toEqual([]);
  });

  test('wide: Today rows at 200% keep names whole', async ({ page }, info) => {
    test.skip(info.project.name !== 'chromium', 'Today list is a wide-screen feature');
    await boot(page, longNameBackup());
    await textSize(page, 200);
    await expect(nav(page)).toBeVisible();
    const today = page.getByTestId('today-list');
    await expect(today).toBeVisible();
    await expectRowsIntact(today, '.today-row__name', '.today-row__amount');
  });
});

test.describe('History search', () => {
  test('field is at least 44 px tall (C2)', async ({ page }) => {
    await boot(page, smallBackup());
    await openHistory(page);
    const box = await page.getByTestId('history-search').boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(44);
  });

  test('"/" and Cmd/Ctrl+F focus it; not while typing in a field; Escape clears (C5)', async ({ page }) => {
    await boot(page, smallBackup());
    await openHistory(page);
    const search = page.getByTestId('history-search');
    await expect(search).not.toBeFocused();
    await page.keyboard.press('/');
    await expect(search).toBeFocused();
    // The slash itself is not typed into the field.
    await expect(search).toHaveValue('');
    await page.keyboard.type('a/b');
    await expect(search).toHaveValue('a/b');
    await page.keyboard.press('Escape');
    await expect(search).toHaveValue('');
    await search.evaluate((e) => (e as HTMLInputElement).blur());
    await expect(search).not.toBeFocused();
    await page.keyboard.press('ControlOrMeta+f');
    await expect(search).toBeFocused();
    // Focus is in a text field: the shortcut leaves the keystroke alone.
    const prevented = await page.evaluate(() => {
      const e = new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true, cancelable: true });
      document.activeElement?.dispatchEvent(e);
      return e.defaultPrevented;
    });
    expect(prevented).toBe(false);
  });

  test('the shortcut does nothing on another tab', async ({ page }) => {
    await boot(page, smallBackup());
    await nav(page).getByRole('button', { name: 'Insights' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Insights' })).toBeVisible();
    const prevented = await page.evaluate(() => {
      const e = new KeyboardEvent('keydown', { key: '/', bubbles: true, cancelable: true });
      document.body.dispatchEvent(e);
      return e.defaultPrevented;
    });
    expect(prevented).toBe(false);
  });
});

test.describe('History at scale', () => {
  // Timing tests: one at a time, so a neighbour's CPU burst does not land in a frame.
  test.describe.configure({ mode: 'serial' });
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
    // Scroll to the very bottom in steps, one per frame, as a fling would. Two
    // passes (down, back up, down again); the verdicts use the median of the
    // two so one burst of load from a neighbouring worker cannot fail the run.
    const pass = () =>
      page.evaluate(async () => {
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
        const long = (window as unknown as { __long: number[] }).__long.splice(0);
        return {
          frames: frames.length,
          p95: frames[Math.floor(frames.length * 0.95)] ?? 0,
          max: frames[frames.length - 1] ?? 0,
          long,
        };
      });
    const frameLimit = process.env['CI'] ? 100 : 50;
    const longLimit = process.env['CI'] ? 300 : 150;
    const median = (xs: number[]) => {
      const v = [...xs].sort((a, b) => a - b);
      return v.length % 2 ? (v[(v.length - 1) / 2] ?? 0) : ((v[v.length / 2 - 1] ?? 0) + (v[v.length / 2] ?? 0)) / 2;
    };
    const passes: Awaited<ReturnType<typeof pass>>[] = [];
    const ok = () => median(passes.map((x) => x.p95)) < frameLimit && median(passes.map((x) => Math.max(0, ...x.long))) < longLimit;
    // Two passes; on a busy host a verdict that fails gets two more before it stands.
    for (let i = 0; i < 4 && (i < 2 || !ok()); i++) {
      if (i > 0) {
        await page.evaluate(() => scrollTo(0, 0));
        await expect(list.getByRole('heading', { level: 2, name: 'December' })).toBeVisible();
        await page.waitForTimeout(300);
        await page.evaluate(() => (window as unknown as { __long: number[] }).__long.splice(0));
      }
      passes.push(await pass());
    }
    const scrolled = {
      frames: passes[0]?.frames ?? 0,
      p95: median(passes.map((x) => x.p95)),
      max: median(passes.map((x) => x.max)),
    };
    const longDuringScroll = passes.map((x) => Math.max(0, ...x.long));
    await expect(list.getByRole('heading', { level: 3, name: 'Fri 1 Jan 2021' })).toBeVisible();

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
      frameP95Passes: passes.map((x) => Math.round(x.p95)),
      longTasksScrollD: longDuringD.map(Math.round),
      renderedItems: rendered,
    };
    info.annotations.push({ type: 'perf', description: JSON.stringify(report) });
    console.log('history perf', JSON.stringify(report));
    // A window, not the whole list, is in the DOM.
    expect(rendered).toBeLessThan(200);
    expect(firstPaint).toBeLessThan(1500);
    // C4: a fling stays smooth. Alone on a laptop the run records p95 about
    // 20 ms and no long task (see the perf annotation); CI hosts are shared and
    // slower, so they get twice the frame budget.
    expect(scrolled.p95).toBeLessThan(frameLimit);
    // Long tasks: the median of the passes' worst. Opening (chunk load) and the
    // D view (a 2,500 px jump per frame, one-off) get twice the room.
    expect(median(longDuringScroll)).toBeLessThan(longLimit);
    expect(Math.max(0, ...longDuringD)).toBeLessThan(longLimit * 2);
    expect(Math.max(0, ...longDuringOpen)).toBeLessThan(longLimit * 2);
  });

  test('editing a row deep in the list leaves it where it was on screen', async ({ page }) => {
    test.setTimeout(60_000);
    await boot(page, historyBackup());
    const list = await openHistory(page);
    await page.evaluate(() => scrollTo(0, 60_000));
    // Wait for the list to settle before picking a row. Two samples in a row
    // are not enough: the list was seen to re-lay out about 350 ms after the
    // jump (later on a loaded machine), and a pick in that window measures a
    // row that then moves. So: the rendered rows must hold still for 600 ms.
    const layout = () =>
      page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>('[data-testid="history-list"] [data-key]')]
          .map((el) => `${el.dataset['key']}@${Math.round(el.getBoundingClientRect().top)}`)
          .join('|'),
      );
    let seen = await layout();
    let still = Date.now();
    for (const end = Date.now() + 15_000; Date.now() < end && Date.now() - still < 600; ) {
      await page.waitForTimeout(100);
      const now = await layout();
      if (now !== seen) [seen, still] = [now, Date.now()];
    }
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
    if (!picked) throw new Error('no row near the middle of the screen');
    const row = list.locator(`[data-key="${picked.key}"] button`);
    await row.click();
    await sheet(page).getByLabel('Note', { exact: true }).fill('moved?');
    await sheet(page).getByRole('button', { name: 'Save', exact: true }).click();
    await expect(sheet(page)).toBeHidden();
    await expect(row).toHaveAccessibleName(/note: moved\?$/);
    // The sheet's exit and the row's re-measure take a few frames: the row must
    // come to rest where it was.
    await expect.poll(async () => Math.abs((await row.evaluate((b) => b.getBoundingClientRect().top)) - picked.top)).toBeLessThan(2);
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
