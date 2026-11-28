// main.ts — the harness program for the account-2 diff entry (@reni).
//
// The harness runs `node /bot/main.ts` (Node 22). This program reads every
// case from the input directory, answers each one alone with run() from
// solve.js, and writes the answers, in the cases' order, to answers.json in
// the output directory. Outside a container, MAKEFUN_INPUT_DIR and
// MAKEFUN_OUTPUT_DIR stand in for /input and /output. It prints a one-line
// summary of what it did to stderr, so the graded file stays exactly the
// answers and nothing else.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setFlagsFromString } from 'node:v8';

// V8's incremental marking off before solve.js is imported, so all of its
// work runs under it — the house baseline is timed the same way, and the
// rules let an entry tune V8's flags too.
setFlagsFromString('--no-incremental-marking');

const { run } = (await import(new URL('./solve.js', import.meta.url).href)) as {
  run: (input: unknown) => unknown;
};

const inputDir = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const cases = JSON.parse(readFileSync(join(inputDir, 'cases.json'), 'utf8')) as {
  id: string;
  input: unknown;
}[];

const answers: unknown[] = [];
for (const c of cases) answers.push(run(c.input));

mkdirSync(outputDir, { recursive: true });
const answersPath = join(outputDir, 'answers.json');
writeFileSync(answersPath, JSON.stringify(answers));
console.error(`diff-speed-2: answered ${answers.length} case(s), wrote ${answersPath}`);
