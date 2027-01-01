import { describe, expect, it } from 'vitest';
import { defaultSettings, type Dataset, type Entry, type LocalDate } from '../core/types';
import { parseBackup, serializeBackup } from '../core/backup';
import { editEntry, makePlace, placeEntry } from '../core/ops';
import { mapsUrl, roughly, safariKind } from './location';

const entry: Entry = {
  id: 'e1',
  kind: 'expense',
  tagId: 't1',
  amountMinor: 28000,
  date: '2027-01-01' as LocalDate,
  createdAt: 1000,
  updatedAt: 1000,
};
const ds = (e: Entry): Dataset => ({
  tags: [{ id: 't1', name: 'Food', kind: 'expense', order: 0, updatedAt: 1 }],
  entries: [e],
  series: [],
});
const settings = { ...defaultSettings('dev'), saveLocation: true };

describe('place', () => {
  it('rounds to about a metre and refuses nonsense', () => {
    expect(makePlace(12.34567891, -65.43210987, 18.4)).toEqual({ lat: 12.34568, lng: -65.43211, acc: 18 });
    for (const bad of [[91, 0, 1], [0, 181, 1], [0, 0, -1], [NaN, 0, 1], ['1', 0, 1], [0, 0, Infinity], [0, 0, undefined]]) {
      expect(makePlace(bad[0], bad[1], bad[2])).toBeUndefined();
    }
  });

  it('survives an edit and bumps updatedAt, so a merge keeps it', () => {
    const p = makePlace(12.3, 65.4, 10);
    if (!p) throw new Error('no place');
    const placed = placeEntry(entry, p, 1000);
    expect(placed.updatedAt).toBe(1001);
    expect(editEntry(placed, { amountMinor: 100 }, 2000).place).toEqual(p);
  });

  it('round-trips through a backup, byte for byte', () => {
    const p = makePlace(12.3, 65.4, 10);
    if (!p) throw new Error('no place');
    const text = serializeBackup(ds({ ...entry, place: p }), settings, 5);
    const r = parseBackup(text);
    if (!r.ok) throw new Error('not parsed');
    expect(r.value.entries[0]?.place).toEqual(p);
    expect(r.value.settings.saveLocation).toBe(true);
    expect(serializeBackup(r.value, r.value.settings, 5)).toBe(text);
  });

  it('never stops a restore: absent or damaged, it is left out', () => {
    const plain = serializeBackup(ds(entry), defaultSettings('dev'), 5);
    expect(plain).not.toMatch(/place|saveLocation/);
    for (const bad of [null, 'x', [], {}, { lat: 200, lng: 0, acc: 1 }]) {
      const json = JSON.parse(plain) as { entries: Record<string, unknown>[]; settings: Record<string, unknown> };
      Object.assign(json.entries[0] ?? {}, { place: bad });
      json.settings['saveLocation'] = 'yes';
      const r = parseBackup(JSON.stringify(json));
      if (!r.ok) throw new Error('refused');
      expect('place' in (r.value.entries[0] ?? {})).toBe(false);
      expect('saveLocation' in r.value.settings).toBe(false);
    }
  });
});

describe('map link', () => {
  it('carries only the coordinates', () => {
    expect(mapsUrl({ lat: 12.3, lng: -65.4, acc: 10 })).toBe(
      'https://www.google.com/maps/search/?api=1&query=12.3%2C-65.4',
    );
  });
  it('says so when the place is only roughly known', () => {
    const at = (acc: number) => roughly({ lat: 0, lng: 0, acc });
    expect([at(40), at(499), at(520), at(900), at(949), at(3200)]).toEqual([
      undefined, undefined, 'within 600 m', 'within 900 m', 'within 1 km', 'within 3 km',
    ]);
  });
});

describe('safariKind', () => {
  const ios = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)';
  const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)';
  it.each([
    [ios, 5, 'phone'], // a Home Screen app
    [`${ios} Version/26.0 Mobile/15E148 Safari/604.1`, 5, 'phone'],
    [`${ios} CriOS/140.0 Mobile/15E148 Safari/604.1`, 5, null],
    [`${mac} Version/26.0 Safari/605.1.15`, 0, 'mac'],
    [`${mac} Version/26.0 Safari/605.1.15`, 5, 'phone'], // iPad
    [`${mac} Chrome/140.0 Safari/537.36`, 0, null],
    ['Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0', 0, null],
  ])('%s', (ua, touch, want) => {
    expect(safariKind(ua, touch)).toBe(want);
  });
});
