// Insights (BRIEF §7.3). Data is seeded through the first-run restore, relative
// to the browser's own today, so the current period always has history behind it.
import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { serializeBackup } from '../src/core/backup.ts';
import { addDays, toLocalDate, ymd } from '../src/core/dates.ts';
import { seedTags } from '../src/core/tags.ts';
import { defaultSettings, type Entry, type LocalDate, type Series } from '../src/core/types.ts';
import { maxBarsFor } from '../src/features/insights/chartMath.ts';
import { collectErrors, nav, restoreFile } from './helpers.ts';

function nodeToday(): LocalDate {
  const d = new Date();
  const p = (n: number): string => String(n).padStart(2, '0');
  return toLocalDate(`${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`);
}

/** Nine months of synthetic spending: Groceries high before and low now, Travel new this month, Food the top variable tag. */
function seed(today = nodeToday()): string {
  const { y, m } = ymd(today);
  const tags = seedTags();
  const entries: Entry[] = [];
  let n = 0;
  const add = (tagId: string, rupees: number, date: LocalDate): void => {
    n++;
    entries.push({
      id: `ins-${n}`,
      kind: 'expense',
      tagId,
      amountMinor: rupees * 100,
      date,
      createdAt: 1_000 + n,
      updatedAt: 1_000 + n,
    });
  };
  for (let k = 1; k <= 8; k++) {
    const t = new Date(y, m - 1 - k, 1);
    const p = (x: number): string => String(x).padStart(2, '0');
    const day = (d: number): LocalDate => toLocalDate(`${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(d)}`);
    add('seed-expense-groceries', 9000 + k * 100, day(4));
    add('seed-expense-groceries', 6000, day(18));
    add('seed-expense-food', 2500 + k * 50, day(9));
    add('seed-expense-transport', 1500, day(20));
  }
  // Current month, all dated today so they never fall in the future.
  add('seed-expense-groceries', 800, today);
  add('seed-expense-food', 6000, today);
  add('seed-expense-food', 1200, today);
  add('seed-expense-travel', 7000, today);
  const start = addDays(today, -270);
  const series: Series[] = [
    {
      id: 'ins-s-salary',
      kind: 'income',
      tagId: 'seed-income-salary',
      amountMinor: 8_000_000,
      frequency: 'monthly',
      startDate: start,
      updatedAt: 1,
    },
    {
      id: 'ins-s-home',
      kind: 'expense',
      tagId: 'seed-expense-home',
      amountMinor: 2_500_000,
      frequency: 'monthly',
      startDate: start,
      updatedAt: 1,
    },
  ];
  return serializeBackup({ tags, entries, series }, defaultSettings('ins-device'), Date.now());
}

async function seeded(page: Page, today?: LocalDate): Promise<string[]> {
  const errors = collectErrors(page);
  await page.goto('/lekka/');
  await expect(page.getByRole('heading', { level: 1, name: 'Welcome to Lekka' })).toBeVisible();
  await restoreFile(page, seed(today));
  await expect(page.getByRole('heading', { level: 1, name: 'Transactions' })).toBeAttached();
  await expect(page.getByTestId('budget-header')).toContainText('budget this month');
  return errors;
}

