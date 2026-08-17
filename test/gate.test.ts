import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defineGate, runGate, type Signature } from '../src/index.js';
import { CHECKOUTS, makeCheckout, makeCorpus, type Order, type Record_ } from './support.js';

const MODULES = { label: './src/label.mjs' };
const row = (o: Awaited<ReturnType<typeof runGate>>, id: string) => {
  const found = o.rows.find((r) => r.id === id);
  assert.ok(found, `expected a row for "${id}" — a signature must never silently vanish`);
  return found;
};

/** Counts labels that will not fit on the stock: the honest version, via the code. */
const overflowing: Signature<Record_> = {
  id: 'overflowing-labels',
  title: 'labels that run past four lines',
  measure: ({ records, modules }) =>
    records.filter((r) => modules.label.layout(r.order).lines > 4).length,
  prove: { break: 'label.layout', with: () => () => ({ lines: 99, text: '' }) },
  cost: 'labels-with-care',
};

/** The paired cost: dropping the care line would "fix" overflow for free. */
const withCare: Signature<Record_> = {
  id: 'labels-with-care',
  title: 'labels that still carry care instructions',
  measure: ({ records, modules }) =>
    records.filter((r) => modules.label.careTag(r.order).length > 0).length,
  // The sabotage keeps the care tag for exactly one species. The real code
  // keeps it for all of them or (in the lazy checkout) for none, so this lands
  // on a number neither checkout can produce and the count must move either way.
  prove: { break: 'label.careTag', with: () => (o: Order) => (o.common === 'Bee Balm' ? 'care' : '') },
  direction: 'must-not-fall',
};

// ───────────────────────────────────────────────────────────────────────────
// The refusal: a count that cannot be shown to move is never printed
// ───────────────────────────────────────────────────────────────────────────

test('a signature that reads the recording instead of the code prints BROKEN', async () => {
  const corpus = makeCorpus();
  const gate = defineGate<Record_>({
    corpus: [corpus.file],
    modules: MODULES,
    signatures: [
      {
        id: 'overflowing-labels',
        // The classic mistake: this reads what the printer reported at capture
        // time, so no change to the printer can ever move it.
        measure: ({ records }) => records.filter((r) => r.printedLines > 4).length,
        prove: { break: 'label.layout', with: () => () => ({ lines: 99, text: '' }) },
      },
    ],
  });

  const outcome = await runGate(gate, {
    configDir: corpus.dir,
    root: makeCheckout(CHECKOUTS.before),
  });

  const r = row(outcome, 'overflowing-labels');
  assert.equal(r.verdict, 'broken');
  assert.equal(r.count, undefined, 'a broken row must never carry a number');
  assert.match(r.detail, /sabotaging label\.layout left the count at 0/);
  assert.equal(outcome.failed, true);
  assert.equal(outcome.failures.length, 1);
});

test('a sabotage that lands on the count the real code already produces is refused', async () => {
  // The engine cannot tell "this signature is blind" from "this sabotage was a
  // no-op" — both look like a number that did not move — so it refuses both.
  // Here careTag already returns "" for every record in the lazy checkout, and
  // the sabotage returns "" too, so nothing moves.
  const corpus = makeCorpus();
  const gate = defineGate<Record_>({
    corpus: [corpus.file],
    modules: MODULES,
    signatures: [
      {
        id: 'labels-with-care',
        measure: ({ records, modules }) =>
          records.filter((r) => modules.label.careTag(r.order).length > 0).length,
        prove: { break: 'label.careTag', with: () => () => '' },
      },
    ],
  });

  const outcome = await runGate(gate, { configDir: corpus.dir, root: makeCheckout(CHECKOUTS.lazy) });
  const r = row(outcome, 'labels-with-care');
  assert.equal(r.verdict, 'broken');
  assert.equal(r.count, undefined, 'a count nobody could prove is never printed, even though it is 0');
  assert.equal(outcome.failed, true);
});

test('a signature that does read the code is counted, with its proof in words', async () => {
  const corpus = makeCorpus();
  const gate = defineGate<Record_>({ corpus: [corpus.file], modules: MODULES, signatures: [overflowing, withCare] });

  const outcome = await runGate(gate, { configDir: corpus.dir, root: makeCheckout(CHECKOUTS.before) });

  const r = row(outcome, 'overflowing-labels');
  assert.equal(r.verdict, 'counted');
  assert.ok(r.count! > 0, 'the before checkout should overflow some labels');
  assert.match(r.detail, /breaking label\.layout moved it \d+→40/);
  assert.equal(outcome.failed, false);
});

// ───────────────────────────────────────────────────────────────────────────
// Two checkouts, one ruler
// ───────────────────────────────────────────────────────────────────────────

test('a real fix shows up as a delta between two checkouts', async () => {
  const corpus = makeCorpus();
  const gate = defineGate<Record_>({ corpus: [corpus.file], modules: MODULES, signatures: [overflowing, withCare] });

  const outcome = await runGate(gate, {
    configDir: corpus.dir,
    baseline: makeCheckout(CHECKOUTS.before),
    root: makeCheckout(CHECKOUTS.after),
  });

  const r = row(outcome, 'overflowing-labels');
  assert.equal(r.verdict, 'counted');
  assert.ok(r.baseline! > r.count!, `expected the count to fall, got ${r.baseline}→${r.count}`);
  assert.equal(r.count, 0);
  assert.equal(outcome.failed, false, outcome.failures.join('; '));
});

