import { describe, expect, it } from 'vitest';
import { committedCss, themesCss, themeTokens, type Tokens } from '../../scripts/make-themes.mjs';
import { PALETTES } from '../core/types';
import { CHROME } from '../state/theme';

const tokens = themeTokens();
const cases = PALETTES.flatMap((id) => (['light', 'dark'] as const).map((mode) => [id, mode] as const));
const of = (id: string, mode: 'light' | 'dark'): Tokens => {
  const t = tokens[id]?.[mode];
  if (!t) throw new Error(`no theme ${id}`);
  return t;
};

function luminance(hex: string): number {
  const [r = 0, g = 0, b = 0] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi = 0, lo = 0] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe('colour themes', () => {
  it('themes.css is what scripts/make-themes.mjs writes', () => {
    expect(committedCss()).toBe(themesCss());
  });

  it('every theme has colours, in the same order', () => {
    expect(Object.keys(tokens)).toEqual([...PALETTES]);
  });

  it.each(cases)('%s %s: the browser chrome matches the page', (id, mode) => {
    expect(CHROME[id][mode]).toBe(of(id, mode)['bg']);
  });

  it.each(cases)('%s %s: text has 4.5:1 contrast', (id, mode) => {
    const t = of(id, mode);
    const pairs: [string, string][] = [
      ...['label-1', 'label-2', 'label-3', 'accent', 'action', 'expense', 'income', 'under', 'danger'].flatMap(
        (text): [string, string][] => [[text, 'bg'], [text, 'surface']],
      ),
      ['action', 'accent-tint'],
      ['expense', 'expense-tint'],
      ['income', 'income-tint'],
      ['under', 'under-tint'],
      ['danger', 'danger-tint'],
      ['on-accent', 'accent'],
      ['label-2', 'expense-tint'],
      ['label-2', 'income-tint'],
      ['tile-e-ink', 'tile-e'],
      ['tile-i-ink', 'tile-i'],
    ];
    const low = pairs
      .filter(([text, on]) => contrast(t[text] ?? '', t[on] ?? '') < 4.5)
      .map(([text, on]) => `${text} on ${on}`);
    const kept: Record<string, string[]> = {
      // Its own dark tiles have white text: kept as the original (decisions #29).
      'nudget dark': ['tile-e-ink on tile-e', 'tile-i-ink on tile-i'],
      // The red is Bear's own (4.2:1): tab bar and icons only, never text actions (decisions #34).
      'graphite light': ['accent on surface'],
    };
    expect(low).toEqual(kept[`${id} ${mode}`] ?? []);
  });
});
