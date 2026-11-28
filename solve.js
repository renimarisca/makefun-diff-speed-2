// solve.js — a faster drop-in for makefun-diff 1.0.0 (account 2, @reni).
//
// One call, run({ old, new }), returns make.fun's own patch of the two texts
// as one string. The patch is fixed by the competition's rule: cut each text
// into lines after every "\n" (a "\r" stays part of its line, and a last line
// with no "\n" is a line too), keep the common prefix of lines and then the
// common suffix of what is left, join the middles with Myers's greedy search
// — on each diagonal keep the path that reaches furthest into the old text,
// deletions winning ties — and format the runs into hunks with three lines of
// context on each side.
//
// Speed comes from searching integers, not strings. Both texts' lines are
// interned to small ids through one fresh table per call, so the search's
// inner loop compares numbers and never allocates. The search keeps a flat
// triangular trace of the furthest x per (d, k) and rebuilds the one winning
// path by walking that trace backwards, so the hot loop's only allocation is
// the trace itself. Nothing is kept from one call to the next: every run()
// builds its own table, and the answer depends only on its input.
//
// Op kinds, as small numbers so the runs pack tightly.
const KEEP = 0;
const DEL = 1;
const INS = 2;

/** Cut a text into lines, each keeping its "\n"; the last line may lack one. */
function splitLines(text) {
  const lines = [];
  let start = 0;
  for (;;) {
    const nl = text.indexOf('\n', start);
    if (nl === -1) break;
    lines.push(text.slice(start, nl + 1));
    start = nl + 1;
  }
  if (start < text.length) lines.push(text.slice(start));
  return lines;
}

/**
 * Intern both texts' lines to integer ids. One fresh table per call, so the
 * two texts share ids (equal lines compare equal) and no state leaks between
 * cases. Returns [oldIds, newIds] as Int32Arrays.
 */
function internLines(oldLines, newLines) {
  const table = new Map();
  const a = new Int32Array(oldLines.length);
  const b = new Int32Array(newLines.length);
  let next = 0;
  for (let i = 0; i < oldLines.length; i++) {
    const s = oldLines[i];
    let id = table.get(s);
    if (id === undefined) {
      id = next++;
      table.set(s, id);
    }
    a[i] = id;
  }
  for (let i = 0; i < newLines.length; i++) {
    const s = newLines[i];
    let id = table.get(s);
    if (id === undefined) {
      id = next++;
      table.set(s, id);
    }
    b[i] = id;
  }
  return [a, b];
}

/**
 * Myers's greedy search over the two middle slices (Int32Arrays), returning
 * the edit runs in order: [{ kind, count }] with kinds KEEP/DEL/INS.
 *
 * The trace is one flat Int32Array. Diagonal k at depth d lives at
 * d*d + (k + d) and holds the furthest x (old lines consumed) reached on
 * that diagonal after d edits and its snake, or -1 when the diagonal was
 * never reached at d. The array grows by doubling, so its total size stays
 * proportional to the square of the edit distance actually found.
 */
