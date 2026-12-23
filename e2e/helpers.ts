import { expect, type ConsoleMessage, type Page } from '@playwright/test';
import { serializeBackup } from '../src/core/backup.ts';
import { seedTags } from '../src/core/tags.ts';
import { defaultSettings, type Entry, type LocalDate, type Series } from '../src/core/types.ts';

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
  await page.getByRole('button', { name: /Start fresh/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Transactions' })).toBeAttached();
  await expect(nav(page)).toBeVisible();
}

export async function openSettings(page: Page): Promise<void> {
  await nav(page).getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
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

/** Restores a backup through the UI's file picker (Settings or first run). */
export async function restoreFile(page: Page, text: string, mode: 'merge' | 'replace' = 'merge'): Promise<void> {
  await page.getByTestId('restore-file').setInputFiles({
    name: 'lekka-backup-2026-12-01.json',
    mimeType: 'application/json',
    buffer: Buffer.from(text, 'utf8'),
  });
  const dialog = page.getByRole('dialog', { name: 'Restore backup' });
  await expect(dialog).toBeVisible();
  if (mode === 'replace') await dialog.getByRole('radio', { name: /Replace everything/ }).check();
  // On a device with no data there is no choice to make: the button reads "Restore backup".
  await dialog.getByRole('button', { name: mode === 'merge' ? /^(Merge|Restore) backup$/ : 'Replace everything' }).click();
  await expect(dialog).toBeHidden();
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
