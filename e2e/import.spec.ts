// Import and review (BRIEF §9, §11): from first run, pick the synthetic
// Nudget export pair, review, edit, confirm, and check the figures against
// the file. Expected values come from the core module run here in Node and
// from an independent sum of the fixture rows; no real data.
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { generateNudgetFixture } from '../scripts/gen-nudget-fixture.mjs';
import { figuresForPeriod } from '../src/core/figures.ts';
import { planNudgetImport, type ImportReview } from '../src/core/import/index.ts';
import { buildIndex } from '../src/core/index-data.ts';
import { formatMoney, rescaleAmount } from '../src/core/money.ts';
import { periodContaining } from '../src/core/periods.ts';
import type { Dataset, Entry, LocalDate, Series, Tag } from '../src/core/types.ts';
import { moneyExact, rupeesText } from '../src/features/import/importView.ts';
import { seedTags } from '../src/core/tags.ts';
import { collectErrors, nav, openData, openSettings, startFresh, watchCsp } from './helpers.ts';

const TZ = 'Asia/Kolkata';
/** Chromium lists this zone as Asia/Calcutta; the screen shows its current name. */
const KOLKATA = /Asia \/ Kolkata/;
/** 2026-04-18 12:00 in Asia/Kolkata: the fixture's newest month is the current one. */
const NOW = Date.UTC(2026, 3, 18, 6, 30);
const TODAY = '2026-04-18' as LocalDate;

const FIX = new URL('../tests/fixtures/nudget/', import.meta.url);
const EXPENSES = readFileSync(new URL('expenses.csv', FIX), 'utf8');
const INCOMES = readFileSync(new URL('incomes.csv', FIX), 'utf8');

test.use({ timezoneId: TZ });

