/**
 * Printing. Every row shows its number and how that number was proved, or it
 * shows why there is no number. There is no third option.
 */

import type { Outcome } from './index.js';

type Row = Outcome['rows'][number];
const WIDTH = 96;

function wrap(text: string, width: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
    if (line && line.length + 1 + word.length > width) {
      out.push(line);
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  return line ? [...out, line] : out;
}

const widest = (xs: string[]) => Math.max(0, ...xs.map((x) => x.length));
const delta = (r: Row) => (r.count! > r.baseline! ? `+${r.count! - r.baseline!}` : String(r.count! - r.baseline!));

export function format(o: Outcome, opts: { root: string; baseline?: string }): string {
  const paired = o.rows.filter((r) => r.verdict === 'counted' && r.baseline !== undefined);
  const [wb, wc, wd] = [(r: Row) => String(r.baseline), (r: Row) => String(r.count), delta].map((f) =>
    widest(paired.map(f)),
  );
  const status = (r: Row): string => {
    if (r.verdict === 'broken') return 'BROKEN';
    if (r.verdict === 'unavailable') return 'n/a';
    if (r.baseline === undefined) return String(r.count);
    return `${String(r.baseline).padStart(wb)} → ${String(r.count).padStart(wc)}  ${delta(r).padStart(wd)}`;
  };
  const cells = o.rows.map(status);
  const idW = widest(o.rows.map((r) => r.id));
  const stW = widest(cells);
  const indent = ' '.repeat(2 + idW + 2 + stW + 3);
  const where = opts.baseline ? `${opts.baseline} → ${opts.root}` : opts.root;
  const lines = ['', `  replaying ${where}`, ''];
  o.rows.forEach((r, i) => {
    const head = `  ${r.id.padEnd(idW)}  ${cells[i].padStart(stW)}   `;
    wrap(r.detail, WIDTH - indent.length).forEach((line, n) => lines.push((n ? indent : head) + line));
  });
  const tally = (v: string) => o.rows.filter((r) => r.verdict === v).length;
  const parts = [`${tally('counted')} counted`, `${tally('broken')} broken`];
  if (tally('unavailable')) parts.push(`${tally('unavailable')} unavailable`);
  lines.push('', `  ${o.rows.length} signature${o.rows.length === 1 ? '' : 's'}: ${parts.join(', ')}.`);
  // Broken rows have already explained themselves above; don't say it twice.
  const said = new Set(o.rows.filter((r) => r.verdict === 'broken').map((r) => `${r.id} is not measurable — ${r.detail}`));
  const rest = o.failures.filter((f) => !said.has(f));
  if (rest.length) {
    lines.push('', '  FAILED');
    for (const f of rest) wrap(f, WIDTH - 6).forEach((line, n) => lines.push(`    ${n ? '  ' : ''}${line}`));
  }
  return lines.join('\n');
}
