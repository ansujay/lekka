import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { lekkaServiceWorker, devCsp } from './vite-plugins/lekka.ts';

export default defineConfig({
  base: '/lekka/',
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
