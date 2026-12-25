// The entry screen's layout at the sizes it meets (BRIEF §4, §7.1): a phone
// turned to landscape (iOS rotates an installed web app whatever the
// manifest says), a narrow wide window, touch hit areas, and the ⋯ sheet's rows.
import { expect, test, type Page } from '@playwright/test';
import { nav, startFresh } from './helpers.ts';

interface Insets {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

const NONE: Insets = { top: 0, right: 0, bottom: 0, left: 0 };

/**
 * Emulates the iPhone's safe-area insets (Chromium only; elsewhere the test
 * runs with none). Returns the insets in effect.
 */
async function setInsets(page: Page, insets: Insets): Promise<Insets> {
  try {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets });
    return insets;
  } catch {
    return NONE;
  }
}

const amount = (page: Page) => page.getByTestId('amount');
const chip = (page: Page, name: string) =>
  page.getByTestId('chips').getByRole('button', { name: new RegExp(`^${name}, `) });

interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

async function box(page: Page, selector: string): Promise<Box> {
  const b = await page.locator(selector).first().boundingBox();
  if (!b) throw new Error(`no box for ${selector}`);
  return b;
}

const overlaps = (a: Box, b: Box): boolean =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** The area inside the visual viewport and the safe-area insets. */
async function safeRect(page: Page, insets: Insets): Promise<Box> {
  const vv = await page.evaluate(() => {
    const v = window.visualViewport;
    return { width: v?.width ?? innerWidth, height: v?.height ?? innerHeight };
  });
  return {
    x: insets.left,
    y: insets.top,
    width: vv.width - insets.left - insets.right,
    height: vv.height - insets.top - insets.bottom,
  };
}

function expectInside(b: Box, area: Box, what: string): void {
  expect(b.x, `${what} left`).toBeGreaterThanOrEqual(area.x - 0.5);
  expect(b.y, `${what} top`).toBeGreaterThanOrEqual(area.y - 0.5);
  expect(b.x + b.width, `${what} right`).toBeLessThanOrEqual(area.x + area.width + 0.5);
  expect(b.y + b.height, `${what} bottom`).toBeLessThanOrEqual(area.y + area.height + 0.5);
}

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'backspace', '0', 'save'] as const;

/** Every key is whole on screen, clear of the safe areas and the nav, and hit-testable at its centre. */
async function expectKeypadUsable(page: Page, insets: Insets, minKey: number): Promise<void> {
  const area = await safeRect(page, insets);
  const navBox = await nav(page).boundingBox();
  expect(navBox).not.toBeNull();
  for (const k of KEYS) {
    const b = await box(page, `[data-testid="key-${k}"]`);
    expectInside(b, area, `key-${k}`);
    expect(overlaps(b, navBox!), `key-${k} is clear of the tab bar`).toBe(false);
    expect(b.height, `key-${k} height`).toBeGreaterThanOrEqual(minKey);
    const hit = await page.evaluate(
      ([x, y, id]) => document.elementFromPoint(x, y)?.closest('[data-testid]')?.getAttribute('data-testid') === id,
      [b.x + b.width / 2, b.y + b.height / 2, `key-${k}`] as const,
    );
    expect(hit, `key-${k} is on top at its centre`).toBe(true);
  }
}

/** Neither the page nor the entry screen scrolls. */
async function expectNoScroll(page: Page): Promise<void> {
  const s = await page.evaluate(() => {
    const doc = document.scrollingElement ?? document.documentElement;
    const tx = document.querySelector('.tx');
    return {
      page: doc.scrollHeight - doc.clientHeight,
      pageX: doc.scrollWidth - doc.clientWidth,
      tx: tx ? tx.scrollHeight - tx.clientHeight : -1,
    };
  });
  expect(s).toEqual({ page: 0, pageX: 0, tx: 0 });
}

const LANDSCAPE = [
  // iPhone 15/16 Pro class, notch at the side and the home indicator below.
  { name: '852×393 (Pro, insets)', width: 852, height: 393, insets: { top: 0, right: 59, bottom: 21, left: 59 } },
  // iPhone SE class: no insets, the shortest screen.
  { name: '667×375 (SE)', width: 667, height: 375, insets: NONE },
] as const;

