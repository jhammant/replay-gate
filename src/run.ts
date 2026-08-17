/**
 * Measuring — and refusing to report anything unmeasurable.
 *
 * A signature structurally unable to observe your change reports "no change",
 * which is indistinguishable from "your fix did nothing" — and those two
 * readings point in opposite directions. So before any count is trusted, the
 * code it depends on is sabotaged and the number is required to MOVE.
 */

import { resolve } from 'node:path';
import { loadCorpus, loadModules, withBreak, type Modules } from './load.js';
import type { Gate, Outcome, Signature } from './index.js';

type Side = { verdict: 'counted' | 'broken' | 'unavailable'; count?: number; detail: string };

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const way = (s: Signature<any>) => s.direction ?? 'lower-better';
/** Worst verdict wins when two checkouts disagree. */
const RANK = { broken: 0, unavailable: 1, counted: 2 } as const;
/** Outcome rows expose a count only for a counted side. */
const side = (verdict: Side['verdict'], detail: string, count?: number): Side => ({ verdict, detail, count });

async function measure(sig: Signature<any>, records: unknown[], modules: Modules, missing: string[]): Promise<Side> {
  const point = sig.prove.break;
  const alias = point.slice(0, point.indexOf('.'));
  if (missing.includes(alias)) return side('unavailable', `this checkout has no "${alias}" module`);

  let count: number;
  try {
    count = await sig.measure({ records, modules });
  } catch (e) {
    return missing.length
      ? side('unavailable', `this checkout is missing ${missing.join(', ')} — ${message(e)}`)
      : side('broken', `measure threw — ${message(e)}`);
  }
  if (!Number.isFinite(count)) return side('broken', `measure returned ${String(count)}, not a number`);

  // ── the proof: this number is required to react to the code ────────────
  let moved: number;
  const sabotaged = withBreak(modules, point, sig.prove.with);
  try {
    moved = await sig.measure({ records, modules: sabotaged });
  } catch (e) {
    // Reading a sabotaged export hard enough to crash is still reading it.
    return side('counted', `proof: breaking ${point} made it throw (${message(e)})`, count);
  }
  if (moved !== count) return side('counted', `proof: breaking ${point} moved it ${count}→${moved}`, count);
  return count === records.length
    ? side('broken', `sabotaging ${point} also produced the ceiling count ${count}; choose a sabotage below the ceiling`, count)
    : side('broken', `sabotaging ${point} left the count at ${count}; this signature never observes the code it claims to measure`);
}

async function measureSide(gate: Gate<any>, records: unknown[], root: string): Promise<Map<string, Side>> {
  const { modules, missing } = await loadModules(root, gate.modules ?? {});
  const sides = new Map<string, Side>();
  for (const sig of gate.signatures) sides.set(sig.id, await measure(sig, records, modules, missing));
  return sides;
}

/**
 * Replay the corpus through one checkout, or two. With a baseline, both sides
 * are measured — and proved — by this one loaded gate, in this one process.
 */
export async function runGate(
  gate: Gate<any>,
  opts: { root?: string; baseline?: string; configDir?: string } = {},
): Promise<Outcome> {
  const dir = resolve(opts.configDir ?? process.cwd());
  const records = loadCorpus(gate.corpus, dir);
  const now = await measureSide(gate, records, resolve(dir, opts.root ?? '.'));
  const was = opts.baseline ? await measureSide(gate, records, resolve(dir, opts.baseline)) : null;

  const rows: Outcome['rows'] = [];
  const failures: string[] = [];
  for (const sig of gate.signatures) {
    const c = now.get(sig.id)!;
    const b = was?.get(sig.id);
    // Whichever side has something to answer for sets the verdict and explains it.
    const worse = b && RANK[b.verdict] < RANK[c.verdict] ? b : c;
    const detail = worse === c ? c.detail : `baseline: ${worse.detail}`;
    const named = sig.title ? ` — ${sig.title}` : '';
    const row: Outcome['rows'][number] = { id: sig.id, verdict: worse.verdict, detail };
    if (worse.verdict === 'counted') {
      row.count = c.count;
      if (b) row.baseline = b.count;
    }
    rows.push(row);
    if (worse.verdict === 'broken') failures.push(`${sig.id} is not measurable — ${detail}`);
    if (c.verdict === 'unavailable') failures.push(`${sig.id}: checkout under test is unavailable — ${c.detail}`);
    if (worse.verdict !== 'counted' || !b) continue;
    const d = c.count! - b.count!;
    const wrongWay = way(sig) === 'lower-better' ? d > 0 : d < 0;
    if (wrongWay) failures.push(`${sig.id} ${d > 0 ? `rose +${d}` : `fell ${d}`} (${b.count}→${c.count})${named}`);
  }

  // A benefit that improved by making its declared cost worse is not a fix.
  for (const sig of gate.signatures) {
    const cost = was && sig.cost ? gate.signatures.find((s) => s.id === sig.cost) : undefined;
    if (!cost) continue;
    const g = { c: now.get(sig.id)!, b: was!.get(sig.id)! };
    const p = { c: now.get(cost.id)!, b: was!.get(cost.id)! };
    if ([g.c, g.b, p.c, p.b].some((x) => x.count === undefined)) continue;
    const gd = g.c.count! - g.b.count!;
    const pd = p.c.count! - p.b.count!;
    const improved = way(sig) === 'must-not-fall' ? gd > 0 : gd < 0;
    const degraded = way(cost) === 'must-not-fall' ? pd < 0 : pd > 0;
    if (improved && degraded)
      failures.push(
        `${sig.id} improved (${g.b.count}→${g.c.count}) by making ${cost.id} worse ` +
          `(${p.b.count}→${p.c.count}) — that is a trade, not a fix`,
      );
  }
  return { rows, failed: failures.length > 0, failures };
}
