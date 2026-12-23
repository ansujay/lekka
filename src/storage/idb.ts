// A small promise wrapper over IndexedDB. Hand-written on purpose: it is the
// only storage code needed at boot, so it stays tiny and dependency-free.
//
// Rules this file enforces:
// - A write resolves only on the transaction's `complete` event, never on a
//   request's `success` (that is not yet committed).
// - The caller chooses durability per transaction: 'strict' for user edits,
//   'relaxed' for bulk work followed by one strict commit (docs/verification.md §3).

export type Durability = 'strict' | 'relaxed' | 'default';

/** Wraps one request. Use only for requests whose transaction you then await. */
export function requestResult<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
  });
}

export interface UpgradeContext {
  readonly db: IDBDatabase;
  readonly tx: IDBTransaction;
  readonly oldVersion: number;
  readonly newVersion: number;
}

/**
 * Opens (and if needed upgrades) a database. `onUpgrade` runs inside the
 * versionchange transaction; it may issue further requests from callbacks, and
 * if it throws or the transaction aborts, the open fails and the database stays
 * at its old version with its old data (IndexedDB upgrades are atomic).
 */
export function openDatabase(
  factory: IDBFactory,
  name: string,
  version: number,
  onUpgrade: (ctx: UpgradeContext) => void,
): Promise<IDBDatabase> {
  return new Promise<IDBDatabase>((resolve, reject) => {
    let req: IDBOpenDBRequest;
    try {
      req = factory.open(name, version);
    } catch (e) {
      reject(e instanceof Error ? e : new Error(String(e)));
      return;
    }
    req.onupgradeneeded = (ev) => {
      const tx = req.transaction;
      if (!tx) return;
      try {
        onUpgrade({ db: req.result, tx, oldVersion: ev.oldVersion, newVersion: ev.newVersion ?? version });
      } catch (e) {
        tx.abort();
        reject(e instanceof Error ? e : new Error(String(e)));
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      // Another tab is upgrading: let it, and reload on the next open.
      db.onversionchange = () => db.close();
      resolve(db);
    };
    req.onerror = () => reject(req.error ?? new Error('Could not open the database'));
    req.onblocked = () => {
      // An older tab holds the database open. The open completes once it
      // closes (every connection closes itself on versionchange, above).
    };
  });
}

/**
 * Runs one transaction. `body` issues its requests synchronously (or from
 * request callbacks) and returns a function that reads the results; that
 * function is called after `complete`, so the promise resolves only once the
 * transaction has committed with the requested durability.
 */
export function transact<T>(
  db: IDBDatabase,
  stores: string | readonly string[],
  mode: IDBTransactionMode,
  body: (tx: IDBTransaction) => () => T,
  durability: Durability = 'default',
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let tx: IDBTransaction;
    let read: () => T;
    try {
      tx = db.transaction(typeof stores === 'string' ? [stores] : [...stores], mode, { durability });
    } catch (e) {
      reject(e instanceof Error ? e : new Error(String(e)));
      return;
    }
    try {
      read = body(tx);
    } catch (e) {
      // Requests issued before the throw must not commit on their own: a write
      // is all-or-nothing.
      try {
        tx.abort();
      } catch {
        // Already finished or aborted.
      }
      reject(e instanceof Error ? e : new Error(String(e)));
      return;
    }
    tx.oncomplete = () => {
      try {
        resolve(read());
      } catch (e) {
        reject(e instanceof Error ? e : new Error(String(e)));
      }
    };
    // A failed request aborts the whole transaction (no preventDefault), so a
    // write is all-or-nothing.
    tx.onabort = () => reject(tx.error ?? new DOMException('Transaction aborted', 'AbortError'));
  });
}

/** Collects the result of a request into a box read after `complete`. */
export function collect<T>(req: IDBRequest<T>): { value: T | undefined } {
  const box: { value: T | undefined } = { value: undefined };
  req.onsuccess = () => {
    box.value = req.result;
  };
  return box;
}

/** Reads every record of a store inside an active transaction, via a callback. */
export function readAll(tx: IDBTransaction, store: string, done: (rows: [IDBValidKey, unknown][]) => void): void {
  const rows: [IDBValidKey, unknown][] = [];
  const req = tx.objectStore(store).openCursor();
  req.onsuccess = () => {
    const cur = req.result;
    if (cur) {
      rows.push([cur.primaryKey, cur.value]);
      cur.continue();
    } else done(rows);
  };
}