for (const size of LANDSCAPE) {
  test.describe(`Landscape phone ${size.name}`, () => {
    test.use({ viewport: { width: size.width, height: size.height }, isMobile: true, hasTouch: true });

    test('the whole entry screen fits: every key, the chips, the note and ⋯, with no scrolling', async ({ page }) => {
      const insets = await setInsets(page, size.insets);
      await page.goto('/lekka/');
      await startFresh(page);
      await expect(page.getByTestId('key-save')).toBeVisible();
      await expectNoScroll(page);
      await expectKeypadUsable(page, insets, 44);

      const area = await safeRect(page, insets);
      const navBox = (await nav(page).boundingBox())!;
      for (const id of ['amount-tile', 'memo', 'options-button', 'budget-header']) {
        const b = await box(page, `[data-testid="${id}"]`);
        expectInside(b, area, id);
        expect(overlaps(b, navBox), `${id} is clear of the nav`).toBe(false);
      }
      // The first chip of each row is on screen.
      for (const row of [0, 1]) {
        const b = (await page.locator('.chips__row').nth(row).locator('.chip').first().boundingBox())!;
        expectInside(b, area, `row ${row + 1} first chip`);
        expect(overlaps(b, navBox)).toBe(false);
      }
      // The four destinations stay on screen.
      for (const t of ['Transactions', 'Insights', 'History', 'Settings']) {
        const b = (await nav(page).getByRole('button', { name: t }).boundingBox())!;
        expectInside(b, area, t);
        expect(b.height).toBeGreaterThanOrEqual(44);
      }
    });

    test('taps on the last row, the chips and the note all register', async ({ page }) => {
      await setInsets(page, size.insets);
      await page.goto('/lekka/');
      await startFresh(page);
      for (const k of ['1', '0']) await page.getByTestId(`key-${k}`).tap();
      await expect(amount(page)).toHaveText('₹10');
      await page.getByTestId('key-backspace').tap();
      await expect(amount(page)).toHaveText('₹1');
      await page.getByTestId('key-0').tap();
      await page.getByTestId('key-5').tap();
      await expect(amount(page)).toHaveText('₹105');
      // ✓ with no tag chosen moves to the tags.
      await page.getByTestId('key-save').tap();
      await expect(chip(page, 'Food')).toBeFocused();
      await page.getByTestId('memo').tap();
      await expect(page.getByTestId('memo')).toBeFocused();
      await page.getByTestId('memo').fill('chai');
      await page.getByTestId('memo').blur();
      await chip(page, 'Food').tap();
      await expect(page.getByTestId('entry-status')).toHaveText('Saved ₹105, Food');
      await expect(amount(page)).toHaveText('₹0');
      await expectNoScroll(page);
    });

    test('the other screens scroll and stay clear of the rail', async ({ page }) => {
      const insets = await setInsets(page, size.insets);
      await page.goto('/lekka/');
      await startFresh(page);
      for (const t of ['Insights', 'History', 'Settings']) {
        await nav(page).getByRole('button', { name: t }).tap();
        await expect(page.getByRole('heading', { level: 1, name: t })).toBeVisible();
        const navBox = (await nav(page).boundingBox())!;
        // The title and the first group (or control) start right of the rail.
        const heading = (await page.getByRole('heading', { level: 1, name: t }).boundingBox())!;
        expect(heading.x, `${t}: title starts right of the rail`).toBeGreaterThanOrEqual(navBox.x + navBox.width);
        const first = await box(page, 'main .screen :is(.group, .segmented, [role="tablist"], [role="radiogroup"])');
        expect(first.x, `${t}: content starts right of the rail`).toBeGreaterThanOrEqual(navBox.x + navBox.width);
      }
      // Settings is longer than the screen: its last control scrolls into view above the home indicator.
      const last = page.locator('main .screen').locator('button, a, input, select').last();
      await last.scrollIntoViewIfNeeded();
      const area = await safeRect(page, insets);
      const b = (await last.boundingBox())!;
      expectInside(b, area, 'last Settings control');
      expect(await page.evaluate(() => scrollY)).toBeGreaterThan(0);
    });
  });
}