test('the same measurement runs on both sides — a regression fails the run', async () => {
  const corpus = makeCorpus();
  const gate = defineGate<Record_>({ corpus: [corpus.file], modules: MODULES, signatures: [overflowing, withCare] });

  // Deliberately backwards: the wide printer is the baseline, the narrow one "current".
  const outcome = await runGate(gate, {
    configDir: corpus.dir,
    baseline: makeCheckout(CHECKOUTS.after),
    root: makeCheckout(CHECKOUTS.before),
  });

  assert.equal(outcome.failed, true);
  assert.ok(
    outcome.failures.some((f) => /overflowing-labels rose \+\d+/.test(f)),
    outcome.failures.join('; '),
  );
});

test('a must-not-fall count that falls fails the run', async () => {
  const corpus = makeCorpus();
  const gate = defineGate<Record_>({ corpus: [corpus.file], modules: MODULES, signatures: [withCare] });

  const outcome = await runGate(gate, {
    configDir: corpus.dir,
    baseline: makeCheckout(CHECKOUTS.after),
    root: makeCheckout(CHECKOUTS.lazy),
  });

  assert.equal(outcome.failed, true);
  assert.ok(outcome.failures.some((f) => /labels-with-care fell -40/.test(f)), outcome.failures.join('; '));
});

test('a benefit bought by degrading its paired cost is flagged as a trade', async () => {
  const corpus = makeCorpus();
  const gate = defineGate<Record_>({ corpus: [corpus.file], modules: MODULES, signatures: [overflowing, withCare] });

  const outcome = await runGate(gate, {
    configDir: corpus.dir,
    baseline: makeCheckout(CHECKOUTS.before),
    root: makeCheckout(CHECKOUTS.lazy),
  });

  assert.equal(row(outcome, 'overflowing-labels').count, 0, 'the lazy checkout does "fix" overflow');
  assert.equal(outcome.failed, true);
  assert.ok(
    outcome.failures.some((f) => /overflowing-labels improved .* by making labels-with-care worse/.test(f)),
    outcome.failures.join('; '),
  );
});

test('proving happens on BOTH sides — a blind signature blocks the delta', async () => {
  const corpus = makeCorpus();
  const gate = defineGate<Record_>({
    corpus: [corpus.file],
    modules: MODULES,
    signatures: [
      {
        id: 'blind',
        measure: ({ records }) => records.filter((r) => r.printedLines > 4).length,
        prove: { break: 'label.layout', with: () => () => ({ lines: 99, text: '' }) },
      },
    ],
  });

  const outcome = await runGate(gate, {
    configDir: corpus.dir,
    baseline: makeCheckout(CHECKOUTS.before),
    root: makeCheckout(CHECKOUTS.after),
  });

  const r = row(outcome, 'blind');
  assert.equal(r.verdict, 'broken');
  assert.equal(r.count, undefined);
  assert.equal(r.baseline, undefined, 'a broken row carries no delta either');
  assert.equal(outcome.failed, true);
});

// ───────────────────────────────────────────────────────────────────────────
// Degraded checkouts
// ───────────────────────────────────────────────────────────────────────────

test('a module missing from one checkout prints n/a rather than vanishing', async () => {
  const corpus = makeCorpus();
  const gate = defineGate<Record_>({ corpus: [corpus.file], modules: MODULES, signatures: [overflowing, withCare] });

  const outcome = await runGate(gate, {
    configDir: corpus.dir,
    baseline: makeCheckout(null), // an older checkout that predates src/label.mjs
    root: makeCheckout(CHECKOUTS.after),
  });

  const r = row(outcome, 'overflowing-labels');
  assert.equal(r.verdict, 'unavailable');
  assert.match(r.detail, /has no "label" module/);
  assert.equal(outcome.rows.length, 2, 'both signatures still appear');
  assert.equal(outcome.failed, false, 'a checkout that cannot answer is not a regression');
});

test('a module missing from the checkout under test fails the run', async () => {
  const corpus = makeCorpus();
  const gate = defineGate<Record_>({
    corpus: [corpus.file],
    modules: MODULES,
    signatures: [{ ...overflowing, cost: undefined }],
  });
  const outcome = await runGate(gate, { configDir: corpus.dir, root: makeCheckout(null) });

  assert.equal(row(outcome, 'overflowing-labels').verdict, 'unavailable');
  assert.equal(outcome.failed, true);
  assert.ok(outcome.failures.some((f) => /overflowing-labels.*checkout under test.*unavailable/.test(f)));
});

