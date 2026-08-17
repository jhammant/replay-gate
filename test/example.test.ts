/**
 * The shipped example has to actually work — including the numbers quoted in
 * the README. If these change, the README is wrong until it is updated.
 */

import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { runGate } from '../src/index.js';
import gate from '../example/replay-gate.config.js';

const run = promisify(execFile);
const REPO = fileURLToPath(new URL('..', import.meta.url));
const EXAMPLE = fileURLToPath(new URL('../example', import.meta.url));

const cli = (args: string[]) =>
  run(process.execPath, ['--import', 'tsx', 'src/cli.ts', ...args], { cwd: REPO }).then(
    ({ stdout, stderr }) => ({ code: 0, stdout, stderr }),
    (e: { code: number; stdout: string; stderr: string }) => ({ code: e.code, stdout: e.stdout, stderr: e.stderr }),
  );

test('the example gate measures the fixed checkout and proves every row', async () => {
  const outcome = await runGate(gate, { configDir: EXAMPLE, root: `${EXAMPLE}/after` });

  assert.equal(outcome.failed, false, outcome.failures.join('; '));
  assert.deepEqual(
    outcome.rows.map((r) => [r.id, r.verdict, r.count]),
    [
      ['overflowing-labels', 'counted', 5],
      ['labels-with-care', 'counted', 118],
      ['care-text-cut-short', 'counted', 5],
    ],
  );
});

test('the example gate shows the fix as a delta across two checkouts', async () => {
  const outcome = await runGate(gate, {
    configDir: EXAMPLE,
    baseline: `${EXAMPLE}/before`,
    root: `${EXAMPLE}/after`,
  });

  const overflow = outcome.rows.find((r) => r.id === 'overflowing-labels')!;
  assert.equal(overflow.baseline, 17);
  assert.equal(overflow.count, 5);
  assert.equal(outcome.rows.find((r) => r.id === 'labels-with-care')!.count, 118, 'care text was not traded away');
  assert.equal(outcome.failed, false, outcome.failures.join('; '));
});

test('the CLI exits 0 on the example and 1 when the fix is run backwards', async () => {
  const ok = await cli(['--config', 'example/replay-gate.config.ts', '--root', 'example/after']);
  assert.equal(ok.code, 0);
  assert.match(ok.stdout, /3 signatures: 3 counted, 0 broken\./);

  // Baseline and root swapped: the overflow count goes back up, which is a
  // regression in the signature's own declared direction.
  const bad = await cli([
    '--config',
    'example/replay-gate.config.ts',
    '--root',
    'example/before',
    '--baseline',
    'example/after',
  ]);
  assert.equal(bad.code, 1);
  assert.match(bad.stdout, /FAILED/);
  assert.match(bad.stdout, /overflowing-labels rose \+12 \(5→17\)/);
});

test('"fixing" the overflow by printing less is reported as a trade, not a fix', async () => {
  // A checkout that stops printing care text altogether: overflow drops to zero
  // and the paired cost collapses with it.
  const lazy = mkdtempSync(join(tmpdir(), 'replay-gate-lazy-'));
  mkdirSync(join(lazy, 'src'), { recursive: true });
  const after = readFileSync(`${EXAMPLE}/after/src/label.ts`, 'utf8');
  writeFileSync(join(lazy, 'src', 'label.ts'), after.replace(/return order\.care\.length[^\n]*\n/, 'return "";\n'));

  const outcome = await runGate(gate, { configDir: EXAMPLE, baseline: `${EXAMPLE}/before`, root: lazy });

  assert.equal(outcome.rows.find((r) => r.id === 'overflowing-labels')!.count, 0);
  assert.equal(outcome.failed, true);
  assert.ok(
    outcome.failures.includes(
      'overflowing-labels improved (17→0) by making labels-with-care worse (118→0) — that is a trade, not a fix',
    ),
    outcome.failures.join('; '),
  );
});

test('--json emits the Outcome and nothing else', async () => {
  const { code, stdout } = await cli(['--config', 'example/replay-gate.config.ts', '--root', 'example/after', '--json']);
  assert.equal(code, 0);
  const parsed = JSON.parse(stdout);
  assert.equal(parsed.failed, false);
  assert.equal(parsed.rows.length, 3);
});

test('an unknown option is named and rejected', async () => {
  const result = await cli(['--config', 'example/replay-gate.config.ts', '--root', 'example/after', '--baselines']);
  assert.equal(result.code, 1);
  assert.match(result.stderr, /unknown option: --baselines/);
});
