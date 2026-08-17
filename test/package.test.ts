import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const REPO = fileURLToPath(new URL('..', import.meta.url));

async function packCleanSource() {
  const clone = mkdtempSync(join(tmpdir(), 'replay-gate-pack-'));
  for (const path of ['src', 'package.json', 'tsconfig.json', 'README.md', 'LICENSE'])
    cpSync(join(REPO, path), join(clone, path), { recursive: true });
  symlinkSync(join(REPO, 'node_modules'), join(clone, 'node_modules'), 'dir');
  const env = { ...process.env, npm_config_cache: join(clone, '.npm-cache') };
  const { stdout } = await run('npm', ['pack', '--json'], { cwd: clone, env });
  const packed = JSON.parse(stdout)[0] as { filename: string; files: Array<{ path: string }> };
  return { clone, packed, tarball: join(clone, packed.filename) };
}

test('npm pack builds code and an executable bin from clean source', async () => {
  const { packed, tarball } = await packCleanSource();
  assert.ok(packed.files.some((f) => f.path === 'dist/index.js'));
  assert.ok(packed.files.some((f) => f.path === 'dist/cli.js'));
  const unpacked = mkdtempSync(join(tmpdir(), 'replay-gate-unpack-'));
  await run('tar', ['-xzf', tarball, '-C', unpacked]);
  assert.ok(statSync(join(unpacked, 'package/dist/cli.js')).mode & 0o111, 'the packed bin must be executable');
});

test('the README config runs verbatim as mjs through the installed bin', async () => {
  const { tarball } = await packCleanSource();
  const project = mkdtempSync(join(tmpdir(), 'replay-gate-readme-'));
  const env = { ...process.env, npm_config_cache: join(project, '.npm-cache') };
  await run('npm', ['install', '--no-package-lock', '--no-audit', '--no-fund', tarball], { cwd: project, env });
  const readme = readFileSync(join(REPO, 'README.md'), 'utf8');
  const config = readme.match(/```js\n([\s\S]*?)```/)?.[1];
  assert.ok(config, 'README must document a JavaScript config that bare Node can load');
  assert.match(config, /^\/\/ replay-gate\.config\.mjs/);
  writeFileSync(join(project, 'replay-gate.config.mjs'), config);
  mkdirSync(join(project, 'recordings'));
  mkdirSync(join(project, 'src'));
  const records = Array.from({ length: 118 }, (_, i) => JSON.stringify({ printedLines: i < 17 ? 5 : 3 }));
  writeFileSync(join(project, 'recordings/labels.jsonl'), `${records.join('\n')}\n`);
  writeFileSync(join(project, 'src/label.mjs'), 'export function layout() { return { lines: 1 }; }\n');
  await assert.rejects(
    run(join(project, 'node_modules/.bin/replay-gate'), [], { cwd: project }),
    (e: { code?: number; stdout?: string }) => e.code === 1 && /left the count at 17/.test(e.stdout ?? ''),
  );
});
