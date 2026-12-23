// The real app instance: system clock, random UUIDs, the lekka-db database,
// and a BroadcastChannel so other open tabs reload after a change.
import { systemClock } from '../core/clock';
import { requestPersistence } from '../storage/persist';
import { openLekkaDb } from '../storage/schema';
import { createApp, type ChannelLike } from './app';

function channel(): ChannelLike | null {
  try {
    return typeof BroadcastChannel === 'function' ? new BroadcastChannel('lekka') : null;
  } catch {
    return null;
  }
}

export const app = createApp({
  openDb: () => openLekkaDb(),
  clock: systemClock(),
  ids: () => crypto.randomUUID(),
  channel: channel(),
  mark: (name) => {
    try {
      performance.mark(name);
    } catch {
      // Timing marks are diagnostics only.
    }
  },
  requestPersistence,
});
