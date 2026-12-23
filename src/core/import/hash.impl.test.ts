import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { sha256Hex, stableId, utf8Bytes } from './hash';

const UUID_V8 = /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('sha256 (FIPS 180-4 test vectors)', () => {
  it.each([
    ['', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'],
    ['abc', 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'],
    [
      'abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq',
      '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1',
    ],
    [
      'abcdefghbcdefghicdefghijdefghijkefghijklfghijklmghijklmnhijklmnoijklmnopjklmnopqklmnopqrlmnopqrsmnopqrstnopqrstu',
      'cf5b16a778af8380036ce59e7b0492370b249b11e8f07a51afac45037afee9d1',
    ],
    ['The quick brown fox jumps over the lazy dog', 'd7a8fbb307d7809469ca9abcb0082e4f8d5651e46d3cdb762d02d0bf37c9e592'],
  ])('%j', (input, digest) => {
    expect(sha256Hex(input)).toBe(digest);
  });

  it('one million "a"', () => {
    expect(sha256Hex('a'.repeat(1_000_000))).toBe('cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0');
  });

  it('hashes every padding boundary length without error (55, 56, 63, 64, 65 bytes)', () => {
    const seen = new Set<string>();
    for (const n of [55, 56, 63, 64, 65, 119, 120]) seen.add(sha256Hex('x'.repeat(n)));
    expect(seen.size).toBe(7);
  });
});

describe('utf8Bytes', () => {
  it('encodes 1-, 2-, 3- and 4-byte characters', () => {
    expect([...utf8Bytes('aé€😀')]).toEqual([0x61, 0xc3, 0xa9, 0xe2, 0x82, 0xac, 0xf0, 0x9f, 0x98, 0x80]);
  });
  it('replaces lone surrogates with U+FFFD', () => {
    expect([...utf8Bytes('\uD800x')]).toEqual([0xef, 0xbf, 0xbd, 0x78]);
    expect([...utf8Bytes('\uDC00')]).toEqual([0xef, 0xbf, 0xbd]);
  });
});

describe('stableId', () => {
  it('is UUID-shaped (RFC 9562 version 8, variant 10)', () => {
    expect(stableId('entry', ['expense', '2026-03-14 08:21:35 +0000', '280', 'food', '', 0])).toMatch(UUID_V8);
  });

  it('is deterministic', () => {
    expect(stableId('tag', ['expense', 'food'])).toBe(stableId('tag', ['expense', 'food']));
  });

  it('separates namespaces and part boundaries', () => {
    const ids = new Set([
      stableId('tag', ['a,b']),
      stableId('tag', ['a', 'b']),
      stableId('tag', ['ab']),
      stableId('entry', ['a', 'b']),
      stableId('tag', ['a', 'b', '']),
      stableId('tag', [1]),
      stableId('tag', ['1', '']),
    ]);
    expect(ids.size).toBe(7);
  });

  it('distinct parts give distinct ids (property)', async () => {
    const parts = fc.array(fc.oneof(fc.string({ unit: 'binary' }), fc.integer()), { maxLength: 5 });
    await fc.assert(
      fc.property(parts, parts, (a, b) => {
        const same = a.length === b.length && a.every((x, i) => String(x) === String(b[i]));
        expect(stableId('x', a) === stableId('x', b)).toBe(same);
      }),
    );
  });
});
