// Test helpers for the storage layer and the app store (synthetic data only).
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { fixedClock, type Clock } from '../core/clock';
import type { EpochMs } from '../core/types';
import { createApp, type AppDeps, type ChannelLike } from '../state/app';
import { openLekkaDb, type OpenOptions } from '../storage/schema';

export function freshFactory(): IDBFactory {
  return new IDBFactory();
}

/** Records the durability and stores of every readwrite transaction on a connection. */
export function spyTransactions(db: IDBDatabase): { stores: string[]; durability: string }[] {
  const log: { stores: string[]; durability: string }[] = [];
  const orig = db.transaction.bind(db);
  db.transaction = ((stores: string | string[], mode?: IDBTransactionMode, options?: IDBTransactionOptions) => {
    const tx = orig(stores, mode, options);
    if (mode === 'readwrite') {
      log.push({ stores: typeof stores === 'string' ? [stores] : [...stores], durability: tx.durability });
    }
    return tx;
  }) as IDBDatabase['transaction'];
  return log;
}

/** A clock whose reading the test can move. */
export function movableClock(today: string, now: EpochMs): Clock & { set(today: string, now: EpochMs): void } {
  let c = fixedClock(today, 0.5, now);
  return {
    now: () => c.now(),
    today: () => c.today(),
    dayFraction: () => c.dayFraction(),
    set(t: string, n: EpochMs) {
      c = fixedClock(t, 0.5, n);
    },
  };
}

export function counterIds(prefix = 'id'): () => string {
  let n = 0;
  return () => `${prefix}-${String(++n).padStart(6, '0')}`;
}

/** An in-process BroadcastChannel stand-in shared by apps in one test. */
export function channelHub(): () => ChannelLike {
  const members = new Set<{ fn: ((ev: MessageEvent) => void) | null }>();
  return () => {
    const me: { fn: ((ev: MessageEvent) => void) | null } = { fn: null };
    members.add(me);
    return {
      postMessage(msg: unknown) {
        for (const m of members) if (m !== me) m.fn?.({ data: msg } as MessageEvent);
      },
      addEventListener(_type: 'message', fn: (ev: MessageEvent) => void) {
        me.fn = fn;
      },
      close() {
        members.delete(me);
      },
    };
  };
}

export interface TestAppOptions extends Partial<AppDeps> {
  readonly factory: IDBFactory;
  readonly open?: OpenOptions;
}

/** An app over a fake database, with an immediate scheduler and a synchronous-ish snapshot loader. */
export function testApp(opts: TestAppOptions) {
  const pending: (() => void)[] = [];
  const clock = opts.clock ?? movableClock('2026-12-23', Date.UTC(2026, 11, 23, 6, 0));
  const app = createApp({
    openDb: opts.openDb ?? (() => openLekkaDb({ factory: opts.factory, now: () => clock.now(), ...opts.open })),
    clock,
    ids: opts.ids ?? counterIds(),
    channel: opts.channel ?? null,
    schedule: (fn) => pending.push(fn),
    loadSnapshots: () => import('../storage/snapshots'),
    requestPersistence: opts.requestPersistence ?? (() => Promise.resolve('unknown')),
  });
  return {
    app,
    clock,
    /** Runs scheduled idle work (daily snapshots). */
    async flushIdle(): Promise<void> {
      while (pending.length) pending.shift()?.();
      await app.whenIdle();
    },
  };
}
