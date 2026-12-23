// Fails if a tracked CSV (outside tests/fixtures) or a lekka-backup-*.json is
// present. The repository is public: real financial data must never be committed.
import { execFileSync } from 'node:child_process';

const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
  encoding: 'utf8',
})
  .split('\0')
  .filter(Boolean);

const bad = files.filter((f) => {
  const name = f.split('/').pop() ?? f;
  if (/^lekka-backup-.*\.json$/i.test(name)) return true;
  if (/\.csv$/i.test(name) && !f.startsWith('tests/fixtures/')) return true;
  return false;
});

if (bad.length > 0) {
  console.error('check-no-real-data: forbidden files present (possible real data):');
  for (const f of bad) console.error('  ' + f);
  process.exit(1);
}
console.log(`check-no-real-data: ok (${files.length} files checked)`);
