# replay-gate

Count the bugs your users actually hit, by replaying the recordings you already have.

![license](https://img.shields.io/badge/license-MIT-blue)
![node](https://img.shields.io/badge/node-%E2%89%A520.6-brightgreen)
![deps](https://img.shields.io/badge/runtime%20deps-0-brightgreen)
![tests](https://img.shields.io/badge/tests-27-brightgreen)

You write one **signature** per defect — a function that counts how many recorded sessions
hit it. replay-gate replays your corpus through two checkouts and shows the count move:

```text
$ npx replay-gate --baseline ../before

  overflowing-labels    17 →   5  -12   proof: breaking label.layout moved it 5→118
  labels-with-care     118 → 118    0   proof: breaking label.careTag moved it 118→11
  care-text-cut-short    5 →   5    0   proof: breaking label.careTag moved it 5→118

  3 signatures: 3 counted, 0 broken.
```

That −12 is 12 real sessions that used to break and now don't. Keep the signature and it
becomes a regression test made of real traffic: anything that pushes the count back up
exits 1.

The `proof:` column is the point of the tool. See [Why the proof](#why-the-proof).

## Install

```bash
npm install --save-dev replay-gate
```

```js
// replay-gate.config.mjs
import { defineGate } from 'replay-gate';

export default defineGate({
  corpus: ['./recordings/labels.jsonl'], // one JSON value per line, any shape
  modules: { label: './src/label.mjs' }, // resolved inside the checkout measured
  signatures: [{
    id: 'overflowing-labels',
    measure: ({ records, modules }) =>
      records.filter((r) => modules.label.layout(r.order).lines > 4).length,
    prove: { break: 'label.layout', with: () => () => ({ lines: 99 }) },
  }],
});
```

```bash
npx replay-gate                      # count against the current checkout
npx replay-gate --baseline ../before # count both, show the delta
```

Recordings are JSONL — one JSON value per line, in whatever shape you already store.
No schema is imposed and records reach `measure` untouched.

## Why the proof

A signature that **cannot** observe your change reports "no change". A signature reporting
a **genuine** no-op reports "no change". From the number alone they are identical, and they
mean opposite things: go build something else, versus you already fixed it and your ruler
is broken.

So every count is verified before it is shown. replay-gate sabotages the code the signature
depends on and requires the number to move. If it doesn't move, you get no number:

```text
  overflowing-labels  BROKEN   sabotaging label.layout left the count at 17; this signature
                               never observes the code it claims to measure

  1 signature: 0 counted, 1 broken.                                              # exit 1
```

The count above was *correct* — 17 labels really did overrun. It is refused because that
`measure` read `r.printedLines`: what the printer recorded, frozen at capture time. No
change to `layout` could ever move it. Reach your code through `modules` instead, and the
count becomes evidence.

## API

Five exports: `defineGate`, `runGate`, and the types `Gate`, `Signature`, `Outcome`.

### `defineGate(gate)`

Validates at import time, so a mistake is a loud error rather than a quiet pass.

| field | type | |
|---|---|---|
| `corpus` | `string[]` | JSONL files of recorded sessions. |
| `modules` | `Record<string, string>` | `alias → path`, resolved inside whichever checkout is being measured. |
| `signatures` | `Signature[]` | One per defect. |

### `Signature`

| field | required | |
|---|---|---|
| `id` | ✓ | Stable name, used in output and failures. |
| `measure({records, modules})` | ✓ | Return a number. Reach your code **only** through `modules` — a bare `import` resolves against the current checkout even while the baseline is being measured, and every number becomes a blend. |
| `prove` | ✓ | `{break: 'alias.export', with: (original) => replacement}`. Sabotage that must move the count. |
| `title` | | Description, shown when the row fails. |
| `direction` | | `'lower-better'` (default) or `'must-not-fall'`. |
| `cost` | | id of a signature this one may not be improved at the expense of. |

### `runGate(gate, {root, baseline, configDir})` → `Outcome`

`{rows, failed, failures}`, for running a gate inside a test suite you already have. A row
is `counted` (with `count`, plus `baseline` when comparing), `broken` (never with a count),
or `unavailable` when a checkout lacks the module.

### CLI

```text
replay-gate [--config <path>] [--root <dir>] [--baseline <dir>] [--json]
```

Exits 1 on a broken signature, a regressed count, or a benefit bought by degrading its
`cost`:

```text
overflowing-labels improved (17→0) by making labels-with-care worse (118→0)
```

## Notes

- **Sabotage to a value the real code doesn't already produce.** Land on the same count and
  the row reads BROKEN — nothing can distinguish a no-op sabotage from a blind signature.
- **Feed it raw stored payloads, not rendered output.** Anything rebuilt from a rendered
  view has already been through the transforms you are measuring.
- **Config file:** `.mjs` runs bare with the CLI. A `.ts` gate needs a loader such as `tsx`.
- **Worked example:** `npm run example` — 118 recordings, three signatures, two checkouts,
  in [`example/`](./example).

## License

MIT