async function openInsights(page: Page): Promise<void> {
  await nav(page).getByRole('button', { name: 'Insights' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Insights' })).toBeVisible();
  await expect(page.getByTestId('summary-budget')).toBeVisible();
}

const squash = (s: string | null): string => (s ?? '').replace(/\s+/g, ' ').trim();

test.describe('Insights accessibility (C3)', () => {
  test('card buttons have a short name and the sentence as their description', async ({ page }) => {
    await seeded(page);
    await openInsights(page);
    const budget = page.getByTestId('summary-budget').getByRole('button').first();
    await expect(budget).toHaveAttribute('aria-label', /^Budget, ₹[\d,]+ (under|over)$/);
    const sentenceId = await budget.getAttribute('aria-describedby');
    expect(sentenceId).toBeTruthy();
    const sentence = squash(await page.getByTestId('summary-budget-sentence').textContent());
    expect(sentence.length).toBeGreaterThan(10);
    await expect(page.locator(`[id="${sentenceId}"]`)).toHaveText(sentence);
    await expect(page.getByTestId('summary-spending').getByRole('button').first()).toHaveAttribute('aria-label', /^Spending, ₹[\d,]+$/);
    const food = page.getByTestId('tag-card').filter({ hasText: 'Food' }).first().getByRole('button').first();
    await expect(food).toHaveAttribute('aria-label', /^Food, ₹[\d,]+$/);
    await expect(food).toHaveAttribute('aria-describedby', /.+/);
  });

  for (const pct of [150, 200]) {
    test(`${pct}% text: tag cards keep names whole and amounts inside`, async ({ page }, info) => {
      await seeded(page);
      await page.evaluate((v) => {
        document.documentElement.style.fontSize = `${v}%`;
      }, pct);
      await openInsights(page);
      const cards = page.getByTestId('tag-card');
      await expect(cards.first()).toBeVisible();
      const bad = await cards.evaluateAll((els) => {
        const out: string[] = [];
        for (const el of els) {
          const name = el.querySelector<HTMLElement>('.icard__tagname')!;
          const cs = getComputedStyle(name);
          if (cs.textOverflow !== 'ellipsis' || cs.whiteSpace !== 'nowrap') out.push(`name: ${name.textContent}`);
          const amt = el.querySelector<HTMLElement>('.icard__amount')!.getBoundingClientRect();
          const card = el.getBoundingClientRect();
          if (amt.right > card.right + 0.5) out.push(`amount outside: ${name.textContent}`);
        }
        return out;
      });
      expect(bad).toEqual([]);
      await page.screenshot({ path: `test-results/insights-${pct}-${info.project.name}.png` });
    });
  }
});

test.describe('Summary card sizes', () => {
  for (const [name, width, height] of [
    ['phone', 390, 844],
    ['laptop', 1280, 800],
  ] as const) {
    test(`${name}: closed cards are one height, and an open one leaves no gap`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await seeded(page);
      await openInsights(page);
      const cards = page.locator('.insights__summary .icard');
      await expect(cards).toHaveCount(4);
      // Budget's sentence made longer than any other, whatever the font.
      await page.getByTestId('summary-budget-sentence').evaluate((el) => {
        el.textContent = 'A much longer sentence than the others have. '.repeat(4);
      });
      const boxes = () =>
        cards.evaluateAll((els) =>
          els.map((el) => {
            const r = el.getBoundingClientRect();
            return { left: r.left, right: r.right, height: r.height, button: el.querySelector('button')!.getBoundingClientRect().height };
          }),
        );
      const equal = async (): Promise<boolean> => {
        const b = await boxes();
        return b.every((x) => Math.abs(x.height - b[0]!.height) < 1 && Math.abs(x.button - x.height) < 1);
      };
      expect(await equal()).toBe(true);

      const budget = page.getByTestId('summary-budget').getByRole('button').first();
      await budget.click();
      await expect(budget).toHaveAttribute('aria-expanded', 'true');
      await expect
        .poll(async () => {
          const b = await boxes();
          return b[0]!.height > b[2]!.height + 50;
        })
        .toBe(true);
      const open = await boxes();
      // Income and Savings together fill the row that Budget fills.
      expect(Math.abs(open[2]!.left - open[0]!.left)).toBeLessThan(1);
      expect(Math.abs(open[3]!.right - open[0]!.right)).toBeLessThan(1);

      await budget.click();
      await expect.poll(equal).toBe(true);
    });
  }
});

test.describe('Insights', () => {
  test('Budget headline equals the Transactions header in M view', async ({ page }) => {
    const errors = await seeded(page);
    const header = squash(await page.getByTestId('budget-header').textContent());
    await openInsights(page);
    await expect(page.getByRole('radio', { name: 'Month' })).toBeChecked();
    const figure = squash(await page.getByTestId('summary-budget-figure').textContent());
    expect(header).toBe(`${figure} budget this month`);
    // Four summary cards, named.
    for (const name of ['Budget', 'Spending', 'Income', 'Savings']) {
      await expect(page.getByTestId(`summary-${name.toLowerCase()}`)).toContainText(name);
    }
    expect(errors).toEqual([]);
  });

  test('the period selector changes the wording', async ({ page }) => {
    const errors = await seeded(page);
    await openInsights(page);
    const sentence = page.getByTestId('summary-spending-sentence');
    await expect(sentence).toContainText('by end of month');
    await expect(sentence).toContainText('average of');
    const words: [string, string][] = [
      ['Day', 'by end of day'],
      ['Week', 'by end of week'],
      ['Fortnight', 'by end of fortnight'],
      ['Quarter', 'by end of quarter'],
      ['Year', 'by end of year'],
      ['Month', 'by end of month'],
    ];
    for (const [radio, text] of words) {
      await page.getByRole('radio', { name: radio }).click();
      await expect(page.getByRole('radio', { name: radio })).toBeChecked();
      await expect(sentence).toContainText(text);
      await expect(page.getByTestId('summary-budget-sentence')).toContainText(text);
    }
    // Keyboard: arrows move the selection.
    await page.getByRole('radio', { name: 'Month' }).focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('radio', { name: 'Quarter' })).toBeChecked();
    // With no complete period yet (Y: the data is all in this year or the last), the comparison hides cleanly.
    expect(errors).toEqual([]);
  });

  test('highlights name tags', async ({ page }) => {
    // Mid-month: on the 1st almost everything is still projected, so there is no drop to show.
    const today = toLocalDate('2026-11-16');
    await page.clock.setFixedTime(new Date(2026, 10, 16, 12));
    await seeded(page, today);
    await openInsights(page);
    const spendy = page.getByTestId('highlight-spendy');
    await expect(spendy).toContainText('Most Spendy');
    await expect(spendy).toContainText('Food');
    await expect(spendy).toContainText('% of variable spending');
    await expect(page.getByTestId('highlight-jump')).toContainText('Travel');
    await expect(page.getByTestId('highlight-drop')).toContainText('Groceries');
    // One card per tag with activity, in tag order.
    const names = await page.getByTestId('tag-card').locator('.icard__tagname').allTextContents();
    expect(names).toEqual(['Food', 'Groceries', 'Home', 'Travel']);
  });

  test('a card expands in place to a chart and collapses; cards are independent', async ({ page }) => {
    const errors = await seeded(page);
    await openInsights(page);
    await page.getByRole('radio', { name: 'Day' }).click();
    const spending = page.getByTestId('summary-spending');
    const head = spending.getByRole('button');
    await expect(head).toHaveAttribute('aria-expanded', 'false');
    await head.click();
    await expect(head).toHaveAttribute('aria-expanded', 'true');
    const chart = spending.getByTestId('chart');
    await expect(chart.locator('svg')).toBeVisible();
    const width = await chart.evaluate((el) => Math.floor(el.getBoundingClientRect().width));
    await expect(chart).toHaveAttribute('data-bars', String(maxBarsFor(width)));
    await expect(chart.getByTestId('chart-bar')).toHaveCount(maxBarsFor(width));
    // No horizontal scrolling anywhere.
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    // Another card opens independently.
    const food = page.getByTestId('tag-card').filter({ hasText: 'Food' });
    await food.getByRole('button').click();
    await expect(food.getByRole('button')).toHaveAttribute('aria-expanded', 'true');
    await expect(head).toHaveAttribute('aria-expanded', 'true');
    // Keyboard: Enter collapses.
    await head.focus();
    await page.keyboard.press('Enter');
    await expect(head).toHaveAttribute('aria-expanded', 'false');
    await page.keyboard.press('Space');
    await expect(head).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Space');
    await expect(head).toHaveAttribute('aria-expanded', 'false');
    expect(errors).toEqual([]);
  });

  test('M view charts: projection tip on the current bar, average line, labels', async ({ page }) => {
    const errors = await seeded(page);
    await openInsights(page);
    const spending = page.getByTestId('summary-spending');
    await spending.getByRole('button').click();
    const chart = spending.getByTestId('chart');
    // One bar per month from the month of the earliest record (270 days back) to this one.
    const t = nodeToday();
    const first = ymd(addDays(t, -270));
    const months = (ymd(t).y - first.y) * 12 + ymd(t).m - first.m + 1;
    await expect(chart.getByTestId('chart-bar')).toHaveCount(months);
    await expect(chart.getByTestId('chart-tip')).toHaveCount(1);
    // The average line is keyed under the axis, not labelled in the plot.
    await expect(chart.getByTestId('chart-average')).toHaveCount(1);
    await expect(chart.getByTestId('chart-legend')).toContainText('Avg');
    // The current bar is the last one and carries the tip.
    await expect(chart.getByTestId('chart-bar').last().getByTestId('chart-tip')).toHaveCount(1);
    // Month initials: single letters.
    const labels = await chart.locator('.chart__label').allTextContents();
    expect(labels.length).toBeGreaterThan(0);
    for (const l of labels) expect(l).toMatch(/^[A-Z]$/);
    // The accessible alternative: a labelled image plus a table.
    await expect(chart.locator('svg[role="img"]')).toHaveAttribute('aria-label', /Spending per month/);
    expect(await chart.locator('table tbody tr').count()).toBe(months);
    // Budget chart: coloured bars, no projection tip.
    const budget = page.getByTestId('summary-budget');
    await budget.getByRole('button').click();
    await expect(budget.getByTestId('chart-bar').first()).toHaveClass(/chart__bar--(under|over)/);
    await expect(budget.getByTestId('chart-tip')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('dragging or stepping across bars shows each value', async ({ page }) => {
    const errors = await seeded(page);
    await openInsights(page);
    await page.getByRole('radio', { name: 'Day' }).click();
    const spending = page.getByTestId('summary-spending');
    await spending.getByRole('button').click();
    const chart = spending.getByTestId('chart');
    const readout = chart.getByTestId('chart-readout');
    await expect(readout).toHaveText('Touch and drag across the bars');
    // The card opens on a spring (docs/motion.md I1): measure once it has opened.
    await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
    const heightBefore = (await chart.boundingBox())?.height;
    const box = await chart.locator('svg').boundingBox();
    if (!box) throw new Error('no chart box');
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width - 10, y);
    await page.mouse.down();
    await expect(readout).toContainText('₹');
    const first = squash(await readout.textContent());
    await page.mouse.move(box.x + box.width - 80, y, { steps: 4 });
    const second = squash(await readout.textContent());
    await page.mouse.up();
    expect(second).not.toBe(first);
    expect(second).toMatch(/^\d{1,2} [A-Z][a-z]{2} \d{4}: ₹/);
    await expect(chart.locator('.chart__bar.is-active')).toHaveCount(1);
    // Layout does not move while the value shows.
    expect((await chart.boundingBox())?.height).toBe(heightBefore);

    // Keyboard: arrows step, starting at the newest bar.
    await spending.getByRole('button').first().focus();
    await chart.locator('svg').focus();
    await page.keyboard.press('ArrowLeft');
    await expect(readout).toContainText('₹');
    const k1 = squash(await readout.textContent());
    await page.keyboard.press('ArrowLeft');
    expect(squash(await readout.textContent())).not.toBe(k1);
    await page.keyboard.press('Escape');
    await expect(readout).toHaveText('Touch and drag across the bars');
    expect(errors).toEqual([]);
  });

  test('screenshots', async ({ page }) => {
    const dir = process.env['LEKKA_SHOTS'];
    test.skip(!dir, 'set LEKKA_SHOTS to a folder to write screenshots');
    if (!dir) return;
    mkdirSync(dir, { recursive: true });
    const wide = (page.viewportSize()?.width ?? 0) >= 900;
    const tag = wide ? 'desktop' : 'phone';
    await seeded(page);
    await openInsights(page);
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.screenshot({ path: `${dir}/${tag}-m-${scheme}.png`, fullPage: true });
    }
    await page.emulateMedia({ colorScheme: 'light' });
    await page.getByTestId('summary-budget').getByRole('button').click();
    await page.getByTestId('summary-spending').getByRole('button').click();
    await expect(page.getByTestId('summary-spending').getByTestId('chart-tip')).toHaveCount(1);
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${dir}/${tag}-expanded-budget-spending.png`, fullPage: true });
    await page.getByTestId('summary-budget').getByTestId('chart').scrollIntoViewIfNeeded();
    await page.getByTestId('summary-budget').screenshot({ path: `${dir}/${tag}-budget-chart.png` });
    await page.getByTestId('summary-spending').screenshot({ path: `${dir}/${tag}-spending-chart.png` });
    await page.getByRole('radio', { name: 'Day' }).click();
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${dir}/${tag}-d.png`, fullPage: true });
  });
});
