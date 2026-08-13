/**
 * replay-gate — recorded traffic as counted, self-checking regression tests.
 * Three concepts: a SIGNATURE counts a defect over your recordings, a PROOF
 * shows that count can move, a RUN measures one checkout or two.
 */

export { runGate } from './run.js';

export interface Gate<R = unknown> {
  /** JSONL files — one JSON value per line, in whatever shape you already store. */
  corpus: string[];
  /** alias → module path, resolved against the checkout being measured. */
  modules?: Record<string, string>;
  signatures: Signature<R>[];
}

export interface Signature<R = unknown> {
  id: string;
  title?: string;
  /**
   * Count the defect. The code under test arrives ONLY through `ctx.modules` —
   * a bare import would resolve against the current checkout even while the run
   * claims to be measuring the baseline, and every number would be a blend.
   */
  measure(ctx: { records: R[]; modules: Record<string, any> }): number | Promise<number>;
  /** How this count is shown to move. No proof, no count. */
  prove:
    | { break: string; with: (original: unknown) => unknown } // "alias.export" to sabotage
    | { seed: R }; // a record the count must react to
  /** Which way is bad. Default: the count going up. */
  direction?: 'lower-better' | 'must-not-fall';
  /** Id of the signature this one is allowed to trade against. */
  cost?: string;
}

export interface Outcome {
  rows: Array<{
    id: string;
    verdict: 'counted' | 'broken' | 'unavailable';
    /** Absent when broken — a count nobody could prove is not a number. */
    count?: number;
    baseline?: number;
    detail: string; // the proof, or the refusal, in words
  }>;
  failed: boolean;
  failures: string[];
}

/** Validate a gate at import time, so a mistake is not a mysterious pass. */
export function defineGate<R = unknown>(gate: Gate<R>): Gate<R> {
  const err = (m: string): never => {
    throw new Error(`replay-gate: ${m}`);
  };
  if (!gate.corpus?.length) err('a gate needs at least one corpus file');
  if (!gate.signatures?.length) err('a gate needs at least one signature');
  const ids = new Set<string>();
  for (const s of gate.signatures) {
    if (!s?.id) err('every signature needs an id');
    if (ids.has(s.id)) err(`duplicate signature id: ${s.id}`);
    ids.add(s.id);
    if (typeof s.measure !== 'function') err(`${s.id}: measure must be a function`);
    if (!s.prove) err(`${s.id}: no prove — a count that cannot be shown to move is never reported`);
    else if ('break' in s.prove) {
      const dot = s.prove.break.indexOf('.');
      if (dot <= 0 || dot === s.prove.break.length - 1) err(`${s.id}: prove.break must be "alias.export"`);
      const alias = s.prove.break.slice(0, dot);
      if (!gate.modules?.[alias]) err(`${s.id}: prove.break names "${alias}", which is not in modules`);
      if (typeof s.prove.with !== 'function') err(`${s.id}: prove.break needs a "with" function`);
    } else if (!('seed' in s.prove)) err(`${s.id}: prove must be { break, with } or { seed }`);
  }
  for (const s of gate.signatures) {
    if (s.cost && !ids.has(s.cost)) err(`${s.id}: cost names "${s.cost}", which is not a signature id`);
  }
  return gate;
}
