/**
 * Reading the two inputs: the recordings, and the code under test.
 *
 * Recordings: load the RAW payload your system stored, not a rendered view of
 * it. Anything rebuilt from rendered output has already been through the
 * transforms you are measuring, so it is a different string from the one the
 * code consumes — and such fixtures pass while the real input fails.
 *
 * Code: the one-ruler guarantee. The measuring code (this package plus your
 * gate file) is loaded once; the SUBJECT is loaded twice, from two roots, and
 * reaches a signature only as `ctx.modules`.
 */

import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export type Modules = Record<string, Record<string, unknown>>;

export function loadCorpus(files: string[], dir: string): unknown[] {
  const records: unknown[] = [];
  for (const file of files) {
    const path = resolve(dir, file);
    if (!existsSync(path)) throw new Error(`corpus file not found: ${path}`);
    readFileSync(path, 'utf8')
      .split('\n')
      .forEach((line, i) => {
        if (!line.trim()) return;
        try {
          records.push(JSON.parse(line));
        } catch (e) {
          throw new Error(`${file}:${i + 1} is not valid JSON — ${(e as Error).message}`);
        }
      });
  }
  if (!records.length) throw new Error(`no records found in: ${files.join(', ')}`);
  return records;
}

/**
 * A module this checkout lacks loads as an empty namespace and is named in
 * `missing`, so an older baseline degrades to a reported "n/a" row instead of
 * taking the comparison down — or, worse, quietly disappearing from it.
 */
export async function loadModules(
  root: string,
  spec: Record<string, string>,
): Promise<{ modules: Modules; missing: string[] }> {
  if (!existsSync(resolve(root))) throw new Error(`checkout root does not exist: ${resolve(root)}`);
  const modules: Modules = {};
  const missing: string[] = [];
  for (const [alias, specifier] of Object.entries(spec)) {
    const target = isAbsolute(specifier) ? specifier : resolve(root, specifier);
    try {
      modules[alias] = (await import(pathToFileURL(target).href)) as Record<string, unknown>;
    } catch {
      modules[alias] = {};
      missing.push(alias);
    }
  }
  return { modules, missing };
}

/** Swap one export for a sabotaged version, on a shallow copy — the real
 *  namespace is untouched, so the next measurement sees the genuine article. */
export function withBreak(modules: Modules, point: string, make: (original: unknown) => unknown): Modules {
  const dot = point.indexOf('.');
  const ns = modules[point.slice(0, dot)] ?? {};
  return { ...modules, [point.slice(0, dot)]: { ...ns, [point.slice(dot + 1)]: make(ns[point.slice(dot + 1)]) } };
}
