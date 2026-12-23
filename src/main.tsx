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