const dataLines = (t: string): number => t.split(/\r?\n/).filter((l) => l.trim() !== '').length - 1;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthLabel = (d: string): string => `${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;

function plan(files: string[], tz = TZ): ImportReview {
  return planNudgetImport(files, { tz, existingTags: [], today: TODAY, months: 6 });
}

/** The file's own sum for a local month, worked independently of the importer (fixed +05:30 zone). */
function fileSum(text: string, month: string): number {
  let paise = 0;
  for (const line of text.replace(/^\uFEFF/, '').split(/\r?\n/).slice(1)) {
    const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2}) \+0000,([^,]+),/.exec(line);
    if (!m) continue;
    const t = Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!, +m[6]!) + 330 * 60_000;
    if (new Date(t).toISOString().slice(0, 7) !== month) continue;
    const [int, frac = ''] = m[7]!.split('.');
    paise += Number(int) * 100 + Math.round(Number(`0.${frac || '0'}`) * 100);
  }
  return paise;
}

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

async function openImportFromFirstRun(page: Page): Promise<void> {
  await page.clock.install({ time: NOW });
  await page.goto('/lekka/');
  await expect(page.getByRole('heading', { level: 1, name: 'Welcome to Lekka' })).toBeVisible();
  await page.getByRole('button', { name: /Import from Nudget/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Import from Nudget' })).toBeVisible();
}

async function pickFiles(page: Page, files: { name: string; text: string }[]): Promise<void> {
  await page.getByTestId('import-files').setInputFiles(
    files.map((f) => ({ name: f.name, mimeType: 'text/csv', buffer: Buffer.from(f.text, 'utf8') })),
  );
}

const shot = (page: Page, name: string, fullPage = false) =>
  process.env['P7_SHOTS'] ? page.screenshot({ path: `${process.env['P7_SHOTS']}/${name}.png`, fullPage }) : Promise.resolve();

test('import and review: pick, edit, confirm, figures match the file; a repeat is refused', async ({ page }, info) => {
  test.setTimeout(60_000);
  const errors = collectErrors(page);
  const csp = await watchCsp(page);
  const mobile = info.project.name.includes('mobile');
  await openImportFromFirstRun(page);
  // Incomes first: the order does not matter.
  await pickFiles(page, [
    { name: 'incomes.csv', text: INCOMES },
    { name: 'expenses.csv', text: EXPENSES },
  ]);
  const files = page.getByRole('list', { name: 'Chosen Files' });
  await expect(files.getByRole('listitem')).toHaveText([
    new RegExp(`expenses\\.csv.*Expenses · ${dataLines(EXPENSES)} rows`),
    new RegExp(`incomes\\.csv.*Incomes · ${dataLines(INCOMES)} rows`),
  ]);
  await expect(page.getByTestId('import-zone')).toContainText(KOLKATA);
  await expect(page.getByTestId('import-zone')).toContainText('UTC+05:30');
  const review = page.getByRole('button', { name: 'Review Import' });
  await expect(review).toBeEnabled();
  if (!mobile) await shot(page, 'file-pick');
  else await shot(page, 'file-pick-phone');
  await review.click();
  await expect(page.getByRole('heading', { level: 1, name: 'Review Import' })).toBeVisible();

  // Counts, warnings and the series list match the core's own review.
  const expected = plan([EXPENSES, INCOMES]);
  const counts = page.getByTestId('import-counts');
  await expect(counts).toContainText(`Entries${expected.counts.entries}`);
  await expect(counts).toContainText(`Repeating${expected.counts.series}${expected.counts.activeSeries} running`);
  await expect(counts).toContainText(`${monthLabel(expected.firstDate!)} – ${monthLabel(expected.lastDate!)}`);
  await expect(page.getByTestId('import-flagged')).toContainText(`${expected.flagged.length} entries to check`);
  await expect(page.getByTestId('import-tz-warning')).toHaveCount(0);
  await expect(page.getByTestId('import-skipped')).toHaveCount(0);
  const running = page.getByRole('list', { name: 'Repeating Items Still Running' });
  await expect(running.getByTestId('import-series')).toHaveCount(expected.counts.activeSeries);
  await shot(page, mobile ? 'review-top-phone' : 'review-top');

  // A spread item, pre-filled yearly, changed to quarterly: the amount rescales.
  const spread = expected.series.find((s) => s.spread && s.memo === 'Streaming');
  if (!spread) throw new Error('fixture has no spread series');
  const quarterly = rescaleAmount(spread.monthlyAmountMinor, 'monthly', 'quarterly');
  const row = running.getByTestId('import-series').filter({ hasText: 'Streaming' });
  await expect(row.getByTestId('import-series-amount')).toHaveText('₹499');
  await row.getByRole('button', { name: /Streaming/ }).click();
  await row.getByLabel('Repeats').selectOption('quarterly');
  await expect(row.getByTestId('import-series-amount')).toHaveText(moneyExact(quarterly, '₹'));
  await expect(row.getByLabel(/^Amount/)).toHaveValue(rupeesText(quarterly));
  await shot(page, mobile ? 'series-phone' : 'series-list');

  // A savings split on the running income series.
  const salary = running.getByTestId('import-series').filter({ hasText: 'Monthly pay' });
  await salary.getByRole('button', { name: /Salary/ }).click();
  await salary.getByRole('button', { name: 'Set Savings Split' }).click();
  await salary.getByLabel('Savings (%)').fill('20');
  await salary.getByLabel('Savings (%)').press('Enter');
  await expect(salary).toContainText('20% saved');

  // Monthly Totals: Lekka's figure next to the file's, ✓ on every row.
  const months = page.getByTestId('import-months');
  await expect(months.locator('tbody tr')).toHaveCount(6);
  await expect(months.locator('td[data-ok="true"]')).toHaveCount(12);
  await expect(months.getByLabel('matches')).toHaveCount(12);
  await months.scrollIntoViewIfNeeded();
  await shot(page, mobile ? 'monthly-totals-phone' : 'monthly-totals');

  await page.getByTestId('import-confirm').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Import Complete' })).toBeVisible();
  await expect(page.getByTestId('import-done')).toContainText(`Imported ${expected.counts.entries} entries`);
  await shot(page, mobile ? 'done-phone' : 'done');
  await page.getByRole('button', { name: 'Go to Transactions' }).click();
  await expect(nav(page)).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: 'Transactions' })).toBeAttached();

  // Stored as reviewed: the edits were kept.
  const ds = await readDb(page);
  expect(ds.entries).toHaveLength(expected.counts.entries);
  expect(ds.series).toHaveLength(expected.counts.series);
  expect(ds.series.find((s) => s.id === spread.id)).toMatchObject({ frequency: 'quarterly', amountMinor: quarterly });
  expect(ds.series.find((s) => s.memo === 'Monthly pay')?.savingsPct).toBe(20);

  // History, March 2026: the screen shows the stored figures, and they match the file within ₹1.
  await nav(page).getByRole('button', { name: 'History' }).click();
  const list = page.getByTestId('history-list');
  await expect(list).toBeVisible();
  await page.getByRole('radiogroup', { name: 'Period' }).getByRole('radio', { name: 'Month' }).click();
  const march = periodContaining('M', '2026-03-15' as LocalDate);
  const f = figuresForPeriod(buildIndex(ds), march);
  const fileSpending = fileSum(EXPENSES, '2026-03');
  const fileIncome = fileSum(INCOMES, '2026-03');
  expect(Math.abs(f.spending - fileSpending)).toBeLessThanOrEqual(100);
  expect(Math.abs(f.income - fileIncome)).toBeLessThanOrEqual(100);
  const head = list.locator('.hcard-head').filter({ has: page.getByRole('heading', { level: 2, name: 'March', exact: true }) });
  await head.scrollIntoViewIfNeeded();
  await expect(head.locator('.hcard-head__totals')).toHaveText(
    `+${formatMoney(f.income, '₹')}−${formatMoney(f.spending, '₹')}`,
  );

  // A pre-import snapshot is listed in Settings.
  await openSettings(page);
  await page.getByRole('button', { name: /^Snapshots/ }).click();
  await expect(page.getByRole('list', { name: 'Snapshots' }).getByText('Before Import')).toBeVisible();
  await page.getByRole('button', { name: 'Back to Settings' }).click();
  await expect(page.getByRole('region', { name: 'Snapshots' })).toHaveCount(0);

  // A second import is not offered: restore the pre-import snapshot instead.
  await openData(page);
  await page.getByRole('button', { name: 'Import from Nudget' }).click();
  await expect(page.getByTestId('import-prior')).toContainText('Already Imported');
  await expect(page.getByTestId('import-files')).toHaveCount(0);
  await page.getByRole('button', { name: 'Restore the Pre-Import Snapshot' }).click();
  const dialog = page.getByRole('dialog', { name: 'Restore Snapshot' });
  await dialog.getByRole('button', { name: 'Restore Snapshot' }).click();
  await expect(dialog).toBeHidden();
  // The import is gone; the file picker is offered again. Cancel goes back to first run (nothing on the device).
  await expect(page.getByRole('button', { name: /Choose Files/ })).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Welcome to Lekka' })).toBeVisible();
  expect((await readDb(page)).entries).toHaveLength(0);

  expect(await csp()).toEqual([]);
  expect(errors).toEqual([]);
});

test('a wrong time zone is warned about, blocks Import until acknowledged, and one tap fixes it', async ({ page }, info) => {
  const errors = collectErrors(page);
  await openImportFromFirstRun(page);
  await pickFiles(page, [{ name: 'expenses.csv', text: EXPENSES }]);
  await page.getByTestId('import-zone').click();
  const sheet = page.getByRole('dialog', { name: 'Time Zone' });
  // The zone is found by its current name even where the browser lists it as Asia/Calcutta.
  await sheet.getByRole('searchbox', { name: 'Search Time Zones' }).fill('kolkata');
  await expect(sheet.getByRole('list', { name: 'Time Zones' }).getByRole('button')).toHaveText([/Asia \/ Kolkata/]);
  await sheet.getByRole('searchbox', { name: 'Search Time Zones' }).fill('new york');
  await sheet.getByRole('button', { name: /America \/ New York/ }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByTestId('import-zone')).toContainText('America / New York');
  await page.getByRole('button', { name: 'Review Import' }).click();

  const warning = page.getByTestId('import-tz-warning');
  await expect(warning).toContainText('The time zone looks wrong');
  await expect(warning).toContainText('UTC+05:30');
  const confirm = page.getByTestId('import-confirm');
  await expect(confirm).toBeDisabled();
  if (process.env['P7_SHOTS']) {
    const tag = info.project.name.includes('mobile') ? '-phone' : '';
    await shot(page, `review-warnings${tag}`);
    await page.emulateMedia({ colorScheme: 'dark' });
    await shot(page, `review-warnings-dark${tag}`);
    await page.emulateMedia({ colorScheme: 'light' });
  }
  await page.getByLabel(/Import in America \/ New York Anyway/).check();
  await expect(confirm).toBeEnabled();

  // The suggested zone re-reads the files: the warning goes and series are found.
  await warning.getByRole('button', { name: 'Use Asia / Kolkata' }).click();
  await expect(page.getByTestId('import-tz-warning')).toHaveCount(0);
  await expect(page.getByTestId('import-zone')).toContainText(KOLKATA);
  const expected = plan([EXPENSES]);
  await expect(page.getByTestId('import-counts')).toContainText(`Repeating${expected.counts.series}`);
  await expect(confirm).toBeEnabled();
  expect(errors).toEqual([]);
});

test('skipped lines are shown above the totals, negative amounts by name', async ({ page }) => {
  await openImportFromFirstRun(page);
  const bad = `${EXPENSES.trimEnd()}\n2026-03-05 10:00:00 +0000,-120.50,Fun ,Refund\n2026-03-06 10:00:00 +0000,abc,Fun ,Typo\n`;
  await pickFiles(page, [{ name: 'expenses.csv', text: bad }, { name: 'incomes.csv', text: INCOMES }]);
  await page.getByRole('button', { name: 'Review Import' }).click();
  const skipped = page.getByTestId('import-skipped');
  await expect(skipped).toContainText('2 lines will not be imported');
  await expect(skipped).toContainText('-120.50');
  await skipped.getByText('Show the Lines').click();
  await expect(skipped).toContainText(`expenses file, line ${EXPENSES.trimEnd().split('\n').length + 1}`);
  // Above the monthly totals.
  const a = await skipped.boundingBox();
  const b = await page.getByTestId('import-months').boundingBox();
  expect(a && b && a.y < b.y).toBe(true);
});

test('Start Fresh, add an expense, then import: seed tags are matched, the data is merged, totals add up', async ({ page }) => {
  test.setTimeout(60_000);
  const errors = collectErrors(page);
  await page.clock.install({ time: NOW });
  await page.goto('/lekka/');
  await startFresh(page);
  const addExpense = async (digits: string, tag: string): Promise<void> => {
    for (const c of digits) await page.getByTestId(`key-${c}`).click();
    await page.getByTestId('chips').getByRole('button', { name: new RegExp(`^${tag}, `) }).click();
    await expect(page.getByTestId('entry-status')).toContainText(`Saved ₹${digits}`);
  };
  await addExpense('280', 'Food');

  await openSettings(page);
  await openData(page);
  await page.getByRole('button', { name: 'Import from Nudget' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Import from Nudget' })).toBeVisible();
  await pickFiles(page, [
    { name: 'expenses.csv', text: EXPENSES },
    { name: 'incomes.csv', text: INCOMES },
  ]);
  await page.getByRole('button', { name: 'Review Import' }).click();

  // Planned against the seed tags: the file's "Food" is the app's Food, not a second one.
  const seeds = seedTags();
  const expected = planNudgetImport([EXPENSES, INCOMES], { tz: TZ, existingTags: seeds, today: TODAY, months: 6 });
  const created = expected.tags.filter((t) => !t.existing);
  const matched = expected.tags.filter((t) => t.existing);
  expect(matched.length).toBeGreaterThan(0);
  expect(created.length).toBeGreaterThan(0);
  await expect(page.getByTestId('import-counts')).toContainText(`Tags${expected.counts.tags}${created.length} new`);
  await expect(page.getByTestId('import-new-tags').getByRole('listitem')).toHaveCount(created.length);
  const matches = page.getByRole('list', { name: 'Tags That Match Existing Ones' });
  await expect(matches.getByRole('listitem')).toHaveCount(matched.length);
  await expect(matches.getByRole('listitem').filter({ hasText: 'Food' })).toContainText('matches existing');
  // The totals shown are the import's alone, and every month of the files agrees.
  await expect(page.getByTestId('import-months-all')).toHaveAttribute('data-off', '0');

  // A typed amount counts even when the field still has focus as Import is
  // pressed (iOS keeps focus on a text field when a button is tapped): an
  // unusable one stops the import, a good one is what gets written.
  const running = page.getByRole('list', { name: 'Repeating Items Still Running' });
  const item = running.getByTestId('import-series').filter({ hasText: 'Broadband' });
  await item.getByRole('button', { name: /Broadband/ }).click();
  const amount = item.getByLabel(/^Amount/);
  const pressImport = () => page.getByTestId('import-confirm').evaluate((b: HTMLButtonElement) => b.click());
  await amount.fill('abc');
  await pressImport();
  await expect(page.getByText('Correct it, then import.')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: 'Review Import' })).toBeVisible();
  expect((await readDb(page)).entries).toHaveLength(1);
  await amount.fill('2150');
  await expect(amount).toBeFocused();
  await pressImport();
  await expect(page.getByRole('heading', { level: 1, name: 'Import Complete' })).toBeVisible();
  await expect(page.getByTestId('import-done')).toContainText(`${created.length} new tags`);
  await page.getByRole('button', { name: 'Go to Transactions' }).click();

  // Merged: the entry made by hand is still there, next to everything imported.
  const ds = await readDb(page);
  expect(ds.entries).toHaveLength(expected.counts.entries + 1);
  expect(ds.series).toHaveLength(expected.counts.series);
  expect(ds.series.find((x) => x.memo === 'Broadband' && x.endDate === undefined)?.amountMinor).toBe(215000);
  expect(ds.tags).toHaveLength(seeds.length + created.length);
  const names = ds.tags.filter((t) => t.deletedAt === undefined).map((t) => `${t.kind}:${t.name.toLowerCase()}`);
  expect(new Set(names).size).toBe(names.length);
  const tagIds = new Set(ds.tags.map((t) => t.id));
  for (const r of [...ds.entries, ...ds.series]) expect(tagIds.has(r.tagId)).toBe(true);
  const foodRows = EXPENSES.split(/\r?\n/).filter((l) => /^\d{4}-[^,]+,[^,]+,Food\s*,/.test(l)).length;
  const food = ds.entries.filter((e) => e.tagId === 'seed-expense-food').length + ds.series.filter((x) => x.tagId === 'seed-expense-food').length;
  expect(foodRows).toBeGreaterThan(0);
  expect(food).toBeGreaterThan(1);

  // Totals for a past month are the file's (within ₹1); the current month is the file's plus the ₹280 and the changed item.
  const fig = (d: Dataset, day: string) => figuresForPeriod(buildIndex(d), periodContaining('M', day as LocalDate));
  const march = fig(ds, '2026-03-15');
  expect(Math.abs(march.spending - (fileSum(EXPENSES, '2026-03') + 15000))).toBeLessThanOrEqual(100);
  expect(Math.abs(march.income - fileSum(INCOMES, '2026-03'))).toBeLessThanOrEqual(100);
  const april = fig(ds, TODAY);
  const mine = ds.entries.filter((e) => !expected.entries.some((x) => x.id === e.id));
  expect(mine).toHaveLength(1);
  expect(april.spending - fig({ ...ds, entries: ds.entries.filter((e) => e !== mine[0]) }, TODAY).spending).toBeCloseTo(28000, 3);
  await nav(page).getByRole('button', { name: 'History' }).click();
  const list = page.getByTestId('history-list');
  await page.getByRole('radiogroup', { name: 'Period' }).getByRole('radio', { name: 'Month' }).click();
  const head = list.locator('.hcard-head').filter({ has: page.getByRole('heading', { level: 2, name: 'March', exact: true }) });
  await head.scrollIntoViewIfNeeded();
  await expect(head.locator('.hcard-head__totals')).toHaveText(`+${formatMoney(march.income, '₹')}−${formatMoney(march.spending, '₹')}`);

  // Something entered after the import: undoing the import says it will go too.
  await nav(page).getByRole('button', { name: 'Transactions' }).click();
  await addExpense('90', 'Food');
  // The import was opened from Manage Data, and Settings keeps its place.
  await nav(page).getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByRole('region', { name: 'Manage Data' })).toBeVisible();
  await page.getByRole('button', { name: 'Import from Nudget' }).click();
  await expect(page.getByTestId('import-prior')).toContainText('Already Imported');
  await expect(page.getByText('1 item added since would be removed')).toBeVisible();
  await page.getByRole('button', { name: 'Restore the Pre-Import Snapshot' }).click();
  const dialog = page.getByRole('dialog', { name: 'Restore Snapshot' });
  await expect(dialog.getByTestId('import-restore-loss')).toContainText('This also removes 1 entry you added after the import');
  await dialog.getByRole('button', { name: 'Restore Snapshot' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: /Choose Files/ })).toBeVisible();
  // Back to exactly what was there before the import: the seed tags and the first entry.
  const back = await readDb(page);
  expect(back.entries.map((e) => e.amountMinor)).toEqual([28000]);
  expect(back.series).toHaveLength(0);
  expect(back.tags).toHaveLength(seeds.length);
  expect(errors).toEqual([]);
});

test('perf: a 5,500-row export plans off the main thread, quickly', async ({ page }, info) => {
  test.skip(info.project.name !== 'chromium', 'one measurement is enough');
  const gen = generateNudgetFixture({ rows: 5500, seed: 7, tzOffsetMinutes: 330 });
  await openImportFromFirstRun(page);
  const t0 = Date.now();
  await pickFiles(page, [
    { name: 'expenses.csv', text: gen.expenses },
    { name: 'incomes.csv', text: gen.incomes },
  ]);
  await expect(page.getByRole('button', { name: 'Review Import' })).toBeEnabled({ timeout: 10_000 });
  const wall = Date.now() - t0;
  await page.getByRole('button', { name: 'Review Import' }).click();
  const root = page.locator('.import-review');
  const ms = Number(await root.getAttribute('data-plan-ms'));
  const where = await root.getAttribute('data-plan-where');
  console.log(`[perf] planNudgetImport ${gen.rowCount} rows: ${ms} ms in ${where}; pick → reviewable ${wall} ms`);
  expect(where).toBe('worker');
  expect(ms).toBeLessThan(1000);
});
