import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { lekkaServiceWorker, devCsp } from './vite-plugins/lekka.ts';

const pkg = JSON.parse(readFileSync(resolve(import.meta.dirname, 'package.json'), 'utf8')) as { version: string };
// Shown in Settings so a device can tell which release it is running.
const sha = process.env['GITHUB_SHA']?.slice(0, 7);
const appVersion = sha ? `${pkg.version} (${sha})` : pkg.version;
// Build date for Settings → About (UTC calendar date of the build).
const buildDate = new Date().toISOString().slice(0, 10);

export default defineConfig({
  base: '/lekka/',
  define: { __APP_VERSION__: JSON.stringify(appVersion), __BUILD_DATE__: JSON.stringify(buildDate) },
  plugins: [react(), devCsp(), lekkaServiceWorker()],
  build: {
    target: 'es2022',
    sourcemap: false,
    cssCodeSplit: true,
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        diag: resolve(import.meta.dirname, 'diag.html'),
      },
    },
  },
  preview: { port: 4173, strictPort: true },
});