test.describe('Rotation', () => {
  test.use({ viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true });

  test('portrait → landscape → portrait keeps the typed amount, the note, the mode and a selected tag', async ({
    page,
  }) => {
    await setInsets(page, { top: 59, right: 0, bottom: 34, left: 0 });
    await page.goto('/lekka/');
    await startFresh(page);
    // Tag selection (rather than save on tap), so a selection exists to keep.
    await nav(page).getByRole('button', { name: 'Settings' }).tap();
    await page.getByRole('switch', { name: /Submit Expense When Tagged/ }).tap();
    await nav(page).getByRole('button', { name: 'Transactions' }).tap();
    for (const k of '2805') await page.getByTestId(`key-${k}`).tap();
    await page.getByTestId('memo').fill('rent share');
    await page.getByTestId('memo').blur();
    await chip(page, 'Home').tap();
    await expect(chip(page, 'Home')).toHaveAttribute('aria-pressed', 'true');

    const expectKept = async (): Promise<void> => {
      await expect(amount(page)).toHaveText('₹2,805');
      await expect(page.getByTestId('memo')).toHaveValue('rent share');
      await expect(chip(page, 'Home')).toHaveAttribute('aria-pressed', 'true');
      await expect(page.getByTestId('amount-tile')).toHaveAttribute('data-mode', 'expense');
    };

    const landscape = await setInsets(page, { top: 0, right: 59, bottom: 21, left: 59 });
    await page.setViewportSize({ width: 852, height: 393 });
    await expectKept();
    await expectNoScroll(page);
    await expectKeypadUsable(page, landscape, 44);
    // Typing goes on in landscape.
    await page.getByTestId('key-0').tap();
    await expect(amount(page)).toHaveText('₹28,050');

    await setInsets(page, { top: 59, right: 0, bottom: 34, left: 0 });
    await page.setViewportSize({ width: 393, height: 852 });
    await expect(amount(page)).toHaveText('₹28,050');
    await page.getByTestId('key-backspace').tap();
    await expectKept();
    await page.getByTestId('key-save').tap();
    await expect(page.getByTestId('entry-status')).toHaveText('Saved ₹2,805, Home');
  });
});

test.describe('Chip hit areas on touch', () => {
  for (const vp of [
    { width: 393, height: 852 },
    { width: 375, height: 667 },
    { width: 667, height: 375 },
  ]) {
    test.describe(`${vp.width}×${vp.height}`, () => {
      test.use({ viewport: vp, isMobile: true, hasTouch: true });

      test('every chip answers across 44px of height, and the visual chip is unchanged', async ({ page }) => {
        await page.goto('/lekka/');
        await startFresh(page);
        await expect(chip(page, 'Food')).toBeVisible();
        const res = await page.evaluate(() => {
          const strip = document.querySelector('[data-testid="chips"]')!.getBoundingClientRect();
          const out: { name: string; h: number; top: boolean; bottom: boolean }[] = [];
          for (const el of document.querySelectorAll<HTMLElement>('[data-testid="chips"] .chip')) {
            const r = el.getBoundingClientRect();
            const cx = r.left + Math.min(r.width / 2, 20);
            if (cx < strip.left || cx > strip.right) continue; // scrolled out of view
            const ext = (44 - r.height) / 2;
            const at = (y: number): boolean => document.elementFromPoint(cx, y)?.closest('.chip') === el;
            // Probed 1px inside each end of the 44px span: Chromium's hit test
            // hands the last sub-pixel of a boundary to the element painted on top.
            out.push({
              name: el.textContent ?? '',
              h: r.height,
              top: at(r.top - ext + 1),
              bottom: at(r.bottom + ext - 1),
            });
          }
          return out;
        });
        expect(res.length).toBeGreaterThan(3);
        for (const c of res) {
          expect(c.h, c.name).toBeLessThan(44); // the chip looks as before
          expect({ name: c.name, top: c.top, bottom: c.bottom }).toEqual({ name: c.name, top: true, bottom: true });
        }
      });
    });
  }
});

