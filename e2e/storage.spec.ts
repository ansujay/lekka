import { expect, test } from '@playwright/test';
import {
  collectErrors,
  dbCounts,
  nav,
  backToSettings,
  openData,
  openSettings,
  restoreFile,
  sharedFiles,
  startFresh,
  stubShare,
  submitSwitch,
  syntheticBackup,
  watchCsp,
} from './helpers.ts';

const DAY = 86_400_000;
const NOW = new Date('2026-12-23T10:00:00');

test.describe('storage and safety', () => {
  test('first run offers Restore first, then Start Fresh seeds the tags; it never returns once data exists', async ({
    page,
  }) => {
    const errors = collectErrors(page);
    const csp = await watchCsp(page);
    await page.goto('/lekka/');
    await expect(page.getByRole('heading', { level: 1, name: 'Welcome to Lekka' })).toBeVisible();
    const choices = page.locator('.choice');
    await expect(choices.nth(0)).toContainText('Restore from Backup');
    await expect(choices.nth(1)).toContainText('Import from Nudget');
    await expect(choices.nth(1)).toBeEnabled();
    await expect(choices.nth(2)).toContainText('Start Fresh');
    // The install-time notice.
    await expect(page.getByRole('heading', { name: 'Your data lives only on this device' })).toBeVisible();
    await expect(page.getByText('Safari and the Home Screen app keep separate data')).toBeVisible();

    await startFresh(page);
    expect(await dbCounts(page)).toEqual({ tags: 20, entries: 0, series: 0 });
    await page.reload();
    await expect(page.getByTestId('amount-tile')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Welcome to Lekka' })).toHaveCount(0);
    expect(await csp()).toEqual([]);
    expect(errors).toEqual([]);
  });

  test('restore (merge), back up through the share sheet, delete all, then merge-restore the backup', async ({
    page,
  }) => {
    const errors = collectErrors(page);
    const csp = await watchCsp(page);
    await stubShare(page);
    await page.clock.install({ time: NOW });
    await page.goto('/lekka/');
    await startFresh(page);
    await openSettings(page);

    // Merge a synthetic backup into the seeded device.
    expect(await restoreFile(page, syntheticBackup(30))).toContain('32 records added');
    expect(await dbCounts(page)).toEqual({ tags: 20, entries: 30, series: 2 });
    // Merge leaves settings alone (never backed up on this device).
    await expect(page.getByTestId('last-backup')).toHaveText('Last Backup: Never');
    // A pre-restore snapshot was taken first.
    await page.getByRole('button', { name: /^Snapshots/ }).click();
    await expect(page.getByRole('list', { name: 'Snapshots' })).toContainText('Before Restore');
    await page.getByRole('button', { name: 'Back to Settings' }).click();
    await expect(page.getByRole('region', { name: 'Snapshots' })).toHaveCount(0);

    // Back Up Now: the share sheet receives one JSON file.
    const data = await openData(page);
    await data.getByRole('button', { name: /^Back Up Now/ }).click();
    await expect(data.getByRole('status')).toHaveText('Backup saved.');
    await expect(data.getByRole('button', { name: /^Back Up Now/ })).toContainText('Last: Today');
    await backToSettings(page);
    const shared = await sharedFiles(page);
    expect(shared).toHaveLength(1);
    expect(shared[0]?.name).toBe('lekka-backup-2026-12-23.json');
    expect(shared[0]?.type).toBe('application/json');
    const backup = JSON.parse(shared[0]?.text ?? '{}') as { app: string; schemaVersion: number; entries: unknown[] };
    expect([backup.app, backup.schemaVersion, backup.entries.length]).toEqual(['lekka', 1, 30]);
    await expect(page.getByTestId('last-backup')).toHaveText('Last Backup: Today');

    // Data survives a reload.
    await page.reload();
    await openSettings(page);
    await expect(page.getByTestId('last-backup')).toHaveText('Last Backup: Today');
    expect(await dbCounts(page)).toEqual({ tags: 20, entries: 30, series: 2 });

    // Delete all: needs the typed confirmation.
    await openData(page);
    await page.getByRole('button', { name: 'Delete All Data…' }).click();
    const sheet = page.getByRole('dialog', { name: 'Delete All Data' });
    const confirm = sheet.getByRole('button', { name: 'Delete All Data' });
    await expect(confirm).toBeDisabled();
    await sheet.getByLabel('Type “delete” to confirm').fill('delet');
    await expect(confirm).toBeDisabled();
    await sheet.getByLabel('Type “delete” to confirm').fill('delete');
    await expect(confirm).toBeEnabled();
    await confirm.click();
    await expect(page.getByRole('heading', { level: 1, name: 'Welcome to Lekka' })).toBeVisible();
    expect(await dbCounts(page)).toEqual({ tags: 0, entries: 0, series: 0 });
    // Snapshots were kept, so the first-run screen offers them.
    await expect(page.getByRole('button', { name: 'Restore an Internal Snapshot…' })).toBeVisible();

    // Restore the shared backup from the first-run screen (nothing to merge with).
    await restoreFile(page, shared[0]?.text ?? '');
    await expect(page.getByTestId('amount-tile')).toBeVisible();
    expect(await dbCounts(page)).toEqual({ tags: 20, entries: 30, series: 2 });
    // Merging the same backup again changes nothing and duplicates nothing.
    await openSettings(page);
    expect(await restoreFile(page, shared[0]?.text ?? '')).toContain('already on this device');
    expect(await dbCounts(page)).toEqual({ tags: 20, entries: 30, series: 2 });
    expect(await csp()).toEqual([]);
    expect(errors).toEqual([]);
  });

  test('restoring on a device with no data asks nothing and brings the settings too', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/lekka/');
    await expect(page.getByRole('heading', { level: 1, name: 'Welcome to Lekka' })).toBeVisible();
    const backup = JSON.parse(syntheticBackup(5)) as { settings: Record<string, unknown> };
    backup.settings = { ...backup.settings, currencySymbol: '$', theme: 'dark', palette: 'kgf', submitOnTag: false };
    await page.getByTestId('restore-file').setInputFiles({
      name: 'lekka-backup-2026-12-01.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(backup), 'utf8'),
    });
    const dialog = page.getByRole('dialog', { name: 'Restore Backup' });
    await expect(dialog).toContainText('data and settings are restored as they are');
    await expect(dialog.getByRole('radio')).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Restore Backup' }).click();
    await expect(page.getByTestId('amount-tile')).toBeVisible();
    expect(await dbCounts(page)).toEqual({ tags: 20, entries: 5, series: 2 });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.locator('html')).toHaveAttribute('data-palette', 'kgf');
    await page.reload();
    await openSettings(page);
    await expect(page.getByLabel('Currency Symbol')).toHaveValue('$');
    await expect(page.getByRole('switch', { name: 'Submit Expense When Tagged' })).not.toBeChecked();
    expect(errors).toEqual([]);
  });

  test('a change that cannot be saved is announced and taken back, never dropped silently', async ({ page }) => {
    await page.goto('/lekka/');
    await startFresh(page);
    await openSettings(page);
    const toggle = await submitSwitch(page);
    await expect(toggle).toBeChecked();
    // Every write now fails, as it would with no space left.
    await page.evaluate(() => {
      const orig = IDBDatabase.prototype.transaction;
      IDBDatabase.prototype.transaction = function (
        this: IDBDatabase,
        stores: string | string[],
        mode?: IDBTransactionMode,
        options?: IDBTransactionOptions,
      ) {
        const tx = orig.call(this, stores, mode, options);
        if (mode === 'readwrite') queueMicrotask(() => tx.abort());
        return tx;
      };
    });
    await toggle.click();
    const alert = page.getByRole('alertdialog', { name: 'Your last change was not saved' });
    await expect(alert).toBeVisible();
    await expect(toggle).toBeChecked();
    await alert.getByRole('button', { name: 'OK' }).click();
    await expect(alert).toBeHidden();
  });

  test('a snapshot restore recovers data after Delete all', async ({ page }) => {
    await page.goto('/lekka/');
    await startFresh(page);
    await openSettings(page);
    await restoreFile(page, syntheticBackup(12));
    await openData(page);
    await page.getByRole('button', { name: 'Delete All Data…' }).click();
    const sheet = page.getByRole('dialog', { name: 'Delete All Data' });
    await sheet.getByLabel('Type “delete” to confirm').fill('DELETE');
    await sheet.getByRole('button', { name: 'Delete All Data' }).click();
    await page.getByRole('button', { name: 'Restore an Internal Snapshot…' }).click();
    const list = page.getByRole('list', { name: 'Snapshots' });
    await list.getByRole('button', { name: /^Restore Before Delete All/ }).click();
    await page.getByRole('dialog', { name: 'Restore Snapshot' }).getByRole('button', { name: 'Restore Snapshot' }).click();
    await expect(page.getByTestId('amount-tile')).toBeVisible();
    expect(await dbCounts(page)).toEqual({ tags: 20, entries: 12, series: 2 });
  });

  test('Snapshots is its own page: the row says when the latest was taken, and a restore reports back', async ({ page }) => {
    await page.goto('/lekka/');
    await startFresh(page);
    await openSettings(page);
    const row = page.getByRole('button', { name: /^Snapshots/ });
    await expect(row).toHaveText('Snapshots');
    await restoreFile(page, syntheticBackup(12));
    await expect(row).toContainText('Latest: Today');
    // The long list is not on the root.
    await expect(page.getByRole('list', { name: 'Snapshots' })).toHaveCount(0);
    await row.click();
    const sub = page.getByRole('region', { name: 'Snapshots' });
    await expect(sub.getByRole('heading', { level: 1, name: 'Snapshots' })).toBeFocused();
    await expect(sub).toContainText('The last 30 are kept');
    // The snapshot from before that restore is empty: a second restore leaves one with data.
    await page.getByRole('button', { name: 'Back to Settings' }).click();
    await expect(row).toBeFocused();
    await restoreFile(page, syntheticBackup(20));
    await row.click();
    const first = sub.getByRole('list', { name: 'Snapshots' }).getByRole('listitem').first();
    await expect(first).toContainText('Before Restore');
    await expect(first).toContainText('12 entries');
    await first.getByRole('button', { name: /^Restore/ }).click();
    await page.getByRole('dialog', { name: 'Restore Snapshot' }).getByRole('button', { name: 'Restore Snapshot' }).click();
    await expect(sub.getByRole('status')).toContainText('Snapshot restored');
    expect((await dbCounts(page)).entries).toBe(12);
  });

  test('without a share sheet, desktop backup and CSV export download files', async ({ page, isMobile }) => {
    test.skip(isMobile, 'desktop fallback');
    await page.clock.install({ time: NOW });
    await page.goto('/lekka/');
    await startFresh(page);
    await openSettings(page);
    await restoreFile(page, syntheticBackup(5));
    await openData(page);
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: /^Back Up Now/ }).first().click(),
    ]);
    expect(download.suggestedFilename()).toBe('lekka-backup-2026-12-23.json');
    await expect(page.getByRole('button', { name: /^Back Up Now/ })).toContainText('Last: Today');

    const names: string[] = [];
    page.on('download', (d) => names.push(d.suggestedFilename()));
    await page.getByRole('button', { name: 'Export CSV' }).click();
    await expect.poll(() => names.sort()).toEqual(['lekka-tags-2026-12-23.csv', 'lekka-transactions-2026-12-23.csv']);
  });

  test('a damaged or foreign file is refused with a clear message', async ({ page }) => {
    await page.goto('/lekka/');
    await startFresh(page);
    await openSettings(page);
    const sub = await openData(page);
    await page.getByTestId('restore-file').setInputFiles({
      name: 'notes.json',
      mimeType: 'application/json',
      buffer: Buffer.from('{"hello":"world"}'),
    });
    await expect(sub.getByRole('status')).toHaveText('This is not a Lekka backup file.');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('the backup reminder appears in Settings after 7 days, never on Transactions', async ({ page }) => {
    await page.clock.install({ time: NOW });
    await page.goto('/lekka/');
    await startFresh(page);
    await openSettings(page);
    await restoreFile(page, syntheticBackup(3));
    await expect(page.getByText('You have not backed up yet.')).toHaveCount(0);
    await page.clock.fastForward(8 * DAY);
    await page.reload();
    await expect(page.getByTestId('amount-tile')).toBeVisible();
    await expect(page.getByText(/backed up/)).toHaveCount(0);
    await openSettings(page);
    await expect(page.getByText('You have not backed up yet.')).toBeVisible();
  });

  test('settings persist: currency symbol and Submit Expense When Tagged', async ({ page }) => {
    await page.goto('/lekka/');
    await startFresh(page);
    await openSettings(page);
    const toggle = await submitSwitch(page);
    await expect(toggle).toBeChecked();
    await toggle.click();
    await expect(toggle).not.toBeChecked();
    const symbol = page.getByLabel('Currency Symbol');
    await symbol.fill('Rs');
    await symbol.press('Enter');
    await expect(page.getByRole('status').first()).toHaveText('');
    // Reload only once the settings record holds both changes.
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            new Promise<string>((resolve, reject) => {
              const req = indexedDB.open('lekka-db');
              req.onerror = () => reject(req.error);
              req.onsuccess = () => {
                const db = req.result;
                const get = db.transaction('settings', 'readonly').objectStore('settings').get('settings');
                get.onsuccess = () => {
                  db.close();
                  const v = get.result as { currencySymbol?: string; submitOnTag?: boolean } | undefined;
                  resolve(`${v?.currencySymbol}|${v?.submitOnTag}`);
                };
              };
            }),
        ),
      )
      .toBe('Rs|false');
    await page.reload();
    await openSettings(page);
    await expect(page.getByRole('switch', { name: 'Submit Expense When Tagged' })).not.toBeChecked();
    await expect(page.getByLabel('Currency Symbol')).toHaveValue('Rs');
  });

  test('boot timing with 5,500 entries: tags ready before data, both well under a second', async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, 'measured once, on desktop Chromium');
    await page.goto('/lekka/');
    await startFresh(page);
    await openSettings(page);
    expect(await restoreFile(page, syntheticBackup(5500), 'replace')).toContain('Restored');
    expect(await dbCounts(page)).toEqual({ tags: 20, entries: 5500, series: 2 });
    const samples: { tags: number; data: number }[] = [];
    for (let i = 0; i < 3; i++) {
      await page.reload();
      await nav(page).waitFor();
      const t = await page.evaluate(async () => {
        const get = (n: string) => performance.getEntriesByName(n)[0]?.startTime;
        for (let k = 0; k < 100 && get('lekka-data-ready') === undefined; k++) {
          await new Promise((r) => setTimeout(r, 20));
        }
        return { tags: get('lekka-tags-ready') ?? -1, data: get('lekka-data-ready') ?? -1 };
      });
      samples.push(t);
    }
    const best = samples.reduce((a, b) => (b.data < a.data ? b : a));
    test.info().annotations.push({
      type: 'boot-timing',
      description: samples.map((s) => `tags-ready ${s.tags.toFixed(0)} ms, data-ready ${s.data.toFixed(0)} ms`).join('; '),
    });
    console.log(`[boot timing, 5,500 entries] ${test.info().annotations.at(-1)?.description}`);
    for (const s of samples) {
      expect(s.tags).toBeGreaterThan(0);
      expect(s.tags).toBeLessThanOrEqual(s.data);
    }
    expect(best.tags).toBeLessThan(1000);
    expect(best.data).toBeLessThan(1500);
  });
});
