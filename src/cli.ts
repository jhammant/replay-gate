#!/usr/bin/env node
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { format } from './report.js';
import { runGate } from './run.js';
import type { Gate } from './index.js';

const USAGE = `
replay-gate — replay recorded traffic through the code under test

  replay-gate [--config <path>] [--root <dir>] [--baseline <dir>] [--json]

  --config    gate file (default: ./replay-gate.config.{ts,mjs,js})
  --root      checkout to measure (default: the gate file's directory)
  --baseline  a second checkout, measured by the same loaded gate
  --json      print the Outcome as JSON

exit 1  a signature could not be shown to move, a count regressed, or a
        benefit was bought by degrading its declared cost
`.trim();

const argv = process.argv.slice(2);
const flag = (name: string) => argv.includes(name);
const opt = (name: string) => (argv.indexOf(name) >= 0 ? argv[argv.indexOf(name) + 1] : undefined);
const NAMES = ['replay-gate.config.ts', 'replay-gate.config.mjs', 'replay-gate.config.js'];
const OPTIONS = new Set(['-h', '--help', '--config', '--root', '--baseline', '--json']);

function findGateFile(): string {
  const given = opt('--config');
  if (given && !existsSync(resolve(given))) throw new Error(`gate file not found: ${resolve(given)}`);
  const found = given ? resolve(given) : NAMES.map((n) => resolve(n)).find(existsSync);
  if (found) return found;
  throw new Error(`no ${NAMES.join(' / ')} in ${process.cwd()} — pass --config <path>`);
}

async function main(): Promise<number> {
  const unknown = argv.find((a) => a.startsWith('-') && !OPTIONS.has(a));
  if (unknown) throw new Error(`unknown option: ${unknown}`);
  if (flag('-h') || flag('--help')) return console.log(USAGE), 0;
  const gateFile = findGateFile();
  const loaded = (await import(pathToFileURL(gateFile).href).catch((e: NodeJS.ErrnoException) => {
    if (e.code !== 'ERR_UNKNOWN_FILE_EXTENSION') throw e;
    throw new Error(`this Node cannot import ${gateFile} — run it under a TypeScript loader such as tsx`);
  })) as { default?: Gate };
  if (!loaded.default) throw new Error(`${gateFile} must default-export a defineGate({...}) result`);

  // Checkout paths are relative to where you are standing; corpus paths are
  // relative to the gate file, because that is where they were written down.
  const root = opt('--root');
  const baseline = opt('--baseline');
  const outcome = await runGate(loaded.default, {
    root: root ? resolve(root) : undefined,
    baseline: baseline ? resolve(baseline) : undefined,
    configDir: dirname(gateFile),
  });
  console.log(
    flag('--json')
      ? JSON.stringify(outcome, null, 2)
      : format(outcome, { root: root ?? dirname(gateFile), baseline }),
  );
  return outcome.failed ? 1 : 0;
}

main().then(
  (code) => (process.exitCode = code),
  (e: unknown) => {
    console.error(`replay-gate: ${e instanceof Error ? e.message : String(e)}`);
    process.exitCode = 1;
  },
);
