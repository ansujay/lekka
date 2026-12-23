// Fails if the initial JS of the main entry (entry chunk + its static imports,
// not lazy chunks) exceeds 150 KB gzipped. BRIEF section 11.
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join, posix } from 'node:path';

const LIMIT = 150 * 1024;
const dist = 'dist';
const html = readFileSync(join(dist, 'index.html'), 'utf8');
const entries = [...html.matchAll(/<script[^>]+type="module"[^>]+src="\/lekka\/([^"]+)"/g)].map((m) => m[1]);
const preloads = [...html.matchAll(/<link[^>]+rel="modulepreload"[^>]+href="\/lekka\/([^"]+)"/g)].map((m) => m[1]);
if (entries.length === 0) {
  console.error('check-size: no module entry script found in dist/index.html (run npm run build first)');
  process.exit(2);
}

const seen = new Set();
function visit(file) {
  if (seen.has(file)) return;
  seen.add(file);
  const src = readFileSync(join(dist, file), 'utf8');
  // Static imports only: import ... from "./x.js" and import "./x.js" (not import(...)).
  const re = /(?:^|[;}\s])(?:import|export)\s*(?:[^'"()]*?\s*from\s*)?["']\.\/([^"']+\.js)["']/g;
  for (const m of src.matchAll(re)) visit(posix.join(posix.dirname(file), m[1]));
}
for (const e of [...entries, ...preloads]) visit(e);

let total = 0;
for (const f of [...seen].sort()) {
  const gz = gzipSync(readFileSync(join(dist, f)), { level: 9 }).length;
  total += gz;
  console.log(`  ${(gz / 1024).toFixed(1).padStart(7)} KB gz  ${f}`);
}
console.log(`Initial JS: ${(total / 1024).toFixed(1)} KB gzipped (limit ${LIMIT / 1024} KB)`);
if (total > LIMIT) {
  console.error('check-size: initial JS exceeds the limit');
  process.exit(1);
}
