// Seeded generator of a SYNTHETIC Nudget export pair (expenses + incomes) in
// the old app's format (BRIEF §9.1), for import tests and benchmarks. Every
// memo, tag and amount is invented. Nothing real goes in here.
//
// Library use (tests):  import { generateNudgetFixture } from '../../scripts/gen-nudget-fixture.mjs'
// CLI:                  node scripts/gen-nudget-fixture.mjs [rows] [seed] [outDir]
//                       writes nudget-expenses.csv and nudget-incomes.csv to outDir
//                       (default: the OS temp dir; never commit large outputs).

import { pathToFileURL } from 'node:url';

const EXPENSE_TAGS = ['Food', 'Groceries', 'Transport', 'Fun', 'Shopping', 'Health', 'Gift', 'Home', 'Travel', 'Coffee'];
const ONE_OFF_MEMOS = [
  '', '', '', 'Lunch', 'Dinner, with friends', 'Weekly shop', 'Taxi, airport', 'Snacks', 'Pharmacy',
  'Tickets', 'Parking', 'Stationery, misc', 'Repairs', 'Book', 'Haircut',
];
// Repeating items: [kind, tag, memo, monthly amount text | { yearly rupees }, first month, last month | null, gapAt | null]
// Months are offsets from the first month of the file; null last = reaches the newest month.
const SERIES = [
  ['income', 'Salary', 'Monthly pay', '85000', 0, null, null],
  ['income', 'Interest', 'Deposit', { yearly: 7300 }, 6, null, null],
  ['income', 'Freelance', 'Retainer', '12000', 10, 30, null],
  ['expense', 'Home', 'Rent', '22000', 0, 35, null],
  ['expense', 'Home', 'Rent', '24500', 36, null, null], // amount change
  ['expense', 'Home', 'Broadband', '999', 0, null, 20], // gap at month 20
  ['expense', 'Fun', 'Streaming', { yearly: 1499 }, 3, null, null],
  ['expense', 'Fun', 'Music', { yearly: 1189 }, 12, 40, null],
  ['expense', 'Health', 'Gym membership', '1800', 5, 25, 15],
  ['expense', 'Insurance', 'Health cover', { yearly: 18250 }, 0, null, null],
  ['expense', 'Utilities', 'Electricity plan', '1400', 2, null, null],
  ['expense', 'Utilities', 'Phone plan', '599', 0, null, null],
  ['expense', 'Education', 'Course', '3000', 20, 26, null],
  ['expense', 'Education', 'Course', '3000', 20, 26, null], // an identical parallel item
];

/** mulberry32: small, fast, seeded. */
function prng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pad = (n, w = 2) => String(n).padStart(w, '0');

function stamp(ms) {
  const d = new Date(ms);
  return (
    `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ` +
    `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())} +0000`
  );
}

/** A monthly share of a yearly amount, written the way the old app does: ~38 decimals, not exactly yearly/12. */
function shareText(yearlyRupees) {
  const SCALE = 10n ** 38n;
  // yearly × 365.0003 / (12 × 365): close to yearly/12 but not equal (decisions #7).
  const num = BigInt(yearlyRupees) * 3650003n * SCALE;
  const den = 12n * 3650000n;
  const v = num / den;
  const int = v / SCALE;
  const frac = (v % SCALE).toString().padStart(38, '0');
  return `${int}.${frac}`;
}

/**
 * Generates an export pair.
 * @param {{ rows?: number, seed?: number, startYear?: number, startMonth?: number, months?: number, tzOffsetMinutes?: number }} [opts]
 *   tzOffsetMinutes: the old app's fixed local offset (default 330 = Asia/Kolkata, which has no DST).
 * @returns {{ expenses: string, incomes: string, rowCount: number }}
 */
export function generateNudgetFixture(opts = {}) {
  const rows = opts.rows ?? 5500;
  const rand = prng(opts.seed ?? 7);
  const startYear = opts.startYear ?? 2021;
  const startMonth = opts.startMonth ?? 1;
  const months = opts.months ?? 60;
  const off = (opts.tzOffsetMinutes ?? 330) * 60_000;
  const localMidnightFirst = (i) => Date.UTC(startYear, startMonth - 1 + i, 1) - off;

  const exp = [];
  const inc = [];
  for (const [kind, tag, memo, amount, first, last, gap] of SERIES) {
    const end = last ?? months - 1;
    const text = typeof amount === 'string' ? amount : shareText(amount.yearly);
    for (let i = first; i <= Math.min(end, months - 1); i++) {
      if (i === gap) continue;
      // Trailing spaces and a stray U+FE0F, as left behind when the old app stripped emoji.
      const t = `${tag}${rand() < 0.5 ? '\uFE0F' : ''} `;
      (kind === 'income' ? inc : exp).push([localMidnightFirst(i), text, t, memo]);
    }
  }
  const startMs = localMidnightFirst(0);
  const span = localMidnightFirst(months) - startMs;
  while (exp.length + inc.length < rows) {
    const income = rand() < 0.03;
    // Never exactly local midnight: whole seconds, offset by at least one second.
    const ms = startMs + 1000 + Math.floor((rand() * (span - 2000)) / 1000) * 1000;
    const atMidnight = (ms + off) % 86_400_000 === 0;
    const when = atMidnight ? ms + 1000 : ms;
    if (income) {
      inc.push([when, String(500 + Math.floor(rand() * 20000)), rand() < 0.5 ? 'Bonus ' : 'Gift\uFE0F ', rand() < 0.5 ? '' : 'Thanks, again']);
    } else {
      const tag = EXPENSE_TAGS[Math.floor(rand() * EXPENSE_TAGS.length)];
      const whole = 10 + Math.floor(rand() * 3000);
      const amount = rand() < 0.1 ? `${whole}.${pad(Math.floor(rand() * 100))}` : String(whole);
      const memo = ONE_OFF_MEMOS[Math.floor(rand() * ONE_OFF_MEMOS.length)];
      exp.push([when, amount, `${tag}${rand() < 0.3 ? '\uFE0F' : ''}${rand() < 0.5 ? ' ' : '  '}`, memo]);
    }
  }
  const render = (header, list) =>
    [header, ...list.sort((a, b) => b[0] - a[0]).map(([ms, amt, tag, memo]) => `${stamp(ms)},${amt},${tag},${memo}`)].join(
      '\n',
    ) + '\n';
  return {
    expenses: render('DATE, COST, TAG, MEMO', exp),
    incomes: render('START DATE, AMOUNT, TAG, MEMO', inc),
    rowCount: exp.length + inc.length,
  };
}

const isMain = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const [{ writeFileSync }, { join }, { tmpdir }] = await Promise.all([
    import('node:fs'),
    import('node:path'),
    import('node:os'),
  ]);
  const rows = Number(process.argv[2] ?? 5500);
  const seed = Number(process.argv[3] ?? 7);
  const outDir = process.argv[4] ?? tmpdir();
  const { expenses, incomes, rowCount } = generateNudgetFixture({ rows, seed });
  writeFileSync(join(outDir, 'nudget-expenses.csv'), expenses);
  writeFileSync(join(outDir, 'nudget-incomes.csv'), incomes);
  console.log(`gen-nudget-fixture: ${rowCount} rows written to ${outDir}`);
}