test.describe('Wide window', () => {
  test('900×700: the Today column is on screen beside the entry card', async ({ page, isMobile }) => {
    test.skip(isMobile, 'wide layout only');
    await page.setViewportSize({ width: 900, height: 700 });
    await page.goto('/lekka/');
    await startFresh(page);
    await expect(page.getByText('Nothing yet today')).toBeVisible();
    const today = await box(page, '.today');
    const entry = await box(page, '.tx__entry');
    const width = await page.evaluate(() => document.documentElement.clientWidth);
    expect(today.x).toBeGreaterThanOrEqual(entry.x + entry.width);
    expect(today.x + today.width).toBeLessThanOrEqual(width);
    expect(today.width).toBeGreaterThanOrEqual(200);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    for (const k of KEYS) expectInside(await box(page, `[data-testid="key-${k}"]`), { x: 0, y: 0, width, height: 700 }, k);
  });

  test('keys are not Tab stops on wide (the keyboard types anywhere), but are on phone', async ({ page, isMobile }) => {
    test.skip(isMobile, 'laptop keyboard');
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/lekka/');
    await startFresh(page);
    for (const k of KEYS) await expect(page.getByTestId(`key-${k}`)).toHaveAttribute('tabindex', '-1');
    // Tab from the chips goes on past the keypad.
    await chip(page, 'Food').focus();
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement?.closest('.keypad') === null)).toBe(true);
    await page.keyboard.type('42');
    await expect(amount(page)).toHaveText('₹42');
    await page.setViewportSize({ width: 393, height: 852 });
    for (const k of KEYS) await expect(page.getByTestId(`key-${k}`)).not.toHaveAttribute('tabindex', /.*/);
  });
});

test('phone: the ⋯ sheet is as tall as its content, with no empty panel under Done', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'phone sheet only');
  await page.goto('/lekka/');
  await startFresh(page);
  await page.getByTestId('options-button').click();
  const sheet = page.getByTestId('options-sheet');
  await expect(sheet).toBeVisible();
  const done = sheet.getByRole('button', { name: 'Done' });
  const vh = page.viewportSize()?.height ?? 0;
  // Once it has slid in (two readings 80 ms apart agree), Done ends within the
  // body's bottom padding (16px plus the home-indicator inset) of the screen's bottom.
  const bottomGap = async (): Promise<number | null> => {
    const a = await done.boundingBox();
    await page.waitForTimeout(80);
    const b = await done.boundingBox();
    return a && b && a.y === b.y ? vh - (b.y + b.height) : null;
  };
  await expect.poll(bottomGap).not.toBeNull();
  const gap = (await bottomGap()) ?? -1;
  expect(gap).toBeGreaterThanOrEqual(8);
  expect(gap).toBeLessThanOrEqual(60);
});

test.describe('⋯ sheet rows', () => {
  /** The sheet slides (phone) or scales (wide) in: wait until it stops moving. */
  async function settled(page: Page): Promise<void> {
    const sheet = page.getByTestId('options-sheet');
    await expect(sheet).toBeVisible();
    await expect
      .poll(async () => {
        const a = await sheet.boundingBox();
        await page.waitForTimeout(80);
        const b = await sheet.boundingBox();
        return !!a && !!b && a.y === b.y && a.height === b.height && a.width === b.width;
      })
      .toBe(true);
  }

  test('Date and Repeat: the whole row opens its control, and the control is 44px tall', async ({ page }) => {
    await page.goto('/lekka/');
    await startFresh(page);
    await page.getByTestId('options-button').click();
    const sheet = page.getByTestId('options-sheet');
    await settled(page);
    const date = sheet.getByLabel('Date');
    const repeat = sheet.getByLabel('Repeat');
    for (const control of [date, repeat]) {
      const row = control.locator('xpath=ancestor::li[1]');
      const r = (await row.boundingBox())!;
      const c = (await control.boundingBox())!;
      expect(r.height).toBeGreaterThanOrEqual(44);
      expect(c.height).toBeGreaterThanOrEqual(44);
      // A tap in the empty middle of the row, away from the label text and the pill.
      await row.click({ position: { x: Math.max(120, (c.x - r.x) / 2), y: r.height / 2 } });
      await expect(control).toBeFocused();
      // Move focus away without Escape, which closes the sheet on some engines.
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await settled(page);
    }
  });
});

