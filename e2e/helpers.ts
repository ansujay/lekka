import { expect, type ConsoleMessage, type Locator, type Page } from '@playwright/test';
import { serializeBackup } from '../src/core/backup.ts';
import { seedTags } from '../src/core/tags.ts';
import { defaultSettings, type Entry, type LocalDate, type Series, type Settings } from '../src/core/types.ts';

export function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m: ConsoleMessage) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(String(e)));
  return errors;
}

/** Records CSP violations in the page (window.__csp) from before any app code runs. */
export async function watchCsp(page: Page): Promise<() => Promise<string[]>> {
  await page.addInitScript(() => {
    const w = window as unknown as { __csp: string[] };
    w.__csp = [];
    document.addEventListener('securitypolicyviolation', (e) => {
      w.__csp.push(`${e.violatedDirective} ${e.blockedURI}`);
    });
  });
  return () => page.evaluate(() => (window as unknown as { __csp: string[] }).__csp);
}

/** The visible main navigation: tab bar on phone, sidebar on wide. */
export function nav(page: Page) {
  return page.getByRole('navigation', { name: 'Main' });
}

export async function startFresh(page: Page): Promise<void> {
  await expect(page.getByRole('heading', { level: 1, name: 'Welcome to Lekka' })).toBeVisible();
  await page.getByRole('button', { name: /Start Fresh/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Transactions' })).toBeAttached();
  await expect(nav(page)).toBeVisible();
}

export async function openSettings(page: Page): Promise<void> {
  await nav(page).getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
}

/**
 * Opens the Tags sheet for `kind` from Edit Tags on Transactions (the sheet's
 * only trigger; Settings pushes a page instead), flipping the entry mode first
 * if needed.
 */
export async function openTagsSheet(page: Page, kind: 'Expense' | 'Income'): Promise<Locator> {
  await nav(page).getByRole('button', { name: 'Transactions' }).click();
  const tile = page.getByTestId('amount-tile');
  const mode = kind.toLowerCase();
  if ((await tile.getAttribute('data-mode')) !== mode) await tile.click();
  await expect(tile).toHaveAttribute('data-mode', mode);
  await page.getByRole('button', { name: 'Edit Tags' }).click();
  const dialog = page.getByRole('dialog', { name: `${kind} Tags` });
  await expect(dialog).toBeVisible();
  return dialog;
}

/** Pushes the Expense Tags or Income Tags page from Settings. Returns the page. */
export async function openTagsPage(page: Page, kind: 'Expense' | 'Income'): Promise<Locator> {
  await openSettings(page);
  await page.getByRole('button', { name: `${kind} Tags` }).click();
  const sub = page.getByRole('region', { name: `${kind} Tags` });
  await expect(sub.getByRole('heading', { level: 1, name: `${kind} Tags` })).toBeFocused();
  // Arrived: the page is no longer a moving layer.
  await expect(page.locator('.stack__page')).not.toHaveClass(/is-frozen/);
  return sub;
}

/** Counts of records in lekka-db, read directly. */
export function dbCounts(page: Page): Promise<{ tags: number; entries: number; series: number }> {
  return page.evaluate(
    () =>
      new Promise<{ tags: number; entries: number; series: number }>((resolve, reject) => {
        const req = indexedDB.open('lekka-db');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['tags', 'entries', 'series'], 'readonly');
          const out = { tags: 0, entries: 0, series: 0 };
          for (const s of ['tags', 'entries', 'series'] as const) {
            const c = tx.objectStore(s).count();
            c.onsuccess = () => {
              out[s] = c.result;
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

/**
 * A synthetic backup file (core schema v1): seed tags plus `entries` one-off
 * expenses spread over past days and a few series. No real data.
 */
export function syntheticBackup(entries: number, opts: { idPrefix?: string; exportedAt?: number } = {}): string {
  const prefix = opts.idPrefix ?? 'syn';
  const tags = seedTags();
  const expenseTags = tags.filter((t) => t.kind === 'expense');
  const base = Date.UTC(2021, 0, 1);
  const list: Entry[] = [];
  for (let i = 0; i < entries; i++) {
    const day = new Date(base + Math.floor(i / 3) * 86_400_000);
    const date = day.toISOString().slice(0, 10) as LocalDate;
    const tag = expenseTags[i % expenseTags.length];
    if (!tag) throw new Error('no tag');
    const at = base + i * 60_000;
    list.push({
      id: `${prefix}-e-${String(i).padStart(6, '0')}`,
      kind: 'expense',
      tagId: tag.id,
      amountMinor: 100 * (10 + ((i * 37) % 900)),
      date,
      createdAt: at,
      updatedAt: at,
      ...(i % 4 === 0 ? { memo: `Note ${i % 50}` } : {}),
    });
  }
  const series: Series[] = [
    {
      id: `${prefix}-s-salary`,
      kind: 'income',
      tagId: 'seed-income-salary',
      amountMinor: 6_000_000,
      frequency: 'monthly',
      startDate: '2021-01-01' as LocalDate,
      savingsPct: 20,
      updatedAt: base,
    },
    {
      id: `${prefix}-s-rent`,
      kind: 'expense',
      tagId: 'seed-expense-home',
      amountMinor: 2_000_000,
      frequency: 'monthly',
      startDate: '2021-01-05' as LocalDate,
      updatedAt: base,
    },
  ];
  return serializeBackup(
    { tags, entries: list, series },
    defaultSettings('synthetic-device'),
    opts.exportedAt ?? Date.UTC(2026, 11, 1),
  );
}

/**
 * The settings record in lekka-db. A change shows at once but is stored a
 * moment later (longer on a slow disk), so poll this before a reload.
 */
export function storedSettings(page: Page): Promise<Partial<Settings>> {
  return page.evaluate(
    () =>
      new Promise<Partial<Settings>>((resolve, reject) => {
        const req = indexedDB.open('lekka-db');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const get = db.transaction('settings', 'readonly').objectStore('settings').get('settings');
          get.onsuccess = () => {
            db.close();
            resolve((get.result as Partial<Settings> | undefined) ?? {});
          };
        };
      }),
  );
}

/**
 * The Submit Expense When Tagged switch, scrolled clear of the floating tab bar.
 * It waits for the screen to arrive: a click on a moving element makes
 * Playwright scroll again by itself, which can put the switch behind the bar.
 */
export async function submitSwitch(page: Page): Promise<Locator> {
  const toggle = page.getByRole('switch', { name: 'Submit Expense When Tagged' });
  await expect(toggle).toBeVisible();
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
  await toggle.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  return toggle;
}

/** Pushes Settings › Manage Data (from the Settings root). Returns the page. */
export async function openData(page: Page): Promise<Locator> {
  await page.getByRole('button', { name: /^Manage Data/ }).click();
  const sub = page.getByRole('region', { name: 'Manage Data' });
  await expect(sub.getByRole('heading', { level: 1, name: 'Manage Data' })).toBeFocused();
  await expect(page.locator('.stack__page')).not.toHaveClass(/is-frozen/);
  return sub;
}

/** Back to the Settings root from a pushed page. */
export async function backToSettings(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Back to Settings' }).click();
  await expect(page.locator('.stack__page')).toHaveCount(0);
}

/**
 * Restores a backup through the UI's file picker: on the first-run screen, or
 * from the Settings root by way of Manage Data and back. From Settings it
 * returns what the page reported.
 */
export async function restoreFile(page: Page, text: string, mode: 'merge' | 'replace' = 'merge'): Promise<string> {
  const firstRun = page.getByRole('heading', { level: 1, name: 'Welcome to Lekka' });
  const settings = page.getByRole('heading', { level: 1, name: 'Settings' });
  await expect(firstRun.or(settings).first()).toBeVisible();
  const inSettings = !(await firstRun.isVisible());
  const sub = inSettings ? await openData(page) : null;
  await page.getByTestId('restore-file').setInputFiles({
    name: 'lekka-backup-2026-12-01.json',
    mimeType: 'application/json',
    buffer: Buffer.from(text, 'utf8'),
  });
  const dialog = page.getByRole('dialog', { name: 'Restore Backup' });
  await expect(dialog).toBeVisible();
  if (mode === 'replace') await dialog.getByRole('radio', { name: /Replace Everything/ }).check();
  // On a device with no data there is no choice to make: the button reads "Restore Backup".
  await dialog.getByRole('button', { name: mode === 'merge' ? /^(Merge|Restore) Backup$/ : 'Replace Everything' }).click();
  await expect(dialog).toBeHidden();
  if (!sub) return '';
  const status = sub.getByRole('status');
  await expect(status).not.toHaveText('');
  const message = await status.innerText();
  await backToSettings(page);
  return message;
}

/** Makes navigator.share accept files and capture them as text in window.__shared. */
export async function stubShare(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as { __shared: { name: string; type: string; text: string }[] };
    w.__shared = [];
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: async (data: { files?: File[] }) => {
        for (const f of data.files ?? []) w.__shared.push({ name: f.name, type: f.type, text: await f.text() });
      },
    });
  });
}

export function sharedFiles(page: Page): Promise<{ name: string; type: string; text: string }[]> {
  return page.evaluate(() => (window as unknown as { __shared: { name: string; type: string; text: string }[] }).__shared);
}
