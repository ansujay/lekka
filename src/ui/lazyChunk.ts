// Code-split components that can be retried. React.lazy remembers a failed
// import for good, so one failed chunk load (offline before the service
// worker has cached it, or a chunk that a new deploy removed) would leave that
// part of the app broken until a reload. `lazyChunk` keeps its own promise and
// forgets a failure when asked, so ChunkBoundary's "Try again" really retries.
import { createElement, use, type ReactElement, type ReactNode } from 'react';

/** A chunk's code could not be fetched (as opposed to a bug inside it). */
export class ChunkLoadError extends Error {
  constructor(cause: unknown) {
    super('A part of the app could not be loaded', { cause });
    this.name = 'ChunkLoadError';
  }
}

export function isChunkLoadError(e: unknown): boolean {
  return e instanceof ChunkLoadError;
}

const failed = new Set<() => void>();

/** Forgets every failed load, so the next render of those components fetches again. */
export function retryFailedChunks(): void {
  for (const reset of failed) reset();
  failed.clear();
}

export interface LazyChunk<P> {
  (props: P): ReactElement | null;
  /** Fetches the code ahead of use. A failure here is silent and forgotten. */
  preload(): void;
}

type AnyComponent = (props: never) => ReactNode;
/** Props of a function component; none (`object`) for one that takes no argument. */
type PropsOf<C> = C extends (props: infer P) => ReactNode ? (unknown extends P ? object : P) : object;

/** `load` imports a module whose default export is a function component. */
export function lazyChunk<C extends AnyComponent>(load: () => Promise<{ readonly default: C }>): LazyChunk<PropsOf<C>> {
  type P = PropsOf<C>;
  let Loaded: C | null = null;
  let pending: Promise<void> | null = null;
  const reset = (): void => {
    pending = null;
  };
  const start = (): Promise<void> =>
    (pending ??= Promise.resolve()
      .then(load)
      .then(
        (m) => {
          Loaded = m.default;
        },
        (cause: unknown) => {
          // Kept until someone retries: forgetting it here would make React
          // fetch again on every render while the network is down.
          failed.add(reset);
          throw new ChunkLoadError(cause);
        },
      ));

  function Chunk(props: P): ReactElement | null {
    if (!Loaded) use(start());
    return Loaded ? createElement(Loaded as unknown as (props: P) => ReactNode, props) : null;
  }
  Chunk.preload = (): void => {
    if (Loaded) return;
    const mine = start();
    mine.catch(() => {
      if (pending === mine) reset();
      failed.delete(reset);
    });
  };
  return Chunk;
}
