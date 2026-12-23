// Independent spec tests for merge.ts and canonical JSON (docs/core-api.md §13.1, §13.2, §16.6;
// BRIEF §10; decisions #10).
import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { mergeDatasets, pickRecord } from './merge';
// §13.1 does not say which file exports canonicalJson (it sits between merge.ts and backup.ts), so it is
// taken from the index, which re-exports everything.
import { canonicalJson } from './index';
import { seedTags } from './tags';
import type { Dataset, Entry, Series, Tag } from './types';
import { mkDataset, mkEntry, mkSeries, mkTag } from './__spec__/fixtures';

const byId = <T extends { id: string }>(xs: readonly T[]): T[] => [...xs].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
const norm = (ds: Dataset) => ({ tags: byId(ds.tags), entries: byId(ds.entries), series: byId(ds.series) });

describe('canonicalJson', () => {
  it('sorts keys, no whitespace, omits absent keys', () => {
    const e = mkEntry('e1', 'expense', 't', 100, '2026-01-01', { createdAt: 1, updatedAt: 2 });
    expect(canonicalJson(e)).toBe(
      '{"amountMinor":100,"createdAt":1,"date":"2026-01-01","id":"e1","kind":"expense","tagId":"t","updatedAt":2}',
    );
    const t = mkTag('seed-expense-food', 'Food', 'expense', 0, { emoji: '\u{1F354}', updatedAt: 0 });
    expect(canonicalJson(t)).toBe('{"emoji":"\u{1F354}","id":"seed-expense-food","kind":"expense","name":"Food","order":0,"updatedAt":0}');
  });
  it('is independent of property insertion order', () => {
    const a: Series = { id: 's', kind: 'income', tagId: 't', amountMinor: 5, frequency: 'monthly', startDate: mkSeries('x', 'income', 't', 1, 'daily', '2026-01-01').startDate, updatedAt: 3, savingsPct: 20 };
    const b: Series = { savingsPct: 20, updatedAt: 3, startDate: a.startDate, frequency: 'monthly', amountMinor: 5, tagId: 't', kind: 'income', id: 's' };
    expect(canonicalJson(a)).toBe(canonicalJson(b));
    expect(JSON.parse(canonicalJson(a))).toEqual(a);
  });
});

