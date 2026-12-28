// The colour themes (docs/design.md §2.2, decisions #29): the one place their
// colours are written. Lekka's own are in src/ui/tokens.css; a theme lists what
// it changes, and takes the rest from there.
//
// Run: node scripts/make-themes.mjs   (writes src/ui/themes.css; the output is
// committed, and src/ui/themes.test.ts fails if it is out of date)
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const THEMES = {
  nudget: {
    light: {
      bg: '#ffffff',
      surface: '#f5f5f8',
      'surface-2': '#e9e9ef',
      sheet: '#ffffff',
      'sheet-group': '#f5f5f8',
      'sheet-fill': '#e9e9ef',
      'label-1': '#413d54',
      'label-2': '#5b576c',
      'label-3': '#676378',
      accent: '#7450e0',
      'accent-pressed': '#6240c8',
      'accent-tint': '#f0ebfe',
      'on-accent': '#ffffff',
      expense: '#00735a',
      'expense-tint': '#d3f8ee',
      income: '#006f91',
      'income-tint': '#d6f4fd',
      under: '#00735a',
      'under-tint': '#d3f8ee',
      'tile-e': '#00f2b6',
      'tile-e-ink': '#413d54',
      'tile-i': '#00ccff',
      'tile-i-ink': '#413d54',
      'chip-edge': 'inset 0 0 0 1px #413d54',
      'chip-bg': '#ffffff',
      'tile-shadow': '0 6px 18px rgb(0 0 0 / 0.1)',
    },
    dark: {
      bg: '#000000',
      surface: '#161618',
      'surface-2': '#262629',
      sheet: '#161618',
      'sheet-group': '#262629',
      'sheet-fill': '#343438',
      'label-1': '#f5fef4',
      'label-2': '#a9ada9',
      'label-3': '#969a96',
      accent: '#a78cf7',
      'accent-pressed': '#8f70ee',
      'accent-tint': '#352b57',
      'on-accent': '#0e0a1c',
      expense: '#00d9aa',
      'expense-tint': '#083d32',
      income: '#33c4f2',
      'income-tint': '#0b3a4a',
      under: '#00d9aa',
      'under-tint': '#083d32',
      'tile-e': '#00cca0',
      'tile-e-ink': '#f5fef4',
      'tile-i': '#00afe5',
      'tile-i-ink': '#f5fef4',
      'chip-edge': 'inset 0 0 0 1px #f5fef4',
      'chip-bg': '#000000',
    },
  },
  coffee: {
    light: {
      'label-4': 'rgb(70 50 30 / 0.3)',
      bg: '#f5eee5',
      surface: '#fffbf5',
      'surface-2': '#ebe1d4',
      sheet: '#f5eee5',
      'sheet-group': '#fffbf5',
      'sheet-fill': '#ebe1d4',
      'label-1': '#2a1a10',
      'label-2': '#5f4a3a',
      'label-3': '#6b5646',
      fill: 'rgb(125 95 65 / 0.13)',
      'fill-selected': 'rgb(125 95 65 / 0.17)',
      thumb: '#fffbf5',
      accent: '#87471a',
      'accent-pressed': '#6e3811',
      'accent-tint': '#f3dcc4',
      'on-accent': '#ffffff',
      expense: '#87471a',
      'expense-tint': '#f3dcc4',
      income: '#2c663b',
      'income-tint': '#dfead7',
      danger: '#b32a1b',
      'danger-tint': '#f8e0da',
    },
    dark: {
      bg: '#120d0a',
      surface: '#231b16',
      'surface-2': '#322821',
      sheet: '#231b16',
      'sheet-group': '#322821',
      'sheet-fill': '#42362d',
      'label-1': '#f8efe5',
      'label-2': '#bda999',
      'label-3': '#a89483',
      fill: 'rgb(165 130 100 / 0.22)',
      'fill-selected': 'rgb(245 215 185 / 0.13)',
      thumb: '#5e4c3f',
      accent: '#e8ab72',
      'accent-pressed': '#d2935a',
      'accent-tint': '#4a3322',
      'on-accent': '#1d110a',
      expense: '#e8ab72',
      'expense-tint': '#4a3322',
      income: '#86d197',
      'income-tint': '#263a2a',
    },
  },
  silk: {
    light: {
      bg: '#f8f0f4',
      surface: '#ffffff',
      'surface-2': '#eee3e9',
      sheet: '#f8f0f4',
      'sheet-group': '#ffffff',
      'sheet-fill': '#eee3e9',
      'label-1': '#24101b',
      'label-2': '#604a56',
      'label-3': '#6c5662',
      fill: 'rgb(130 95 115 / 0.12)',
      'fill-selected': 'rgb(130 95 115 / 0.16)',
      accent: '#9a1c5c',
      'accent-pressed': '#7f1249',
      'accent-tint': '#f8d9e7',
      'on-accent': '#ffffff',
      expense: '#9a1c5c',
      'expense-tint': '#f8d9e7',
      income: '#785400',
      'income-tint': '#f7e3ab',
      under: '#167645',
      'under-tint': '#e2f0e8',
    },
    dark: {
      bg: '#10080c',
      surface: '#22151c',
      'surface-2': '#32212a',
      sheet: '#22151c',
      'sheet-group': '#32212a',
      'sheet-fill': '#432f39',
      'label-1': '#faeff5',
      'label-2': '#bda5b1',
      'label-3': '#a8909c',
      fill: 'rgb(165 120 145 / 0.22)',
      'fill-selected': 'rgb(250 210 230 / 0.13)',
      thumb: '#5f4652',
      accent: '#f791bd',
      'accent-pressed': '#e272a4',
      'accent-tint': '#4d2438',
      'on-accent': '#220a16',
      expense: '#f791bd',
      'expense-tint': '#4d2438',
      income: '#ecc35c',
      'income-tint': '#403417',
      under: '#3fd68c',
      'under-tint': '#223a30',
      danger: '#ff8a5e',
      'danger-tint': '#43261c',
    },
  },
  monsoon: {
    light: {
      bg: '#ebeef1',
      surface: '#ffffff',
      'surface-2': '#dde2e7',
      sheet: '#ebeef1',
      'sheet-group': '#ffffff',
      'sheet-fill': '#dde2e7',
      'label-1': '#121a22',
      'label-2': '#4a5662',
      'label-3': '#55616d',
      fill: 'rgb(95 115 135 / 0.13)',
      'fill-selected': 'rgb(95 115 135 / 0.17)',
      accent: '#3a566f',
      'accent-pressed': '#2b4358',
      'accent-tint': '#d0dce7',
      'on-accent': '#ffffff',
      expense: '#3a566f',
      'expense-tint': '#d0dce7',
      income: '#35691f',
      'income-tint': '#dfecd5',
    },
    dark: {
      bg: '#0a0e12',
      surface: '#182027',
      'surface-2': '#252f38',
      sheet: '#182027',
      'sheet-group': '#252f38',
      'sheet-fill': '#34404b',
      'label-1': '#eff3f7',
      'label-2': '#a4b0bb',
      'label-3': '#939fab',
      fill: 'rgb(110 130 150 / 0.24)',
      'fill-selected': 'rgb(210 228 245 / 0.12)',
      thumb: '#4c5a67',
      accent: '#a3bfd8',
      'accent-pressed': '#86a5c1',
      'accent-tint': '#2b3d4e',
      'on-accent': '#0b151e',
      expense: '#a3bfd8',
      'expense-tint': '#2b3d4e',
      income: '#93d47c',
      'income-tint': '#26391f',
    },
  },
  kgf: {
    light: {
      'label-4': 'rgb(70 50 30 / 0.3)',
      bg: '#dccfb9',
      surface: '#f1e8d8',
      'surface-2': '#d3c4ab',
      sheet: '#dccfb9',
      'sheet-group': '#f1e8d8',
      'sheet-fill': '#d3c4ab',
      'label-1': '#120b05',
      'label-2': '#44372a',
      'label-3': '#4b3e30',
      fill: 'rgb(120 90 50 / 0.16)',
      'fill-selected': 'rgb(120 90 50 / 0.2)',
      thumb: '#fbf3e4',
      accent: '#693c00',
      'accent-pressed': '#502d00',
      'accent-tint': '#e8c98f',
      'on-accent': '#fff6e6',
      expense: '#1c130b',
      'expense-tint': '#c2ad8c',
      income: '#7a4300',
      'income-tint': '#efc374',
      under: '#2c4f26',
      'under-tint': '#d2d8b8',
      danger: '#8a2412',
      'danger-tint': '#e8c6b0',
      'tile-e': '#17110b',
      'tile-e-ink': '#f1dfc0',
      'tile-i': '#e9b24c',
      'tile-i-ink': '#17110b',
    },
    dark: {
      bg: '#030201',
      surface: '#16110c',
      'surface-2': '#251d15',
      sheet: '#16110c',
      'sheet-group': '#251d15',
      'sheet-fill': '#372b20',
      'label-1': '#f7ead5',
      'label-2': '#b3a28b',
      'label-3': '#9d8d77',
      fill: 'rgb(160 125 80 / 0.22)',
      'fill-selected': 'rgb(240 200 140 / 0.14)',
      thumb: '#5c4a35',
      accent: '#e59a35',
      'accent-pressed': '#c47f22',
      'accent-tint': '#40290f',
      'on-accent': '#140b02',
      expense: '#dcc6a3',
      'expense-tint': '#33281b',
      income: '#f3a93c',
      'income-tint': '#4d2f0a',
      under: '#a3b87c',
      'under-tint': '#2a2e1a',
      danger: '#e8765a',
      'danger-tint': '#3d2016',
    },
  },
  ink: {
    light: {
      bg: '#f3f3f3',
      surface: '#ffffff',
      'surface-2': '#e6e6e6',
      sheet: '#f3f3f3',
      'sheet-group': '#ffffff',
      'sheet-fill': '#e6e6e6',
      'label-1': '#0a0a0a',
      'label-2': '#525252',
      'label-3': '#5f5f5f',
      accent: '#161616',
      'accent-pressed': '#000000',
      'accent-tint': '#dedede',
      'on-accent': '#ffffff',
      expense: '#161616',
      'expense-tint': '#dedede',
    },
    dark: {
      'knob-on': '#1c1c1c',
      bg: '#000000',
      surface: '#171717',
      'surface-2': '#262626',
      sheet: '#171717',
      'sheet-group': '#262626',
      'sheet-fill': '#343434',
      'label-1': '#f7f7f7',
      'label-2': '#ababab',
      'label-3': '#979797',
      accent: '#f0f0f0',
      'accent-pressed': '#cfcfcf',
      'accent-tint': '#363636',
      'on-accent': '#0a0a0a',
      expense: '#f0f0f0',
      'expense-tint': '#363636',
    },
  },
  // The Bear app's own colours, read from its screens (decisions #34): red in
  // light, blue in dark. Text actions are graphite in light, so that only a
  // destructive one is red.
  graphite: {
    light: {
      bg: '#ffffff',
      surface: '#f4f4f5',
      'surface-2': '#e6e7e8',
      sheet: '#ffffff',
      'sheet-group': '#f4f4f5',
      'sheet-fill': '#e6e7e8',
      'label-1': '#3a3a3a',
      'label-2': '#58595b',
      'label-3': '#606060',
      accent: '#d24145',
      'accent-pressed': '#b13236',
      'accent-tint': '#fbe6e6',
      'on-accent': '#ffffff',
      action: '#2d3235',
      expense: '#2d3235',
      'expense-tint': '#dfe1e2',
      income: '#23703f',
      'income-tint': '#ddefe2',
      danger: '#b8272c',
      'danger-tint': '#fbe6e6',
      'tile-e': '#d24145',
      'tile-e-ink': '#ffffff',
      'tile-i': '#2d3235',
      'tile-i-ink': '#ffffff',
      'chip-bg': '#ffffff',
    },
    dark: {
      bg: '#1d1e20',
      surface: '#2c2d2f',
      'surface-2': '#3a3b3d',
      sheet: '#2c2d2f',
      'sheet-group': '#3a3b3d',
      'sheet-fill': '#48494c',
      'label-1': '#cdd9e3',
      'label-2': '#b4b6b8',
      'label-3': '#a5a6a6',
      thumb: '#5b5c5f',
      accent: '#4fa6e4',
      'accent-pressed': '#3c8fcb',
      'accent-tint': '#1f374c',
      'on-accent': '#14181d',
      expense: '#cdd9e3',
      'expense-tint': '#434549',
      income: '#7fd49b',
      'income-tint': '#294535',
      danger: '#f58a8b',
      'danger-tint': '#4c2f30',
      'tile-e': '#4fa6e4',
      'tile-e-ink': '#14181d',
      'tile-i': '#404246',
      'tile-i-ink': '#ffffff',
    },
  },
};

