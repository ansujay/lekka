import { describe, expect, it } from 'vitest';
import { freshFactory, spyTransactions } from '../test-support/storage';
import { collect, openDatabase, transact } from './idb';

async function openTest() {
  return openDatabase(freshFactory(), 'lekka-test', 1, ({ db }) => {
    db.createObjectStore('rows', { keyPath: 'id' });
  });
}

describe('idb wrapper', () => {
  it('resolves a write only after the transaction completes, and passes durability', async () => {
    const db = await openTest();
    const log = spyTransactions(db);
    let completed = false;
    const p = transact(
      db,
      'rows',
      'readwrite',
      (tx) => {
        tx.objectStore('rows').put({ id: 'a', v: 1 });
        tx.addEventListener('complete', () => {
          completed = true;
        });
        return () => completed;
      },
      'strict',
    );
    expect(await p).toBe(true);
    expect(log).toEqual([{ stores: ['rows'], durability: 'strict' }]);
    const back = await transact(db, 'rows', 'readonly', (tx) => {
      const r = collect(tx.objectStore('rows').get('a'));
      return () => r.value;
    });
    expect(back).toEqual({ id: 'a', v: 1 });
  });

  it('rejects and writes nothing when any request in the transaction fails', async () => {
    const db = await openTest();
    await expect(
      transact(db, 'rows', 'readwrite', (tx) => {
        const os = tx.objectStore('rows');
        os.put({ id: 'a' });
        os.add({ id: 'b' });
        os.add({ id: 'b' }); // ConstraintError aborts the whole transaction
        return () => undefined;
      }),
    ).rejects.toBeDefined();
    const n = await transact(db, 'rows', 'readonly', (tx) => {
      const c = collect(tx.objectStore('rows').count());
      return () => c.value;
    });
    expect(n).toBe(0);
  });

  it('aborts, writing nothing, when the body throws after issuing requests', async () => {
    const db = await openTest();
    await expect(
      transact(db, 'rows', 'readwrite', (tx) => {
        tx.objectStore('rows').put({ id: 'a' });
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    const n = await transact(db, 'rows', 'readonly', (tx) => {
      const c = collect(tx.objectStore('rows').count());
      return () => c.value;
    });
    expect(n).toBe(0);
  });

  it('rejects when the body throws', async () => {
    const db = await openTest();
    await expect(
      transact(db, 'nope', 'readonly', () => () => undefined),
    ).rejects.toBeInstanceOf(Error);
  });

  it('fails the open and keeps the old version when an upgrade throws', async () => {
    const factory = freshFactory();
    const v1 = await openDatabase(factory, 'x', 1, ({ db }) => db.createObjectStore('a'));
    v1.close();
    await expect(
      openDatabase(factory, 'x', 2, () => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    const again = await openDatabase(factory, 'x', 1, () => undefined);
    expect(again.version).toBe(1);
    expect([...again.objectStoreNames]).toEqual(['a']);
  });
});
