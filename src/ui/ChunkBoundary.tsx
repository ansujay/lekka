// Error boundary for the code-split parts of the app (screens and sheets).
// Without it a chunk that fails to load, or a render error, unmounts the whole
// tree and leaves a blank page (React's behaviour for an uncaught error).
// Styling reuses `.empty-state` and `.storage-alert` (shell.css).
import { Component, Suspense, type ErrorInfo, type ReactNode } from 'react';
import { isChunkLoadError, retryFailedChunks } from './lazyChunk';

interface Props {
  /**
   * 'screen': the message takes the screen's place. 'overlay': a card over
   * the page, for sheets and other layers that have no place of their own.
   */
  readonly variant?: 'screen' | 'overlay';
  /** Overlay only: called by "Not now" (for example, close the sheet that failed). */
  readonly onDismiss?: () => void;
  /** Shown while the chunk loads. */
  readonly fallback?: ReactNode;
  readonly children: ReactNode;
}

interface State {
  readonly error: unknown;
  readonly failed: boolean;
}

export class ChunkBoundary extends Component<Props, State> {
  override state: State = { error: null, failed: false };

  static getDerivedStateFromError(error: unknown): State {
    return { error, failed: true };
  }

  override componentDidCatch(error: unknown, info: ErrorInfo): void {
    // Stays on the device: there is no error reporting service (BRIEF: no network use).
    console.warn('Lekka: a part of the app failed', error, info.componentStack);
  }

  private readonly retry = (): void => {
    retryFailedChunks();
    this.setState({ error: null, failed: false });
  };

  private readonly dismiss = (): void => {
    this.props.onDismiss?.();
    this.retry();
  };

  override render(): ReactNode {
    const { variant = 'screen', onDismiss, fallback = null, children } = this.props;
    if (!this.state.failed) return <Suspense fallback={fallback}>{children}</Suspense>;

    const chunk = isChunkLoadError(this.state.error);
    const title = chunk ? 'This part of Lekka didn’t load' : 'Something went wrong here';
    const text = chunk
      ? 'It could not be fetched, which can happen offline or just after an update. Your data is safe. Try again, or reload the app.'
      : 'Your data is safe. Try again, or reload the app.';
    const actions = (
      <>
        {variant === 'overlay' && onDismiss && (
          <button type="button" className="btn-plain" onClick={this.dismiss}>
            Not now
          </button>
        )}
        <button type="button" className="btn-plain" onClick={() => window.location.reload()}>
          Reload
        </button>
        <button type="button" className="btn-plain btn-plain--strong" onClick={this.retry}>
          Try again
        </button>
      </>
    );

    if (variant === 'overlay') {
      return (
        <div className="storage-alert" data-testid="chunk-error">
          <div className="storage-alert__card" role="alert">
            <p className="storage-alert__title">{title}</p>
            <p className="storage-alert__text">{text}</p>
            <div className="storage-alert__actions">{actions}</div>
          </div>
        </div>
      );
    }
    return (
      <section className="screen" data-testid="chunk-error">
        <div className="empty-state" role="alert">
          <h1 className="empty-state__title">{title}</h1>
          <p className="empty-state__text">{text}</p>
          <div className="storage-alert__actions">{actions}</div>
        </div>
      </section>
    );
  }
}