const at = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));

/** The custom properties in the block that `selector` opens in tokens.css. */
function block(css, selector) {
  const start = css.indexOf(`\n${selector} {`);
  if (start < 0) throw new Error(`tokens.css has no ${selector} block`);
  const body = css.slice(start, css.indexOf('\n}', start)).replace(/\/\*[\s\S]*?\*\//g, '');
  return Object.fromEntries([...body.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
}

const alpha = (hex, a) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(' ')} / ${a})`;

/** Every colour a theme sets, in both modes. 'lekka' gives tokens.css's own. */
export function themeTokens() {
  const css = readFileSync(at('src/ui/tokens.css'), 'utf8');
  const light = block(css, ':root');
  const base = { light, dark: { ...light, ...block(css, ':root[data-theme="dark"]') } };
  // A token set in one mode is set in both, or the light value would show in dark.
  const keys = new Set(Object.values(THEMES).flatMap((t) => [...Object.keys(t.light), ...Object.keys(t.dark)]));
  const out = {};
  for (const [id, theme] of Object.entries({ lekka: { light: {}, dark: {} }, ...THEMES })) {
    out[id] = {};
    for (const mode of ['light', 'dark']) {
      const own = theme[mode];
      const t = Object.fromEntries([...keys].map((k) => [k, own[k] ?? base[mode][k]]));
      t.under = own.under ?? t.income;
      t['under-tint'] = own['under-tint'] ?? t['income-tint'];
      t['tile-e'] = own['tile-e'] ?? t['expense-tint'];
      t['tile-e-ink'] = own['tile-e-ink'] ?? t.expense;
      t['tile-i'] = own['tile-i'] ?? t['income-tint'];
      t['tile-i-ink'] = own['tile-i-ink'] ?? t.income;
      // On a solid tile the small text takes the numeral's colour.
      t['tile-sub'] = own['tile-e'] ? 'currentColor' : t['label-2'];
      t['tile-faint'] = own['tile-e'] ? 'currentColor' : t['label-3'];
      // Accent-coloured words that act; the accent itself unless a theme parts them.
      t.action = own.action ?? t.accent;
      t['focus-ring'] = t.accent;
      const glass = own['sheet-group'] ?? base[mode]['sheet-group'];
      t['glass-bg'] = alpha(glass, mode === 'light' ? 0.8 : 0.74);
      t['glass-solid'] = glass;
      out[id][mode] = t;
    }
  }
  return out;
}

const SWATCH = ['bg', 'tile-e', 'tile-e-ink', 'tile-i', 'tile-i-ink'];

export function themesCss() {
  const rule = (selector, tokens, keys, pad = '') =>
    `${pad}${selector} {\n${keys.map((k) => `${pad}  --${k}: ${tokens[k]};\n`).join('')}${pad}}\n`;
  const light = [];
  const system = [];
  const dark = [];
  for (const [id, t] of Object.entries(themeTokens())) {
    const add = (root, sel, keys) => {
      light.push(rule(root ? `:root${sel}` : sel, t.light, keys));
      system.push(rule(`:root:not([data-theme="light"])${root ? '' : ' '}${sel}`, t.dark, keys, '  '));
      dark.push(rule(`:root[data-theme="dark"]${root ? '' : ' '}${sel}`, t.dark, keys));
    };
    if (id !== 'lekka') add(true, `[data-palette="${id}"]`, Object.keys(t.light));
    // The picker's previews (ThemePicker.tsx) show every theme in the current mode.
    add(false, `.swatch[data-palette="${id}"]`, SWATCH);
  }
  return `/* Generated by scripts/make-themes.mjs. Do not edit: change the colours there.
   A theme is <html data-palette>; light and dark work as in tokens.css. */

${light.join('\n')}
@media (prefers-color-scheme: dark) {
${system.join('\n')}}

${dark.join('\n')}
@media (prefers-contrast: more) {
  /* As in tokens.css, over the themes' selectors. */
  :root:root:root:root {
    --label-3: var(--label-2);
  }
}
`;
}

/** What is committed. */
export function committedCss() {
  return readFileSync(at('src/ui/themes.css'), 'utf8');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) writeFileSync(at('src/ui/themes.css'), themesCss());