describe('pickRecord / mergeDatasets — the §16.6 table', () => {
  const T = mkTag('t', 'T', 'expense', 0);
  const ent = (updatedAt: number, x: Partial<{ amountMinor: number; deletedAt: number; memo: string }> = {}): Entry =>
    mkEntry('e', 'expense', 't', x.amountMinor ?? 500, '2026-12-01', {
      createdAt: 1, updatedAt, ...(x.deletedAt !== undefined ? { deletedAt: x.deletedAt } : {}),
      ...(x.memo !== undefined ? { memo: x.memo } : {}),
    });
  const merge1 = (local: Entry | null, incoming: Entry | null) =>
    mergeDatasets(mkDataset([T], local ? [local] : []), mkDataset([T], incoming ? [incoming] : []));

  it('absent locally → incoming is added (live or deleted)', () => {
    for (const inc of [ent(100), ent(100, { deletedAt: 100 })]) {
      const r = merge1(null, inc);
      expect(r.dataset.entries).toEqual([inc]);
      expect(r.counts.entries.added).toBe(1);
      expect(r.counts.entries.updated).toBe(0);
    }
  });

  it('newer incoming wins (updated); older incoming loses (unchanged)', () => {
    const r = merge1(ent(100, { amountMinor: 500 }), ent(200, { amountMinor: 700 }));
    expect(r.dataset.entries).toEqual([ent(200, { amountMinor: 700 })]);
    expect(r.counts.entries).toEqual({ added: 0, updated: 1, unchanged: 0 });
    const r2 = merge1(ent(200), ent(100, { amountMinor: 1 }));
    expect(r2.dataset.entries).toEqual([ent(200)]);
    expect(r2.counts.entries).toEqual({ added: 0, updated: 0, unchanged: 1 });
  });

  it('a later delete beats an older edit, and a later edit beats an older delete', () => {
    expect(merge1(ent(150), ent(200, { deletedAt: 200 })).dataset.entries[0]?.deletedAt).toBe(200);
    const revived = merge1(ent(200, { deletedAt: 200 }), ent(250)).dataset.entries[0];
    expect(revived?.deletedAt).toBeUndefined();
    expect(revived?.updatedAt).toBe(250);
    // and the other direction
    expect(merge1(ent(250), ent(200, { deletedAt: 200 })).dataset.entries[0]?.deletedAt).toBeUndefined();
  });

  it('equal updatedAt: the deleted one wins, from either side', () => {
    const live = ent(300);
    const dead = ent(300, { deletedAt: 300 });
    expect(merge1(live, dead).dataset.entries).toEqual([dead]);
    expect(merge1(dead, live).dataset.entries).toEqual([dead]);
    expect(pickRecord(live, dead)).toEqual(dead);
    expect(pickRecord(dead, live)).toEqual(dead);
  });

  it('equal updatedAt, both live: greater canonical JSON wins (memo "b" over "a"), from either side', () => {
    const a = ent(300, { memo: 'a' });
    const b = ent(300, { memo: 'b' });
    expect(merge1(a, b).dataset.entries).toEqual([b]);
    expect(merge1(b, a).dataset.entries).toEqual([b]);
    expect(merge1(b, a).counts.entries.unchanged).toBe(1);
    expect(merge1(a, b).counts.entries.updated).toBe(1);
    // A memo is absent vs present: '{"amountMinor"…,"memo":"a",…}' vs no memo key — compare as strings.
    const none = ent(300);
    const want = canonicalJson(a) > canonicalJson(none) ? a : none;
    expect(pickRecord(a, none)).toEqual(want);
    expect(pickRecord(none, a)).toEqual(want);
  });

  it('equal updatedAt, both deleted: greater canonical JSON wins', () => {
    const x = ent(300, { deletedAt: 300, amountMinor: 9 });
    const y = ent(300, { deletedAt: 300, amountMinor: 10 });
    // '"amountMinor":9' > '"amountMinor":10' as strings ('9' > '1')
    expect(pickRecord(x, y)).toEqual(x);
    expect(pickRecord(y, x)).toEqual(x);
  });

  it('identical records are unchanged', () => {
    const r = merge1(ent(300), ent(300));
    expect(r.counts.entries).toEqual({ added: 0, updated: 0, unchanged: 1 });
    expect(r.dataset.entries).toEqual([ent(300)]);
  });

  it('collections merge independently; result arrays sorted by id', () => {
    const local = mkDataset(
      [mkTag('t2', 'B', 'expense', 1), mkTag('t1', 'A', 'expense', 0)],
      [mkEntry('e9', 'expense', 't1', 1, '2026-01-01'), mkEntry('e1', 'expense', 't1', 1, '2026-01-01')],
      [mkSeries('s1', 'expense', 't1', 1, 'monthly', '2026-01-01')],
    );
    const incoming = mkDataset(
      [mkTag('t0', 'Z', 'income', 0)],
      [mkEntry('e5', 'expense', 't1', 1, '2026-01-01')],
      [mkSeries('s0', 'expense', 't1', 1, 'monthly', '2026-01-01')],
    );
    const r = mergeDatasets(local, incoming);
    expect(r.dataset.tags.map((t) => t.id)).toEqual(['t0', 't1', 't2']);
    expect(r.dataset.entries.map((t) => t.id)).toEqual(['e1', 'e5', 'e9']);
    expect(r.dataset.series.map((t) => t.id)).toEqual(['s0', 's1']);
    expect(r.counts.tags.added).toBe(1);
    expect(r.counts.entries.added).toBe(1);
    expect(r.counts.series.added).toBe(1);
  });

  it('does not mutate its inputs', () => {
    const local = mkDataset([T], [ent(100)]);
    const incoming = mkDataset([T], [ent(200, { amountMinor: 1 })]);
    const snapshot = JSON.stringify([local, incoming]);
    mergeDatasets(local, incoming);
    expect(JSON.stringify([local, incoming])).toBe(snapshot);
  });
});

