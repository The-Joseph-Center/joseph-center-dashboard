/**
 * Image-mix report: are at least half of each platform's posts real people?
 *
 *   pnpm social:mix 2027-01
 *   options: --csv <path>   read a sheet other than social-cards/image-mix.csv
 *
 * Rules and their tests: src/lib/cardMix.ts, test/card-mix.test.ts.
 * Exits non-zero when a week is under 50%, a regular slot has no row, or a row
 * is unusable — so it can gate a scheduling check later.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mixReport, parseMixCsv } from '../../src/lib/cardMix.ts';

const args = process.argv.slice(2);
let csv = join(resolve(dirname(fileURLToPath(import.meta.url)), '../../social-cards'), 'image-mix.csv');
let month = '';
for (let i = 0; i < args.length; i++) {
  const a = args[i] ?? '';
  if (a === '--csv') csv = resolve(args[++i] ?? '');
  else month = a;
}
if (!/^\d{4}-\d{2}$/.test(month)) {
  console.error('Usage: pnpm social:mix YYYY-MM [--csv path]');
  process.exit(2);
}
if (!existsSync(csv)) {
  console.error(`No sheet at ${csv}.`);
  process.exit(2);
}

const report = mixReport(parseMixCsv(readFileSync(csv, 'utf8')), month);
const label = { fb: 'Facebook', ig: 'Instagram', li: 'LinkedIn' } as const;

console.log(`Image mix, weeks ending in ${month}. Each row is the rolling 4 weeks ending that Saturday.`);
console.log('A carousel counts by slide 1. Missing slots are left out of the percentage.\n');
for (const platform of ['fb', 'ig', 'li'] as const) {
  console.log(label[platform]);
  for (const w of report.weeks.filter((x) => x.platform === platform)) {
    const pct = w.percent === null ? '  —' : `${String(w.percent).padStart(3)}%`;
    const flags = [
      w.under50 && 'UNDER 50%',
      w.missing.length && `missing: ${w.missing.map((d) => d.slice(5)).join(', ')}`,
      w.designedCards > 1 && `${w.designedCards} designed cards this week`,
    ].filter(Boolean).join(' · ');
    console.log(`  week ${w.weekStart.slice(5)}–${w.weekEnd.slice(5)}  ${pct}  (${w.withPeople}/${w.posts} with people, since ${w.windowStart.slice(5)})${flags ? `  ← ${flags}` : ''}`);
  }
  console.log('');
}
if (report.problems.length) {
  console.log('Rows that do not count:');
  for (const p of report.problems) console.log(`  ✗ ${p}`);
  console.log('');
}
console.log(report.failed ? 'Needs attention.' : 'All weeks at or above 50%, nothing missing.');
process.exit(report.failed ? 1 : 0);