test('the numeral is at the centre of the amount tile on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 852 });
  await page.goto('/lekka/');
  await startFresh(page);
  const offset = (): Promise<number> =>
    page.getByTestId('amount-tile').evaluate((tile) => {
      const mid = (el: Element): number => {
        const r = el.getBoundingClientRect();
        return r.top + r.height / 2;
      };
      const num = tile.querySelector('.tile__num');
      return num ? Math.abs(mid(num) - mid(tile)) : Infinity;
    });
  await expect.poll(offset).toBeLessThan(1);
  for (const k of ['1', '2', '3', '4', '5', '6', '7']) await page.getByTestId(`key-${k}`).click();
  await expect(amount(page)).toHaveText('₹12,34,567');
  await expect.poll(offset).toBeLessThan(1);
});

test('⌫ and ✓ are a matching pair, centred with the 0 and their columns, and dim together', async ({ page }) => {
  await page.goto('/lekka/');
  await startFresh(page);
  const back = page.getByTestId('key-backspace');
  const save = page.getByTestId('key-save');
  await expect(back).toHaveAttribute('aria-disabled', 'true');
  await expect(save).toHaveAttribute('aria-disabled', 'true');
  await page.getByTestId('key-5').click();
  await expect(back).not.toHaveAttribute('aria-disabled', 'true');
  await expect(save).not.toHaveAttribute('aria-disabled', 'true');
  const m = await page.evaluate(() => {
    const key = (id: string) => document.querySelector<HTMLElement>(`[data-testid="key-${id}"]`)!;
    const mid = (r: DOMRect) => ({ x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width });
    const disc = getComputedStyle(key('save').querySelector('.key__face')!, '::before');
    return {
      back: mid(key('backspace').querySelector('path')!.getBoundingClientRect()),
      check: mid(key('save').querySelector('svg')!.getBoundingClientRect()),
      disc: parseFloat(disc.width),
      zero: mid(key('0').getBoundingClientRect()),
      seven: mid(key('7').getBoundingClientRect()),
      nine: mid(key('9').getBoundingClientRect()),
    };
  });
  expect(Math.abs(m.back.w - m.disc)).toBeLessThanOrEqual(1);
  for (const el of [m.back, m.check]) expect(Math.abs(el.y - m.zero.y)).toBeLessThanOrEqual(0.5);
  expect(Math.abs(m.back.x - m.seven.x)).toBeLessThanOrEqual(0.5);
  expect(Math.abs(m.check.x - m.nine.x)).toBeLessThanOrEqual(0.5);
  await back.click();
  await expect(back).toHaveAttribute('aria-disabled', 'true');
});

test('the Repeat field shows the focus ring for the keyboard, not after a tap', async ({ page }) => {
  await page.goto('/lekka/');
  await startFresh(page);
  await page.getByTestId('options-button').click();
  const repeat = page.getByTestId('options-sheet').getByLabel('Repeat');
  await expect(repeat).toBeVisible();
  // iOS focuses a tapped select as :focus-visible; focus() from script does the same here.
  await repeat.dispatchEvent('pointerdown');
  await repeat.evaluate((el) => (el as HTMLSelectElement).focus());
  await expect(repeat).toBeFocused();
  await expect(repeat).toHaveCSS('outline-style', 'none');
  // A key brings the ring back, inside the group so nothing cuts it off.
  await page.keyboard.press('Shift');
  await expect(repeat).toHaveCSS('outline-style', 'solid');
  await expect(repeat).toHaveCSS('outline-offset', '-5px');
});