describe('seed tags across devices (§12.1, §16.6)', () => {
  it('two devices that each ran Start fresh merge to exactly 20 tags', () => {
    const r = mergeDatasets(mkDataset(seedTags()), mkDataset(seedTags()));
    expect(r.dataset.tags).toHaveLength(20);
    expect(r.counts.tags).toEqual({ added: 0, updated: 0, unchanged: 20 });
  });
  it('a rename of a seed tag wins over the untouched seed, from either side', () => {
    const renamed = seedTags().map((t) => (t.id === 'seed-expense-food' ? { ...t, name: 'Eating out', updatedAt: 5000 } : t));
    for (const [a, b] of [[renamed, seedTags()], [seedTags(), renamed]] as const) {
      const r = mergeDatasets(mkDataset(a), mkDataset(b));
      expect(r.dataset.tags).toHaveLength(20);
      expect(r.dataset.tags.find((t) => t.id === 'seed-expense-food')?.name).toBe('Eating out');
    }
  });
  it('a soft-deleted seed tag stays deleted after merging an untouched seed set', () => {
    const del = seedTags().map((t) => (t.id === 'seed-expense-tax' ? { ...t, deletedAt: 10, updatedAt: 10 } : t));
    const r = mergeDatasets(mkDataset(seedTags()), mkDataset(del));
    expect(r.dataset.tags.find((t) => t.id === 'seed-expense-tax')?.deletedAt).toBe(10);
  });
});

describe('merge never touches settings', () => {
  it('has no settings input or output', () => {
    const r = mergeDatasets(mkDataset([]), mkDataset([]));
    expect(Object.keys(r).sort()).toEqual(['counts', 'dataset']);
    expect(Object.keys(r.dataset).sort()).toEqual(['entries', 'series', 'tags']);
  });
});

// ---------------------------------------------------------------------------
// Properties on generated datasets (§13.2)
// ---------------------------------------------------------------------------

const idArb = fc.constantFrom('a', 'b', 'c', 'd', 'e');
const tsArb = fc.integer({ min: 0, max: 4 });

const entryArb: fc.Arbitrary<Entry> = fc
  .tuple(idArb, tsArb, fc.integer({ min: 1, max: 3 }), fc.boolean(), fc.constantFrom('', 'x', 'y'), fc.constantFrom('2026-01-01', '2026-01-02'))
  .map(([id, ts, amount, deleted, memo, date]) =>
    mkEntry(id, 'expense', 't', amount, date, {
      createdAt: 0, updatedAt: ts, ...(deleted ? { deletedAt: ts } : {}), ...(memo !== '' ? { memo } : {}),
    }));
const tagArb: fc.Arbitrary<Tag> = fc
  .tuple(idArb, tsArb, fc.constantFrom('Food', 'Meals'), fc.boolean(), fc.boolean())
  .map(([id, ts, name, deleted, archived]) =>
    mkTag(id, name, 'expense', 0, { updatedAt: ts, ...(deleted ? { deletedAt: ts } : {}), ...(archived ? { archivedAt: 0 } : {}) }));
const seriesArb: fc.Arbitrary<Series> = fc
  .tuple(idArb, tsArb, fc.constantFrom<'monthly' | 'yearly'>('monthly', 'yearly'), fc.boolean())
  .map(([id, ts, f, deleted]) =>
    mkSeries(id, 'expense', 't', 100, f, '2026-01-01', { updatedAt: ts, ...(deleted ? { deletedAt: ts } : {}) }));

const datasetArb: fc.Arbitrary<Dataset> = fc
  .tuple(
    fc.uniqueArray(tagArb, { selector: (t) => t.id, maxLength: 5 }),
    fc.uniqueArray(entryArb, { selector: (e) => e.id, maxLength: 5 }),
    fc.uniqueArray(seriesArb, { selector: (s) => s.id, maxLength: 5 }),
  )
  .map(([tags, entries, series]) => mkDataset(tags, entries, series));

const merged = (a: Dataset, b: Dataset): Dataset => mergeDatasets(a, b).dataset;

