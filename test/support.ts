/**
 * Synthetic checkouts for the tests.
 *
 * Every fixture is a plant-nursery label printer: a recording is one print
 * request, and the code under test lays that request out on a physical label.
 * Fixtures are written as plain .mjs so the tests exercise real dynamic
 * imports without depending on a TypeScript loader.
 */

import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export interface Order {
  common: string;
  latin: string;
  care: string;
}
export interface Record_ {
  id: string;
  order: Order;
  /** What the printer reported at recording time. Stale by construction. */
  printedLines: number;
}

/** A label printer that wraps at `width` and optionally drops the care line. */
function printer(width: number, keepCare: boolean): string {
  return `
export function layout(order) {
  const parts = [order.common, order.latin${keepCare ? ', order.care' : ''}].filter(Boolean);
  let lines = 0;
  for (const part of parts) lines += Math.max(1, Math.ceil(part.length / ${width}));
  return { lines, text: parts.join('\\n') };
}
export function careTag(order) {
  return ${keepCare ? '(order.care || "")' : '""'};
}
`.trimStart();
}

export const CHECKOUTS = {
  /** Narrow labels, care text kept. Lots of overflow. */
  before: printer(18, true),
  /** Wider labels, care text kept. The honest fix. */
  after: printer(40, true),
  /** No overflow, because the care text was thrown away. The trade. */
  lazy: printer(40, false),
} as const;

export function makeCheckout(source: string | null): string {
  const root = mkdtempSync(join(tmpdir(), 'replay-gate-test-'));
  if (source !== null) {
    mkdirSync(join(root, 'src'), { recursive: true });
    writeFileSync(join(root, 'src', 'label.mjs'), source);
  }
  return root;
}

const SPECIES: Array<[string, string, string]> = [
  ['Bee Balm', 'Monarda didyma', 'Full sun. Water weekly.'],
  ['Lady Fern', 'Athyrium filix-femina', 'Deep shade. Keep the soil damp all summer.'],
  ['Sea Holly', 'Eryngium maritimum', 'Sharp drainage. Do not feed.'],
  ['Wax Begonia', 'Begonia semperflorens', 'Bright indirect light. Pinch back in spring.'],
];

/** A deterministic corpus of print requests, written where the gate can read it. */
export function makeCorpus(count = 40): { dir: string; file: string; records: Record_[] } {
  const dir = mkdtempSync(join(tmpdir(), 'replay-gate-corpus-'));
  const records: Record_[] = [];
  for (let i = 0; i < count; i += 1) {
    const [common, latin, care] = SPECIES[i % SPECIES.length];
    records.push({
      id: `print-${String(i + 1).padStart(4, '0')}`,
      order: { common, latin, care },
      printedLines: 3,
    });
  }
  writeFileSync(join(dir, 'labels.jsonl'), records.map((r) => JSON.stringify(r)).join('\n') + '\n');
  return { dir, file: 'labels.jsonl', records };
}