function myersRuns(a, b) {
  const n = a.length;
  const m = b.length;
  // The trace starts sized for the edit distances these cases carry
  // (a few thousand) and doubles if one runs longer. It is never filled
  // with a sentinel: every slot the search or the walk-back reads was
  // written by its own depth's loop first, so the array's zero fill is
  // never mistaken for a value.
  let cap = 4096;
  let trace = new Int32Array((cap + 1) * (cap + 1));

  // The opening snake: every line equal in both, from the first lines.
  let x = 0;
  let y = 0;
  while (x < n && y < m && a[x] === b[y]) {
    x++;
    y++;
  }
  trace[0] = x;
  if (x >= n && y >= m) return n === 0 && m === 0 ? [] : [{ kind: KEEP, count: n }];

  let foundD = -1;
  // d = 1, 2, ... edits; k steps by 2 so its parity always matches d.
  for (let d = 1; d <= n + m; d++) {
    if (d > cap) {
      let nextCap = cap;
      while (nextCap < d) nextCap *= 2;
      const grown = new Int32Array((nextCap + 1) * (nextCap + 1));
      grown.set(trace);
      trace = grown;
      cap = nextCap;
    }
    const basePrev = (d - 1) * (d - 1);
    const baseCur = d * d;
    let done = false;
    for (let j = 0; j <= 2 * d; j += 2) {
      const k = j - d;
      // Predecessor on k - 1 (a deletion) and on k + 1 (an insertion), from d - 1.
      const prevDel = j >= 2 ? trace[basePrev + j - 2] : -1;
      const prevIns = j <= 2 * d - 2 ? trace[basePrev + j] : -1;
      // A deletion is possible while the predecessor still has an old line
      // left; an insertion while it still has a new line left. The y of the
      // insertion's predecessor is its x minus its diagonal (k + 1).
      const canDel = prevDel >= 0 && prevDel < n;
      const canIns = prevIns >= 0 && prevIns - (k + 1) < m;
      if (!canDel && !canIns) {
        trace[baseCur + j] = -1;
        continue;
      }
      // Furthest into the old text wins; a tie goes to the deletion.
      const byDel = canDel ? prevDel + 1 : -2;
      const byIns = canIns ? prevIns : -2;
      if (byDel >= byIns) {
        x = prevDel + 1;
      } else {
        x = prevIns;
      }
      y = x - k;
      // The snake: every line equal in both, as far as it goes.
      while (x < n && y < m && a[x] === b[y]) {
        x++;
        y++;
      }
      trace[baseCur + j] = x;
      if (x >= n && y >= m) {
        foundD = d;
        done = true;
        break;
      }
    }
    if (done) break;
  }
  if (foundD === -1) throw new Error('diff-speed-2: the search ended without reaching both ends');

  // Walk the trace backwards from (n, m) at depth foundD, collecting runs.
  // The step into this depth is decided first, from the trace at depth
  // d - 1: that fixes the post-edit point, and the snake is then undone
  // exactly down to it. (Undoing the snake by comparing lines would run
  // past the post-edit point whenever the line before it happens to match,
  // and would swallow the edit's own line as a keep.)
  const rev = [];
  const pushOp = (kind) => {
    const last = rev[rev.length - 1];
    if (last !== undefined && last.kind === kind) last.count++;
    else rev.push({ kind, count: 1 });
  };
  x = n;
  y = m;
  let d = foundD;
  while (d > 0) {
    const k = x - y;
    const basePrev = (d - 1) * (d - 1);
    const j = k + d;
    const prevDel = j >= 2 ? trace[basePrev + j - 2] : -1;
    const prevIns = j <= 2 * d - 2 ? trace[basePrev + j] : -1;
    const canDel = prevDel >= 0 && prevDel < n;
    const canIns = prevIns >= 0 && prevIns - (k + 1) < m;
    const byDel = canDel ? prevDel + 1 : -2;
    const byIns = canIns ? prevIns : -2;
    let px;
    let py;
    if (byDel >= byIns) {
      px = prevDel + 1;
      py = px - k;
    } else {
      px = prevIns;
      py = px - k;
    }
    // The snake ran from the post-edit point (px, py) to here; undo it.
    const snake = x - px;
    for (let i = 0; i < snake; i++) pushOp(KEEP);
    x = px;
    y = py;
    // The edit step itself, back to the predecessor's post-snake point.
    if (byDel >= byIns) {
      pushOp(DEL);
      x = prevDel;
      y = x - (k - 1);
    } else {
      pushOp(INS);
      x = prevIns;
      y = x - (k + 1);
    }
    d--;
  }
  // Undo the opening snake: it started at the first lines, so comparing
  // backwards from its end lands exactly back at them.
  while (x > 0 && y > 0 && a[x - 1] === b[y - 1]) {
    pushOp(KEEP);
    x--;
    y--;
  }
  rev.reverse();
  return rev;
}

/** One patch line: its op, the line, and "%" on its own line when it had no newline. */
function patchLine(op, line) {
  return line.endsWith('\n') ? op + line : op + line + '\n%\n';
}

/**
 * Format the runs into the patch: the header, then hunks of at most three
 * kept lines of context on each side, change runs at most six kept lines
 * apart sharing a hunk, deletions listed before insertions inside a run.
 */
function renderPatch(oldLines, newLines, runs) {
  const n = oldLines.length;
  const m = newLines.length;
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    if (r.kind === KEEP) {
      o += r.count;
      p += r.count;
      continue;
    }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === DEL) {
      c.dels += r.count;
      o += r.count;
      deleted += r.count;
    } else {
      c.ins += r.count;
      p += r.count;
      inserted += r.count;
    }
  }
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 6) h.push(c);
    else hunks.push([c]);
  }
  const out = [`makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - 3);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(3, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(patchLine('=', oldLines[at]));
      for (let i = 0; i < c.dels; i++) out.push(patchLine('-', oldLines[c.o + i]));
      for (let i = 0; i < c.ins; i++) out.push(patchLine('+', newLines[c.p + i]));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(patchLine('=', oldLines[at]));
  }
  return out.join('');
}

/** make.fun's own patch of one case's input, as one string. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('diff-speed-2: run takes { old, new }, two strings');
  }
  const oldLines = splitLines(input.old);
  const newLines = splitLines(input.new);
  const [a, b] = internLines(oldLines, newLines);
  const n = a.length;
  const m = b.length;
  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++;
  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  runs.push(...myersRuns(a.subarray(prefix, n - suffix), b.subarray(prefix, m - suffix)));
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });
  return renderPatch(oldLines, newLines, runs);
}
