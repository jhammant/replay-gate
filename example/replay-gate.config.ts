/**
 * A gate over recordings from a plant-nursery label printer.
 *
 *   npm run example            measure the current checkout
 *   npm run example:baseline   measure it against the one before the fix
 *
 * Nursery labels print on four-line stock. Anything past the fourth line is not
 * on the label the customer goes home with — so "labels that overflow" is a real
 * defect, and the 118 recordings say how often it actually happened.
 */

import { defineGate } from '../src/index.js'; // in your project: from 'replay-gate'

/** Whatever your recorder writes. replay-gate imposes no schema. */
interface PrintRequest {
  id: string;
  at: string;
  station: string;
  order: { common: string; latin: string; care: string; pot: string };
  /** What the printer firmware reported at capture time. */
  printedLines: number;
}

const longWinded: PrintRequest = {
  id: 'seed',
  at: '2026-03-01T00:00:00Z',
  station: 'seed',
  order: {
    common: 'Seed Order',
    latin: 'Semper exemplum',
    care: 'A care note so long that no stock could ever carry it, '.repeat(4),
    pot: '2L',
  },
  printedLines: 0,
};

export default defineGate<PrintRequest>({
  corpus: ['./recordings/labels.jsonl'],
  modules: { label: './src/label.ts' },
  signatures: [
    {
      id: 'overflowing-labels',
      title: 'labels that run past the four-line stock',
      measure: ({ records, modules }) => records.filter((r) => modules.label.layout(r.order).lines > 4).length,
      prove: { break: 'label.layout', with: () => () => ({ lines: 99, text: '' }) },
      // Overflow is trivially "fixed" by printing less. Pair it with what it
      // would cost, and the gate refuses to call that a fix.
      cost: 'labels-with-care',
    },
    {
      id: 'labels-with-care',
      title: 'labels that still carry care instructions',
      measure: ({ records, modules }) => records.filter((r) => modules.label.careTag(r.order).length > 0).length,
      // Keep the tag for one species only. A checkout that prints care text for
      // every order and one that prints it for none both differ from that, so
      // the count is provable either way — `() => ""` would collide with the
      // second and report BROKEN instead of the trade.
      prove: { break: 'label.careTag', with: () => (o: { common: string }) => (o.common === 'Bee Balm' ? 'care' : '') },
      direction: 'must-not-fall',
    },
    {
      id: 'care-text-cut-short',
      title: 'care instructions truncated to make them fit',
      measure: ({ records, modules }) =>
        records.filter((r) => modules.label.careTag(r.order).endsWith('…')).length,
      // No module to sabotage here — prove it with a record it must react to.
      prove: { seed: longWinded },
    },
  ],
});
