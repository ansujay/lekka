import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import type { Plugin } from 'vite';

const BASE = '/lekka/';

/** In dev, Vite injects inline styles and an HMR socket, so the strict
 *  production CSP meta is removed from the served page. The build keeps it. */
export function devCsp(): Plugin {
  return {
    name: 'lekka-dev-csp',
    apply: 'serve',
    transformIndexHtml(html) {
      return html.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>\s*/, '');
    },
  };
}

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

/** After the bundle is written, list every emitted file, hash them into a build
 *  version and write sw.js from sw/sw.js with the list and version injected. */
export function lekkaServiceWorker(): Plugin {
  let outDir = '';
  let root = '';
  return {
    name: 'lekka-service-worker',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
      root = config.root;
    },
    writeBundle() {
      const files = walk(outDir)
        .map((p) => relative(outDir, p).split('\\').join('/'))
        // Launch images are read by iOS once, when the app is added to the Home
        // Screen; precaching all 44 would only slow every update.
        .filter((f) => f !== 'sw.js' && !f.startsWith('splash/'))
        .sort();
      const hash = createHash('sha256');
      for (const f of files) {
        hash.update(f);
        hash.update(readFileSync(join(outDir, f)));
      }
      const template = readFileSync(join(root, 'sw/sw.js'), 'utf8');
      hash.update(template);
      const version = hash.digest('hex').slice(0, 12);
      const urls = [BASE, ...files.map((f) => BASE + f)];
      const out = template
        .replace('__LEKKA_VERSION__', version)
        .replace('const PRECACHE = [];', `const PRECACHE = ${JSON.stringify(urls)};`);
      writeFileSync(join(outDir, 'sw.js'), out);
    },
  };
}
