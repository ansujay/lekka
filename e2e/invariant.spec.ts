// The Phase 5–6 gate invariant, read off the rendered screens (BRIEF §6.3,
// §7.3, §7.4): for each of the six period types,
//
//   History card header = Insights cards = Transactions header (M),
//
// in both groupings and all three views, for the current period and the two
// before it, and the rows History lists add up to the card header. Every
// figure compared here is text parsed from the page; core (run in Node on the
// records read back from IndexedDB) is used only to know which cards to
// expect. src/features/history/invariant.test.ts sweeps every period at full
// precision on the same synthetic dataset.
import { expect, test, type Page } from '@playwright/test';
import { serializeBackup } from '../src/core/backup.ts';
import { figuresForPeriod } from '../src/core/figures.ts';
import { historySummaries } from '../src/core/history.ts';
import { buildIndex, type DatasetIndex } from '../src/core/index-data.ts';
import { formatMoney } from '../src/core/money.ts';
import { periodContaining, prevPeriod, type Period } from '../src/core/periods.ts';
import {
  defaultSettings,
  PERIOD_TYPES,
  type Dataset,
  type Entry,
  type HistoryGrouping,
  type HistoryView,
  type PeriodType,
  type Series,
  type Tag,
} from '../src/core/types.ts';
import { cardTitle } from '../src/features/history/model.ts';
import { longLabel } from '../src/features/insights/chartMath.ts';
import { GATE_NOW, GATE_TODAY, GATE_TZ, gateDataset } from '../src/test-support/gateFixture.ts';
import { collectErrors, nav, restoreFile } from './helpers.ts';

test.use({ timezoneId: GATE_TZ });

const LONG: Readonly<Record<PeriodType, string>> = { D: 'Day', W: 'Week', '2W': 'Fortnight', M: 'Month', '3M': 'Quarter', Y: 'Year' };
const GROUPINGS: readonly { value: HistoryGrouping; label: string }[] = [
  { value: 'date', label: 'Group by Date' },
  { value: 'tag', label: 'Group by Tag' },
];
const VIEWS: readonly { value: HistoryView; label: string }[] = [
  { value: 'all', label: 'View All' },
  { value: 'nonRecurring', label: 'View Non-Repeating' },
  { value: 'recurring', label: 'View Repeating' },
];

