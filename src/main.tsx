import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './ui/tokens.css';
import './ui/glass.css';
import './ui/shell.css';
import { App } from './App';
import { app } from './state/instance';
import { AppProvider, ClockProvider } from './state/react';
import { applyCachedTheme } from './state/theme';
import { registerServiceWorker } from './register-sw';

// Start reading settings and tags before React renders, so they are ready as
// soon as possible after first paint. Nothing here waits for the service worker.
void app.bootstrap();
applyCachedTheme();

// No pinch zoom, as in a native app. `touch-action: pan-x pan-y` on <html>
// (shell.css) stops pinch and double-tap zoom where it is honoured; iOS Safari
// also starts its own pinch through these non-standard gesture events.
const noZoom = (e: Event): void => e.preventDefault();
document.addEventListener('gesturestart', noZoom, { passive: false });
document.addEventListener('gesturechange', noZoom, { passive: false });

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root');
createRoot(root).render(
  <StrictMode>
    <AppProvider app={app}>
      <ClockProvider clock={app.clock}>
        <App />
      </ClockProvider>
    </AppProvider>
  </StrictMode>,
);
registerServiceWorker();
