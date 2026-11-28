# Diff Two Texts Faster — account 2 (@reni)

[![make.fun](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/renimarisca/makefun-diff-speed-2/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/renimarisca/makefun-diff-speed-2/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

A faster drop-in for makefun-diff 1.0.0: `solve.js` answers every case
exactly as make.fun's own line diff does, and `main.ts` runs it over the
cases in `/input/cases.json`.

## How it is faster

The patch rule is fixed — common prefix, common suffix, then Myers's greedy
search with deletions winning ties — so the win is in how the search runs.
Both texts' lines are interned to small integer ids through one fresh table
per call, so the search's inner loop compares numbers and never allocates.
The search keeps a flat triangular trace of the furthest x per (d, k) and
rebuilds the one winning path by walking that trace backwards, so the hot
loop's only allocation is the trace itself. Nothing is cached from one case
to the next.

## Files

- `solve.js` — the diff: `run({ old, new })` returns the patch as one string.
- `main.ts` — the harness program: reads the cases, answers each with `run`,
  writes `/output/answers.json`.
- `.makefun/owner.json` — the entry's payout wallet.

## Bounty

[Diff two texts faster, 27 November 2026](https://make.fun/bounty/diff-speed-01-run-20261126) — $100, 10 places × $10, deadline 29 November 2026.