for (const reduced of [false, true]) {
  test(`typing ${reduced ? 'with Reduce Motion: a fill, nothing grows' : 'feels alive: the digit grows, the amount swells, no fill'}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: reduced ? 'reduce' : 'no-preference' });
    await page.goto('/lekka/');
    await startFresh(page);
    const key = page.getByTestId('key-8');
    const box = (await key.boundingBox())!;
    await page.evaluate(() => {
      const calls: string[] = [];
      const animate = Element.prototype.animate;
      Element.prototype.animate = function (this: Element, ...args: Parameters<Element['animate']>) {
        if (this.getAttribute('data-testid') === 'amount') calls.push(JSON.stringify(args[0]));
        return animate.apply(this, args);
      };
      (window as unknown as { __swells: string[] }).__swells = calls;
    });
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await expect(page.getByTestId('amount')).toHaveText('₹8');
    await expect(key.locator('.key__face')).toHaveCSS('transform', reduced ? 'none' : 'matrix(1.35, 0, 0, 1.35, 0, 0)');
    if (!reduced) await expect(key).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    else await expect(key).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    // The key keeps its size, so its neighbours keep theirs to the touch.
    expect(await key.boundingBox()).toEqual(box);
    await page.mouse.up();
    await expect(key).not.toHaveAttribute('data-pressed');
    // Deleting does not swell the amount.
    await page.getByTestId('key-backspace').click();
    await expect(page.getByTestId('amount')).toHaveText('₹0');
    expect(await page.evaluate(() => (window as unknown as { __swells: string[] }).__swells.length)).toBe(reduced ? 0 : 1);
  });
}

test('the longest amounts, which nearly fill the tile, swell less', async ({ page }) => {
  await page.goto('/lekka/');
  await startFresh(page);
  await page.evaluate(() => {
    const swells: unknown[] = [];
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (this: Element, ...args: Parameters<Element['animate']>) {
      if (this.getAttribute('data-testid') === 'amount') swells.push((args[0] as Keyframe[])[0]?.['transform']);
      return animate.apply(this, args);
    };
    (window as unknown as { __swells: unknown[] }).__swells = swells;
  });
  for (let i = 0; i < 9; i++) await page.getByTestId('key-8').click();
  await expect(page.getByTestId('amount')).toHaveText('₹88,88,88,888');
  const swells = await page.evaluate(() => (window as unknown as { __swells: string[] }).__swells);
  // 88,88,888 (7 digits) is 9 characters; 8 and 9 digits are longer.
  expect(swells).toEqual([...Array<string>(7).fill('scale(1.09)'), 'scale(1.03)', 'scale(1.03)']);
});

for (const reduced of [false, true]) {
  test(`saving ${reduced ? 'with Reduce Motion: nothing grows or dips' : 'gulps: the tag grows under the finger, the tile dips, and typing ends it'}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: reduced ? 'reduce' : 'no-preference' });
    await page.goto('/lekka/');
    await startFresh(page);
    // Hold the gulp part-way, so its effect can be read whatever the machine's speed.
    await page.evaluate(() => {
      const gulps: Animation[] = [];
      const animate = Element.prototype.animate;
      Element.prototype.animate = function (this: Element, ...args: Parameters<Element['animate']>) {
        const a = animate.apply(this, args);
        if (this.getAttribute('data-testid') === 'amount-tile') {
          a.pause();
          a.currentTime = 114;
          gulps.push(a);
        }
        return a;
      };
      (window as unknown as { __gulps: Animation[] }).__gulps = gulps;
    });
    const tile = page.getByTestId('amount-tile');
    const scale = (): Promise<number> => tile.evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).a);
    await page.getByTestId('key-4').click();
    const food = page.locator('.chip').first();
    const box = (await food.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await expect(food).toHaveCSS('transform', reduced ? 'none' : 'matrix(1.09, 0, 0, 1.09, 0, 0)');
    if (!reduced) {
      // The strip clips what leaves it: the grown chip still fits.
      const fits = await food.evaluate((el) => {
        const c = el.getBoundingClientRect();
        const strip = el.closest('.chips')!.getBoundingClientRect();
        return c.top >= strip.top && c.left >= strip.left;
      });
      expect(fits).toBe(true);
    }
    await page.mouse.up();
    await expect(tile).toContainText('Saved');
    await expect(food).not.toHaveAttribute('data-pressed');
    expect(await page.evaluate(() => (window as unknown as { __gulps: Animation[] }).__gulps.length)).toBe(reduced ? 0 : 1);
    if (!reduced) expect(await scale()).toBeLessThan(0.98);
    await page.getByTestId('key-7').click();
    await expect(page.getByTestId('amount')).toHaveText('₹7');
    expect(await scale()).toBe(1);
  });
}
