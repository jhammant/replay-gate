# replay-gate

Turn the session recordings you already have into regression tests: replay real
user traffic through your code, count the bugs your users actually hit — and
refuse to print any count that can't prove it would move if the code did.

```bash
npm install --save-dev replay-gate
```

```ts
// replay-gate.config.ts — recordings from a plant-nursery label printer
import { defineGate } from 'replay-gate';

export default defineGate({
  corpus: ['./recordings/labels.jsonl'], // one JSON value per line, any shape
  modules: { label: './src/label.ts' },  // resolved inside the checkout measured
  signatures: [{
    id: 'overflowing-labels',            // labels that overrun the 4-line stock
    measure: ({ records }) =>
      records.filter((r) => r.printedLines > 4).length,
    prove: { break: 'label.layout', with: () => () => ({ lines: 99 }) },
  }],
});
```

```
$ npx replay-gate

  overflowing-labels  BROKEN   sabotaging label.layout left the count at 17; this signature
                               never observes the code it claims to measure

  1 signature: 0 counted, 1 broken.                                              # exit 1
```

The count was even correct — 17 labels really did overrun. It is refused anyway
because `measure` reads `printedLines`: what the printer *recorded*, frozen at
capture. No change to `layout` could move it. Call the code instead:

```ts
  measure: ({ records, modules }) =>
    records.filter((r) => modules.label.layout(r.order).lines > 4).length,
```

```
  overflowing-labels  5   proof: breaking label.layout moved it 5→118
```

Now fix the bug and measure against the code that shipped before it — both
checkouts measured by the one loaded gate in one process, one ruler:

```
$ npx replay-gate --baseline ../before

  overflowing-labels  17 → 5  -12   proof: breaking label.layout moved it 5→118
```

That −12 is your evidence. Keep the signature: it is now a regression test made
of real traffic, and anything that pushes the count back up exits 1.

## Why

Recordings of real usage are the best test data you own: the inputs your users
actually sent, in shapes nobody would have invented, already sitting on disk.
What they lack is a verdict — so you write one signature per defect, count it
across the corpus, and keep the count.

The catch is that a signature which *cannot* observe your change reports "no
change" — exactly what a signature reporting a genuine no-op reports. One says
go build something else; the other says you already fixed it and your ruler is
broken, and from the number alone they are identical. So every count is checked
before it is shown: sabotage the code it depends on, or feed it a record it must
react to, and require the number to move. If it doesn't, you get BROKEN and a
non-zero exit — never a number.

## API

Five exports: `defineGate`, `runGate`, and the types `Gate`, `Signature`, `Outcome`.

**`defineGate(gate)`** validates at import time, so a mistake is a loud error rather than a quiet pass.

| field | |
|---|---|
| `corpus` | JSONL files. One JSON value per line, in whatever shape you already store — no schema is imposed, records reach `measure` untouched. |
| `modules` | `alias → path`, resolved inside whichever checkout is being measured. |

**`signatures`** — one per defect:

| field | |
|---|---|
| `id` | stable name, used in output and failures. |
| `title` | optional description, shown when the row fails. |
| `measure({records, modules})` | return a number. Reach your code **only** through `modules` — a bare `import` resolves against the current checkout even while the baseline is being measured, and every number becomes a blend. |
| `prove` | `{break: 'alias.export', with: (original) => replacement}` to sabotage, or `{seed: record}` for a record the count must react to. Required. |
| `direction` | `'lower-better'` (default) or `'must-not-fall'`. |
| `cost` | id of a signature this one may not be improved at the expense of. |

**`runGate(gate, {root, baseline, configDir})`** → `Outcome` — `{rows, failed,
failures}`, for running a gate inside a test suite you already have. A row is
`counted` (with `count`, plus `baseline` when comparing), `broken` (never with a
count), or `unavailable` when a checkout lacks the module.

**CLI:** `replay-gate [--config <p>] [--root <dir>] [--baseline <dir>] [--json]`.
Exit 1 on a broken signature, a regressed count, or a benefit bought by
degrading its `cost` — `overflowing-labels improved (17→0) by making
labels-with-care worse (118→0)`.

## Notes

- Sabotage to a value the real code doesn't already produce: land on the same
  count and the row reads BROKEN, since nothing can tell a no-op sabotage from
  a blind signature.
- Feed it raw stored payloads, not rendered output: anything rebuilt from a
  rendered view has already been through the transforms you're measuring.
- Node ≥ 20.6, zero runtime dependencies. A `.ts` gate file needs a loader such
  as `tsx`; a `.mjs` gate file runs bare.
- `npm run example` runs the worked example in [`example/`](./example): 118
  recordings, three signatures, two checkouts.

MIT.