describe('merge properties (fast-check)', () => {
  it('idempotent: merge(A, A) = A and merge(merge(A, B), B) = merge(A, B)', async () => {
    await fc.assert(fc.property(datasetArb, datasetArb, (a, b) => {
      expect(norm(merged(a, a))).toEqual(norm(a));
      const ab = merged(a, b);
      expect(norm(merged(ab, b))).toEqual(norm(ab));
      expect(norm(merged(ab, a))).toEqual(norm(ab));
    }), { numRuns: 300 });
  });

  it('commutative: merge(A, B) and merge(B, A) contain the same records', async () => {
    await fc.assert(fc.property(datasetArb, datasetArb, (a, b) => {
      expect(norm(merged(a, b))).toEqual(norm(merged(b, a)));
    }), { numRuns: 500 });
  });

  it('associative', async () => {
    await fc.assert(fc.property(datasetArb, datasetArb, datasetArb, (a, b, c) => {
      expect(norm(merged(merged(a, b), c))).toEqual(norm(merged(a, merged(b, c))));
    }), { numRuns: 500 });
  });

  it('pickRecord is commutative and selects the max of (updatedAt, deleted, canonicalJson)', async () => {
    await fc.assert(fc.property(entryArb, entryArb, (x0, y0) => {
      const x = { ...x0, id: 'same' };
      const y = { ...y0, id: 'same' };
      expect(pickRecord(x, y)).toEqual(pickRecord(y, x));
      const key = (r: Entry): [number, number, string] => [r.updatedAt, r.deletedAt !== undefined ? 1 : 0, canonicalJson(r)];
      const kx = key(x);
      const ky = key(y);
      const xWins = kx[0] !== ky[0] ? kx[0] > ky[0] : kx[1] !== ky[1] ? kx[1] > ky[1] : kx[2] >= ky[2];
      expect(pickRecord(x, y)).toEqual(xWins ? x : y);
    }), { numRuns: 500 });
  });

  it('phone → laptop → phone: no duplicates, no loss, same as a direct merge', async () => {
    await fc.assert(fc.property(datasetArb, datasetArb, (phone, laptop) => {
      const laptopAfter = merged(laptop, phone); // phone backup restored on laptop
      const phoneAfter = merged(phone, laptopAfter); // laptop backup restored on phone
      for (const k of ['tags', 'entries', 'series'] as const) {
        const ids = phoneAfter[k].map((r) => r.id);
        expect(new Set(ids).size).toBe(ids.length);
        const union = new Set([...phone[k].map((r) => r.id), ...laptop[k].map((r) => r.id)]);
        expect([...ids].sort()).toEqual([...union].sort());
        // result arrays sorted by id
        expect(ids).toEqual([...ids].sort());
      }
      expect(norm(phoneAfter)).toEqual(norm(merged(phone, laptop)));
      expect(norm(laptopAfter)).toEqual(norm(phoneAfter));
    }), { numRuns: 400 });
  });

  it('never removes a record; the winner always has the max updatedAt', async () => {
    await fc.assert(fc.property(datasetArb, datasetArb, (a, b) => {
      const m = merged(a, b);
      for (const k of ['tags', 'entries', 'series'] as const) {
        const out = new Map<string, { updatedAt: number }>(m[k].map((r) => [r.id, r]));
        for (const r of [...a[k], ...b[k]]) {
          const w = out.get(r.id);
          expect(w).toBeDefined();
          expect(w?.updatedAt ?? -1).toBeGreaterThanOrEqual(r.updatedAt);
        }
      }
    }), { numRuns: 300 });
  });

  it('counts: added = ids new to local; updated + unchanged covers the shared ids', async () => {
    await fc.assert(fc.property(datasetArb, datasetArb, (local, incoming) => {
      const r = mergeDatasets(local, incoming);
      for (const k of ['tags', 'entries', 'series'] as const) {
        const localIds = new Set(local[k].map((x) => x.id));
        const shared = incoming[k].filter((x) => localIds.has(x.id));
        expect(r.counts[k].added).toBe(incoming[k].filter((x) => !localIds.has(x.id)).length);
        const changed = shared.filter((x) => {
          const l = local[k].find((y) => y.id === x.id);
          return l !== undefined && canonicalJson(r.dataset[k].find((y) => y.id === x.id) as Entry) !== canonicalJson(l as Entry);
        }).length;
        expect(r.counts[k].updated).toBe(changed);
      }
    }), { numRuns: 300 });
  });
});