const squash = (s: string | null | undefined): string => (s ?? '').replace(/\s+/g, ' ').trim();
/** "₹1,23,456" / "+₹60,000" / "−₹280" → rupees, unsigned. */
function rupees(text: string): number {
  const digits = text.replace(/[^\d]/g, '');
  if (digits === '') throw new Error(`no amount in “${text}”`);
  return Number(digits);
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

async function boot(page: Page): Promise<void> {
  await page.clock.install({ time: GATE_NOW });
  await page.goto('/lekka/');
  await expect(page.getByRole('heading', { level: 1, name: 'Welcome to Lekka' })).toBeVisible();
  await restoreFile(page, serializeBackup(gateDataset(), defaultSettings('gate-device'), GATE_NOW));
  await expect(nav(page)).toBeVisible();
}

// ---------------------------------------------------------------------------
// Insights, as shown

interface InsightsShown {
  readonly income: string;
  readonly spending: string;
  readonly savings: string;
  /** "₹1,234 under" / "₹1,234 over". */
  readonly budget: string;
  /** Chart rows (period label → value) of the Income and Spending cards. */
  readonly incomeBars: ReadonlyMap<string, string>;
  readonly spendingBars: ReadonlyMap<string, string>;
}

async function chartRows(page: Page, measure: 'income' | 'spending'): Promise<Map<string, string>> {
  const card = page.getByTestId(`summary-${measure}`);
  const head = card.getByRole('button').first();
  if ((await head.getAttribute('aria-expanded')) !== 'true') await head.click();
  await expect(card.locator('table tbody tr').first()).toBeAttached();
  const rows = await card.locator('table tbody tr').evaluateAll((trs) =>
    trs.map((tr) => [tr.querySelector('th')?.textContent ?? '', tr.querySelector('td')?.textContent ?? ''] as [string, string]),
  );
  return new Map(rows);
}

async function readInsights(page: Page, type: PeriodType): Promise<InsightsShown> {
  await nav(page).getByRole('button', { name: 'Insights' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Insights' })).toBeVisible();
  const radio = page.getByRole('radiogroup', { name: 'Period' }).getByRole('radio', { name: LONG[type] });
  await radio.click();
  await expect(radio).toBeChecked();
  const unit = LONG[type].toLowerCase();
  await expect(page.getByTestId('summary-spending-sentence')).toContainText(`by end of ${unit}`);
  const figure = async (m: string): Promise<string> => squash(await page.getByTestId(`summary-${m}-figure`).textContent());
  return {
    income: await figure('income'),
    spending: await figure('spending'),
    savings: await figure('savings'),
    budget: await figure('budget'),
    incomeBars: await chartRows(page, 'income'),
    spendingBars: await chartRows(page, 'spending'),
  };
}

// ---------------------------------------------------------------------------
// History, as shown

interface CardShown {
  title: string;
  /** Header texts ('' when the header shows no such figure). */
  income: string;
  spending: string;
  /** Rounded amounts of the rows listed under the header, once every group is open. */
  rowIncome: number;
  rowSpending: number;
  rows: number;
  complete: boolean;
}

interface Piece {
  key: string;
  card: string;
  type: string;
  title?: string;
  income?: string;
  spending?: string;
  kind?: string;
  amount?: string;
}

/**
 * Scrolls the virtualised list from the top, opening every collapsed group in
 * the target cards and recording each piece once, until the last target card
 * has been passed.
 */
async function readCards(page: Page, targets: readonly string[]): Promise<Map<string, CardShown>> {
  const pieces = new Map<string, Piece>();
  await page.evaluate(() => scrollTo(0, 0));
  await page.waitForTimeout(60);
  let stuck = 0;
  for (let i = 0; i < 1500; i++) {
    const step = await page.evaluate((wanted) => {
      const found: Piece[] = [];
      const opened: string[] = [];
      for (const el of document.querySelectorAll<HTMLElement>('[data-testid="history-list"] .hi')) {
        const key = el.dataset['key'] ?? '';
        const card = wanted.find((t) => key.endsWith(`|${t}`) || key.includes(`|${t}|`));
        if (!card) continue;
        const type = [...el.classList].find((c) => c.startsWith('hi--') && c !== 'hi--last')?.slice(4) ?? '';
        const toggle = el.querySelector<HTMLElement>('button[aria-expanded="false"]');
        if (toggle) {
          toggle.click();
          opened.push(card);
        }
        const piece: Piece = { key, card, type };
        if (type === 'head') {
          piece.title = el.querySelector('h2')?.textContent ?? '';
          piece.income = el.querySelector('.hcard-head__totals .amount--income')?.textContent ?? '';
          piece.spending = el.querySelector('.hcard-head__totals .amount--expense')?.textContent ?? '';
        } else if (type === 'row' || type === 'share' || type === 'tagRow') {
          const amount = el.querySelector('.hrow__amount');
          piece.kind = amount?.classList.contains('amount--income') ? 'income' : 'expense';
          piece.amount = amount?.textContent ?? '';
        }
        found.push(piece);
      }
      const max = document.documentElement.scrollHeight - innerHeight;
      return { found, opened, atEnd: scrollY >= max - 1 };
    }, targets as string[]);
    for (const p of step.found) pieces.set(p.key, p);
    if (step.opened.length > 0) {
      // An opened group pushes the rest of its card down, perhaps out of the
      // rendered window: a card's end seen before that proves nothing.
      for (const t of step.opened) pieces.delete(`g|${t}`);
      // Let the opened groups finish expanding (they animate) before reading
      // on: wait until the list's height holds still (no scroll yet).
      let last = -1;
      for (let k = 0; k < 40; k++) {
        await page.waitForTimeout(60);
        const h = await page.evaluate(() => document.documentElement.scrollHeight);
        if (h === last) break;
        last = h;
      }
      continue;
    }
    const done = targets.every((t) => pieces.has(`g|${t}`));
    if (done) break;
    if (step.atEnd && ++stuck > 2) break;
    await page.evaluate(() => scrollBy(0, Math.round(innerHeight * 0.7)));
    await page.waitForTimeout(50);
  }
  await page.evaluate(() => scrollTo(0, 0));

  const cards = new Map<string, CardShown>();
  for (const t of targets) {
    const head = pieces.get(`h|${t}`);
    if (!head) continue;
    cards.set(t, {
      title: head.title ?? '',
      income: head.income ?? '',
      spending: head.spending ?? '',
      rowIncome: 0,
      rowSpending: 0,
      rows: 0,
      complete: pieces.has(`g|${t}`),
    });
  }
  for (const p of pieces.values()) {
    const card = cards.get(p.card);
    if (!card) continue;
    expect(p.type, `card ${p.card} still has an unbuilt part`).not.toBe('pending');
    if (p.amount === undefined || p.kind === undefined) continue;
    const text = squash(p.amount);
    expect(text.startsWith(p.kind === 'income' ? '+' : '−'), `sign of ${p.key}: ${text}`).toBe(true);
    if (p.kind === 'income') card.rowIncome += rupees(text);
    else card.rowSpending += rupees(text);
    card.rows++;
  }
  return cards;
}

async function chooseFilter(page: Page, name: string): Promise<void> {
  await page.getByTestId('history-filter').click();
  const item = page.getByRole('menuitemradio', { name, exact: true });
  await item.click();
  await expect(page.getByRole('menu')).toBeHidden();
}

/** The header texts History must show for these totals (it omits a zero income, and a zero spending next to an income). */
function headTexts(income: number, spending: number): { income: string; spending: string } {
  return {
    income: income > 0 ? `+${formatMoney(income, '₹')}` : '',
    spending: spending > 0 || income <= 0 ? `−${formatMoney(spending, '₹')}` : '',
  };
}

/** The current period and the two before it. */
function targetPeriods(type: PeriodType): Period[] {
  const current = periodContaining(type, GATE_TODAY);
  const one = prevPeriod(current);
  return [current, one, prevPeriod(one)];
}

for (const type of PERIOD_TYPES) {
  test(`${type}: History cards, Insights cards and the Transactions header show the same figures`, async ({ page }) => {
    test.setTimeout(240_000);
    const errors = collectErrors(page);
    await boot(page);
    const ix: DatasetIndex = buildIndex(await readDb(page));
    const periods = targetPeriods(type);
    const current = periods[0];
    if (!current) throw new Error('no current period');

    // ---- Transactions header (always the month) ----
    const header = squash(await page.getByTestId('budget-header').textContent());
    expect(header).toMatch(/^₹[\d,]+ (under|over) budget this month$/);

    // ---- Insights ----
    const ins = await readInsights(page, type);
    if (type === 'M') expect(header, 'Transactions header = Insights Budget headline (M)').toBe(`${ins.budget} budget this month`);
    // Independent of the screen: the under/over figure core gives for these records.
    const f = figuresForPeriod(ix, current);
    expect(ins.budget).toBe(`${formatMoney(Math.abs(f.underOver), '₹')} ${f.underOver <= -50 ? 'over' : 'under'}`);
    // The fixture gives every current period both income and spending, so nothing passes on zeros.
    expect(rupees(ins.income)).toBeGreaterThan(0);
    expect(rupees(ins.spending)).toBeGreaterThan(0);

    // ---- History ----
    await nav(page).getByRole('button', { name: 'History' }).click();
    await expect(page.getByTestId('history-list')).toBeVisible();
    const radio = page.getByRole('radiogroup', { name: 'Period' }).getByRole('radio', { name: LONG[type] });
    await radio.click();
    await expect(radio).toBeChecked();

    let barsCompared = 0;
    for (const grouping of GROUPINGS) {
      await chooseFilter(page, grouping.label);
      const shown = new Map<HistoryView, Map<string, CardShown>>();
      for (const view of VIEWS) {
        await chooseFilter(page, view.label);
        const expected = new Map(
          historySummaries(ix, type, { grouping: grouping.value, view: view.value, search: '' }, GATE_TODAY).map((s) => [s.period.key, s]),
        );
        const targets = periods.filter((p) => expected.has(p.key));
        const name = `${type} ${grouping.value} ${view.value}`;
        expect(targets.length, `${name}: cards to check`).toBeGreaterThan(0);
        // The list for this query is up: its newest card (which may be a future one) heads it.
        const newest = [...expected.keys()][0] ?? '';
        await expect(page.getByTestId('history-list').locator(`[data-key="h|${newest}"]`)).toBeAttached();
        const cards = await readCards(page, targets.map((p) => p.key));
        shown.set(view.value, cards);

        for (const p of targets) {
          const card = cards.get(p.key);
          const want = expected.get(p.key);
          if (!card || !want) throw new Error(`${name}: card ${p.key} is not on screen`);
          expect(card.complete, `${name} ${p.key}: read to the end of the card`).toBe(true);
          expect(card.title, `${name} ${p.key}: title`).toBe(cardTitle(p, GATE_TODAY));
          // The header is what core computes for exactly this view.
          expect({ income: squash(card.income), spending: squash(card.spending) }, `${name} ${p.key}: header`).toEqual(
            headTexts(want.income, want.spending),
          );
          // The rows listed add up to the header. Each row is rounded to the
          // rupee on screen, so allow half a rupee per row.
          expect(card.rows, `${name} ${p.key}: rows listed`).toBe(want.rowCount);
          const slack = card.rows / 2 + 1;
          expect(Math.abs(card.rowIncome - (card.income ? rupees(card.income) : 0)), `${name} ${p.key}: income rows`).toBeLessThanOrEqual(slack);
          expect(Math.abs(card.rowSpending - (card.spending ? rupees(card.spending) : 0)), `${name} ${p.key}: spending rows`).toBeLessThanOrEqual(slack);
        }

        if (view.value === 'all') {
          // Current period: the History header is the Insights headline, text for text.
          const now = cards.get(current.key);
          if (!now) throw new Error(`${name}: no current card`);
          expect(squash(now.income), `${name}: History income = Insights Income`).toBe(`+${ins.income}`);
          expect(squash(now.spending), `${name}: History spending = Insights Spending`).toBe(`−${ins.spending}`);
          const saved = rupees(now.income) - rupees(now.spending);
          const savings = (ins.savings.startsWith('−') ? -1 : 1) * rupees(ins.savings);
          expect(Math.abs(saved - savings), `${name}: Savings = income − spending`).toBeLessThanOrEqual(1);
          // Past periods: the History header is the bar the Insights chart draws for that period.
          for (const p of targets.slice(1)) {
            const card = cards.get(p.key);
            const label = longLabel(type, p);
            const inc = ins.incomeBars.get(label);
            const spend = ins.spendingBars.get(label);
            if (!card || inc === undefined || spend === undefined) continue;
            expect(card.income ? squash(card.income) : '+₹0', `${name} ${p.key}: income bar`).toBe(`+${inc}`);
            expect(card.spending ? squash(card.spending) : '−₹0', `${name} ${p.key}: spending bar`).toBe(`−${spend}`);
            barsCompared++;
          }
        }
      }

      // Non-Recurring + Recurring = All, on the figures shown (each rounded to the rupee).
      const all = shown.get('all');
      for (const p of periods) {
        const a = all?.get(p.key);
        if (!a) continue;
        const part = (v: HistoryView, k: 'income' | 'spending'): number => {
          const text = shown.get(v)?.get(p.key)?.[k] ?? '';
          return text ? rupees(text) : 0;
        };
        for (const k of ['income', 'spending'] as const) {
          const whole = a[k] ? rupees(a[k]) : 0;
          expect(Math.abs(part('nonRecurring', k) + part('recurring', k) - whole), `${type} ${grouping.value} ${p.key}: ${k} parts`).toBeLessThanOrEqual(1);
        }
      }
    }
    // Both groupings were compared against the chart for at least one past period.
    expect(barsCompared, 'past periods compared with the Insights chart').toBeGreaterThanOrEqual(2);
    expect(errors).toEqual([]);
  });
}
