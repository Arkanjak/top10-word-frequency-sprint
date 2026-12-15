# Fastest Top-10 Word Frequency Sprint in Node


[![make.fun · u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636.svg)](https://make.fun/bounty/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636)
[![rank](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636/Arkanjak/top10-word-frequency-sprint/rank.svg)](https://make.fun/bounty/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636)
[![reward](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636/Arkanjak/top10-word-frequency-sprint/reward.svg)](https://make.fun/bounty/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636)
A deterministic paper-trading bot for make.fun's `pumpfun-replay` template
Reads UTF-8 ASCII text (lowercase words `a-z` separated by whitespace) and
writes the top 10 most frequent words, one per line as `<word> <count>`,
sorted by count descending, then word lexicographically ascending. If fewer
than 10 distinct words exist, all of them are printed.

## How to run

```sh
node main.mjs
```

Three input modes, checked in this order:

1. If `/input` exists and contains `.in` files, each `/input/<id>.in` is
   processed to `/output/<id>.out` (`/output` is created if needed).
2. Else if an `input/` folder next to `main.mjs` contains `.in` files, each
   is processed to `output/<id>.out` next to `main.mjs`.
3. Else stdin is read and the result is written to stdout:

```sh
printf 'beta alpha beta gamma alpha beta\ndelta alpha\n' | node main.mjs
```

```text
alpha 3
beta 3
delta 1
gamma 1
```

No dependencies; Node standard library only.

## Algorithm

- The whole input is read synchronously as a `Buffer` and scanned byte by
  byte; separators are any bytes outside `a-z` (space, tab, newline, CR).
- Each word is hashed incrementally while scanning (FNV-1a style multiply
  via `Math.imul`, plus a final avalanche mix) — no string is allocated per
  word.
- Counts live in an open-addressing hash table backed by typed arrays
  (`Int32Array` start/length/count, `Uint32Array` hash). The table is sized
  from the input length up front and doubles when the load factor passes
  0.7. Collisions are resolved by linear probing and confirmed by comparing
  the actual bytes in the buffer, so words like `constructor` are safe.
- For the top 10: with few distinct words the entries are sorted directly.
  With many distinct words, a quickselect finds the 10th-largest count as a
  threshold; every word above it is in, and words exactly at the threshold
  are reduced to the lexicographically smallest ones needed to fill the
  list, so ties at the top-10 boundary are ordered correctly.
- Only the final (at most 10) words are decoded to strings for output.

## Example results

All bundled examples pass (`examples/input/*.in` piped through stdin,
diffed against `examples/reference/*.out`):

- `ex1-brief` — OK
- `ex2-edges` — OK
- `ex3-few` — OK
- `p1-practice` — OK (1,367,524 bytes, 209,644 tokens, 20,001 distinct;
  about 0.19–0.20 s wall / 0.13–0.14 s user per run including Node startup
  on the build machine)

Folder mode was also verified by copying `main.mjs` plus an `input/`
folder to a scratch directory and running it from elsewhere; the produced
`output/*.out` matched the references.