test('a saturated sabotage is diagnosed and does not hide a paired trade', async () => {
  const corpus = makeCorpus();
  const apparentFix: Signature<Record_> = {
    id: 'apparent-fix',
    measure: ({ records, modules }) => records.filter((r) => modules.label.careTag(r.order)).length,
    prove: { break: 'label.careTag', with: () => () => 'care' },
    cost: 'labels-with-care',
  };
  const gate = defineGate<Record_>({ corpus: [corpus.file], modules: MODULES, signatures: [apparentFix, withCare] });
  const outcome = await runGate(gate, {
    configDir: corpus.dir,
    baseline: makeCheckout(CHECKOUTS.before),
    root: makeCheckout(CHECKOUTS.lazy),
  });

  const result = row(outcome, 'apparent-fix');
  assert.deepEqual(
    {
      diagnosed: /sabotaging .* also produced the ceiling count 40/.test(result.detail),
      trade: outcome.failures.some((f) =>
        /apparent-fix improved \(40→0\) by making labels-with-care worse \(40→0\)/.test(f),
      ),
    },
    { diagnosed: true, trade: true },
    outcome.failures.join('; '),
  );
  assert.equal(result.count, undefined, 'the internal trade calculation must not publish an unproved count');
});

test('a signature whose measure throws is broken, not silently zero', async () => {
  const corpus = makeCorpus();
  const gate = defineGate<Record_>({
    corpus: [corpus.file],
    modules: MODULES,
    signatures: [
      {
        id: 'explodes',
        measure: () => {
          throw new Error('kaboom');
        },
        prove: { break: 'label.layout', with: () => () => ({ lines: 99, text: '' }) },
      },
    ],
  });

  const outcome = await runGate(gate, { configDir: corpus.dir, root: makeCheckout(CHECKOUTS.before) });
  const r = row(outcome, 'explodes');
  assert.equal(r.verdict, 'broken');
  assert.match(r.detail, /kaboom/);
  assert.equal(outcome.failed, true);
});

// ───────────────────────────────────────────────────────────────────────────
// The corpus is your shape, but it has to be readable
// ───────────────────────────────────────────────────────────────────────────

test('a corpus record of any shape is passed through untouched', async () => {
  const corpus = makeCorpus(3);
  const seen: Record_[][] = [];
  const gate = defineGate<Record_>({
    corpus: [corpus.file],
    modules: MODULES,
    signatures: [
      {
        id: 'shape',
        measure: ({ records, modules }) => {
          seen.push(records);
          return records.filter((r) => modules.label.careTag(r.order)).length;
        },
        prove: { break: 'label.careTag', with: () => () => '' },
      },
    ],
  });
  const outcome = await runGate(gate, { configDir: corpus.dir, root: makeCheckout(CHECKOUTS.before) });

  assert.equal(row(outcome, 'shape').count, 3);
  assert.deepEqual(seen[0], corpus.records, 'records arrive exactly as recorded — no schema imposed');
  assert.deepEqual(seen[1], corpus.records, 'the proof pass receives the same untouched records');
});

test('a malformed corpus line names the file and line', async () => {
  const corpus = makeCorpus(2);
  const { appendFileSync } = await import('node:fs');
  appendFileSync(`${corpus.dir}/${corpus.file}`, '{ not json\n');
  const gate = defineGate<Record_>({
    corpus: [corpus.file],
    modules: MODULES,
    signatures: [{ id: 's', measure: () => 1, prove: { break: 'label.layout', with: () => () => 0 } }],
  });
  await assert.rejects(runGate(gate, { configDir: corpus.dir }), /labels\.jsonl:3 is not valid JSON/);
});

// ───────────────────────────────────────────────────────────────────────────
// defineGate catches mistakes at import time, not as a mysterious pass
// ───────────────────────────────────────────────────────────────────────────

const minimal = (over: Partial<Signature<any>>) => ({
  corpus: ['x.jsonl'],
  modules: MODULES,
  signatures: [{ id: 's', measure: () => 0, prove: { break: 'label.layout', with: () => () => 0 }, ...over } as Signature<any>],
});

test('defineGate rejects a break alias that is not a declared module', () => {
  assert.throws(
    () => defineGate(minimal({ prove: { break: 'printer.layout', with: () => () => 0 } })),
    /"printer".*not in modules/,
  );
});

test('defineGate rejects a cost that names no signature', () => {
  assert.throws(() => defineGate(minimal({ cost: 'nope' })), /cost names "nope"/);
});

test('defineGate rejects a signature with no proof at all', () => {
  assert.throws(() => defineGate(minimal({ prove: undefined as any })), /cannot be shown to move/);
});

test('defineGate rejects seed proofs because they do not establish code dependence', () => {
  assert.throws(() => defineGate(minimal({ prove: { seed: {} } as any })), /prove must use.*break/);
});

test('defineGate rejects duplicate ids and an empty corpus', () => {
  assert.throws(
    () =>
      defineGate({
        corpus: ['x.jsonl'],
        modules: MODULES,
        signatures: [
          { id: 'dup', measure: () => 0, prove: { break: 'label.layout', with: () => () => 0 } },
          { id: 'dup', measure: () => 0, prove: { break: 'label.layout', with: () => () => 0 } },
        ],
      }),
    /duplicate signature id: dup/,
  );
  assert.throws(() => defineGate({ corpus: [], signatures: [] }), /at least one corpus file/);
});
