// Nonogram solver for make.fun nonogram-solver-01-run-20261202.
// Plain JavaScript, Node stdlib only. Reads /input/<id>/puzzle.txt, writes
// /output/<id>/solution.txt for each instance in one run.
//
// Method: exact DP line solving propagated to a fixed point, then full
// probing at the root, then depth-first search over single-cell branches.
// All work is budgeted in line-solve units (a fixed count scaled by grid
// size). The wall clock is never read: two executions are byte-identical.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const UNKNOWN = 0;
const FILLED = 1;
const EMPTY = 2;

// ---------------------------------------------------------------- parsing
function readPuzzle(text) {
  const lines = text.trim().split('\n');
  const [width, height] = lines[0].split(' ').map(Number);
  const clue = (l) => (l.trim() === '0' ? [] : l.trim().split(/\s+/).map(Number));
  const rows = lines.slice(1, 1 + height).map(clue);
  const cols = lines.slice(1 + height, 1 + height + width).map(clue);
  return { width, height, rows, cols };
}

function gridText(puzzle, grid) {
  const out = [];
  for (let y = 0; y < puzzle.height; y++) {
    let row = '';
    for (let x = 0; x < puzzle.width; x++) row += grid[y * puzzle.width + x] === FILLED ? '#' : '.';
    out.push(row);
  }
  return out.join('\n') + '\n';
}

// ------------------------------------------------------- exact line solver
// Scratch buffers reused across calls (solveLine is never re-entered).
let fwd = new Uint8Array(0);
let bwd = new Uint8Array(0);
let canEmpty = new Uint8Array(0);
let fillMark = new Int32Array(0);
let prefE = new Int32Array(0);
let prefF = new Int32Array(0);

function ensureScratch(k, L) {
  if (fwd.length < (k + 1) * (L + 1)) fwd = new Uint8Array((k + 1) * (L + 1));
  if (bwd.length < (k + 1) * (L + 2)) bwd = new Uint8Array((k + 1) * (L + 2));
  if (canEmpty.length < L) canEmpty = new Uint8Array(L);
  if (fillMark.length < L + 1) fillMark = new Int32Array(L + 1);
  if (prefE.length < L + 1) prefE = new Int32Array(L + 1);
  if (prefF.length < L + 1) prefF = new Int32Array(L + 1);
}

// Solve one line exactly: `line` (UNKNOWN/FILLED/EMPTY) against `clue`.
// Writes the cells every consistent placement agrees on into `out`
// (UNKNOWN where placements disagree). Returns false on contradiction.
function solveLine(line, clue, out) {
  const L = line.length;
  const k = clue.length;
  ensureScratch(k, L);
  const W1 = L + 1;
  const W2 = L + 2;
  // Zero the tables: fwd[j][0] (j>=1) and bwd[j][L] (j<k) are never written
  // by the recurrences below but are read, so stale reuse would corrupt them.
  fwd.fill(0, 0, (k + 1) * W1);
  bwd.fill(0, 0, (k + 1) * W2);
  for (let i = 0; i < L; i++) {
    prefE[i + 1] = prefE[i] + (line[i] === EMPTY ? 1 : 0);
    prefF[i + 1] = prefF[i] + (line[i] === FILLED ? 1 : 0);
  }
  const noEmpty = (a, b) => prefE[b] - prefE[a] === 0;
  const noFilled = (a, b) => prefF[b] - prefF[a] === 0;
  // fwd[j*(L+1)+i]: blocks 0..j-1 fit in [0, i).
  for (let i = 0; i <= L; i++) fwd[i] = noFilled(0, i) ? 1 : 0;
  for (let j = 1; j <= k; j++) {
    const len = clue[j - 1];
    const base = j * W1;
    const prev = (j - 1) * W1;
    for (let i = 1; i <= L; i++) {
      let ok = fwd[base + i - 1] === 1 && line[i - 1] !== FILLED;
      const s = i - len;
      if (!ok && s >= 0 && noEmpty(s, i)) {
        if (j === 1) ok = fwd[s] === 1;
        else ok = s >= 1 && line[s - 1] !== FILLED && fwd[prev + s - 1] === 1;
      }
      fwd[base + i] = ok ? 1 : 0;
    }
  }
  if (fwd[k * W1 + L] !== 1) return false;
  // bwd[j*(L+2)+i]: blocks j..k-1 fit in [i, L).
  for (let i = 0; i <= L; i++) bwd[k * W2 + i] = noFilled(i, L) ? 1 : 0;
  for (let j = k - 1; j >= 0; j--) {
    const len = clue[j];
    const base = j * W2;
    const next = (j + 1) * W2;
    for (let i = L - 1; i >= 0; i--) {
      let ok = line[i] !== FILLED && bwd[base + i + 1] === 1;
      const e = i + len;
      if (!ok && e <= L && noEmpty(i, e)) {
        if (j === k - 1) ok = bwd[k * W2 + e] === 1;
        else ok = e < L && line[e] !== FILLED && bwd[next + e + 1] === 1;
      }
      bwd[base + i] = ok ? 1 : 0;
    }
  }
  // Cell c can be empty iff some split j has fwd[j][c] and bwd[j][c+1].
  canEmpty.fill(0, 0, L);
  for (let c = 0; c < L; c++) {
    if (line[c] === FILLED) continue;
    for (let j = 0; j <= k; j++) {
      if (fwd[j * W1 + c] === 1 && bwd[j * W2 + c + 1] === 1) { canEmpty[c] = 1; break; }
    }
  }
  // Cell c can be filled iff some block placement covers it.
  fillMark.fill(0, 0, L + 1);
  for (let j = 0; j < k; j++) {
    const len = clue[j];
    for (let s = 0; s + len <= L; s++) {
      if (!noEmpty(s, s + len)) continue;
      const left = j === 0 ? fwd[s] === 1
        : s >= 1 && line[s - 1] !== FILLED && fwd[j * W1 + s - 1] === 1;
      if (!left) continue;
      const e = s + len;
      const right = j === k - 1 ? bwd[k * W2 + e] === 1
        : e < L && line[e] !== FILLED && bwd[(j + 1) * W2 + e + 1] === 1;
      if (!right) continue;
      fillMark[s]++;
      fillMark[e]--;
    }
  }
  let run = 0;
  for (let c = 0; c < L; c++) {
    run += fillMark[c];
    const f = run > 0;
    const e = canEmpty[c] === 1;
    if (!f && !e) return false;
    out[c] = f && e ? UNKNOWN : f ? FILLED : EMPTY;
  }
  return true;
}

// ------------------------------------------------------------ propagation
// Line solving to a fixed point on `grid` (changed in place). `work` is a
// shared counter object {n} counting solveLine calls; stops when
// work.n exceeds `budget` and reports 'stuck' (budget exhaustion is a
// deterministic function of the puzzle, not the clock).
// Returns {status: 'solved'|'stuck'|'contradiction'}.
function lineSolve(puzzle, grid, budget, work, dirtyRows, dirtyCols) {
  const { width: W, height: H, rows, cols } = puzzle;
  const rowDirty = dirtyRows ?? new Uint8Array(H).fill(1);
  const colDirty = dirtyCols ?? new Uint8Array(W).fill(1);
  const rowBuf = new Int8Array(W);
  const rowOut = new Int8Array(W);
  const colBuf = new Int8Array(H);
  const colOut = new Int8Array(H);
  for (let more = true; more;) {
    more = false;
    for (let y = 0; y < H; y++) {
      if (!rowDirty[y]) continue;
      rowDirty[y] = 0;
      let unknown = 0;
      for (let x = 0; x < W; x++) {
        rowBuf[x] = grid[y * W + x];
        if (rowBuf[x] === UNKNOWN) unknown++;
      }
      if (unknown === 0) continue;
      if (++work.n > budget) return { status: 'stuck' };
      if (!solveLine(rowBuf, rows[y], rowOut)) return { status: 'contradiction' };
      for (let x = 0; x < W; x++) {
        if (rowOut[x] !== rowBuf[x]) {
          grid[y * W + x] = rowOut[x];
          colDirty[x] = 1;
          more = true;
        }
      }
    }
    for (let x = 0; x < W; x++) {
      if (!colDirty[x]) continue;
      colDirty[x] = 0;
      let unknown = 0;
      for (let y = 0; y < H; y++) {
        colBuf[y] = grid[y * W + x];
        if (colBuf[y] === UNKNOWN) unknown++;
      }
      if (unknown === 0) continue;
      if (++work.n > budget) return { status: 'stuck' };
      if (!solveLine(colBuf, cols[x], colOut)) return { status: 'contradiction' };
      for (let y = 0; y < H; y++) {
        if (colOut[y] !== colBuf[y]) {
          grid[y * W + x] = colOut[y];
          rowDirty[y] = 1;
          more = true;
        }
      }
    }
  }
  for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) return { status: 'stuck' };
  return { status: verify(puzzle, grid) ? 'solved' : 'contradiction' };
}

function lineClue(cells) {
  const out = [];
  let run = 0;
  for (const c of cells) {
    if (c === FILLED) run++;
    else if (run > 0) { out.push(run); run = 0; }
  }
  if (run > 0) out.push(run);
  return out;
}

function verify(puzzle, grid) {
  const { width: W, height: H, rows, cols } = puzzle;
  const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
  for (let y = 0; y < H; y++) if (!same(lineClue(grid.subarray(y * W, (y + 1) * W)), rows[y])) return false;
  for (let x = 0; x < W; x++) {
    if (!same(lineClue(Array.from({ length: H }, (_, y) => grid[y * W + x])), cols[x])) return false;
  }
  return true;
}

// ----------------------------------------------------------------- probing
// One trial: set `cell` to `value` on a copy, line-solve from the dirty
// lines only. Returns {grid, status}.
function trial(puzzle, grid, cell, value, budget, work) {
  const { width: W, height: H } = puzzle;
  const g = grid.slice();
  g[cell] = value;
  const dr = new Uint8Array(H);
  const dc = new Uint8Array(W);
  dr[(cell / W) | 0] = 1;
  dc[cell % W] = 1;
  const r = lineSolve(puzzle, g, budget, work, dr, dc);
  return { grid: g, status: r.status };
}

// Probing on `grid` (changed in place): line-solve, then try every unknown
// cell both ways; a value that contradicts is ruled out (the other value's
// trial grid is adopted, its deductions are sound), cells both trials agree
// on are set. Repeats until a full pass moves nothing.
function probe(puzzle, grid, budget, work) {
  let r = lineSolve(puzzle, grid, budget, work);
  if (r.status !== 'stuck' || work.n > budget) return r.status;
  for (let moved = true; moved;) {
    moved = false;
    for (let cell = 0; cell < grid.length; cell++) {
      if (grid[cell] !== UNKNOWN) continue;
      if (work.n > budget) return 'stuck';
      const a = trial(puzzle, grid, cell, FILLED, budget, work);
      if (a.status === 'solved') { grid.set(a.grid); return 'solved'; }
      const b = trial(puzzle, grid, cell, EMPTY, budget, work);
      if (work.n > budget) return 'stuck';
      if (b.status === 'solved' && a.status === 'contradiction') { grid.set(b.grid); return 'solved'; }
      if (a.status === 'contradiction' && b.status === 'contradiction') return 'contradiction';
      let changed = false;
      if (a.status === 'contradiction') { grid.set(b.grid); changed = true; }
      else if (b.status === 'contradiction') { grid.set(a.grid); changed = true; }
      else {
        for (let i = 0; i < grid.length; i++) {
          if (grid[i] === UNKNOWN && a.grid[i] !== UNKNOWN && a.grid[i] === b.grid[i]) {
            grid[i] = a.grid[i];
            changed = true;
          }
        }
        if (changed) {
          r = lineSolve(puzzle, grid, budget, work);
          if (r.status !== 'stuck') return r.status;
        }
      }
      if (changed) moved = true;
    }
  }
  return 'stuck';
}

// ------------------------------------------------------------------ search
// Branch cell: first unknown cell of the row or column with the fewest
// unknown cells (most constrained line first).
function branchCell(puzzle, grid) {
  const { width: W, height: H } = puzzle;
  let best = -1;
  let bestCount = Infinity;
  for (let y = 0; y < H; y++) {
    let n = 0;
    let first = -1;
    for (let x = 0; x < W; x++) {
      if (grid[y * W + x] === UNKNOWN) { n++; if (first < 0) first = y * W + x; }
    }
    if (n > 0 && n < bestCount) { bestCount = n; best = first; }
  }
  for (let x = 0; x < W; x++) {
    let n = 0;
    let first = -1;
    for (let y = 0; y < H; y++) {
      if (grid[y * W + x] === UNKNOWN) { n++; if (first < 0) first = y * W + x; }
    }
    if (n > 0 && n < bestCount) { bestCount = n; best = first; }
  }
  return best;
}

// ------------------------------------------------------------------ search
// Depth-first search with an explicit stack (no recursion depth risk).
// `nodes` counts visited nodes; the search stops when nodes.n exceeds
// `nodeBudget` or work.n exceeds `budget`. Branch value FILLED first
// (planted density is above half), branch cell the first unknown of the
// most constrained line. Each child node is settled by line solving from
// the two dirty lines of the cell just set, not by a full rescan: on a
// big grid a full rescan costs ~130 line solves a node while an
// incremental settle costs only the lines propagation actually touches.
// Returns the solved grid or null.
function search(puzzle, startGrid, budget, work, nodeBudget) {
  const { width: W, height: H } = puzzle;
  const nodes = { n: 0 };
  // Stack frames: {grid, cell, next, setCell, settled} where next is the
  // next value to try (0 = FILLED, 1 = EMPTY, 2 = done), setCell the cell
  // this frame set on its parent's grid (-1 for the root), settled whether
  // the grid is at a line-solving fixed point.
  const stack = [{ grid: startGrid, cell: -1, next: 0, setCell: -1, settled: false }];
  while (stack.length > 0) {
    const frame = stack[stack.length - 1];
    if (!frame.settled) {
      if (++nodes.n > nodeBudget || work.n > budget) return null;
      let r;
      if (frame.setCell < 0) {
        r = lineSolve(puzzle, frame.grid, budget, work);
      } else {
        const dr = new Uint8Array(H);
        const dc = new Uint8Array(W);
        dr[(frame.setCell / W) | 0] = 1;
        dc[frame.setCell % W] = 1;
        r = lineSolve(puzzle, frame.grid, budget, work, dr, dc);
      }
      if (r.status === 'solved') return frame.grid;
      if (r.status === 'contradiction' || work.n > budget) { stack.pop(); continue; }
      frame.settled = true;
      frame.cell = branchCell(puzzle, frame.grid);
      if (frame.cell < 0) { stack.pop(); continue; }
    }
    if (frame.next >= 2 || nodes.n > nodeBudget || work.n > budget) { stack.pop(); continue; }
    const value = frame.next === 0 ? FILLED : EMPTY;
    frame.next++;
    const g = frame.grid.slice();
    g[frame.cell] = value;
    stack.push({ grid: g, cell: -1, next: 0, setCell: frame.cell, settled: false });
  }
  return null;
}

// ------------------------------------------------------------- one puzzle
// Work budget in line-solve units, scaled by grid size only (never time).
// Two tiers, split at 2,500 cells (the 40-50 tier tops out at 50x50):
//   - up to 2,500 cells: line solving, then full probing (which is what
//     solves the mid-size puzzles), then DFS with a node cap;
//   - above 2,500 cells (the 60-70 tier): probing cannot solve these
//     within any affordable budget (the kit's own probing search runs
//     minutes without solving one), so it is skipped and the DFS gets a
//     small fixed node budget instead. Each big puzzle then fails in
//     about a second instead of eating the wall.
function solveOne(puzzle) {
  const cells = puzzle.width * puzzle.height;
  const budget = 100000 + 60 * cells;
  const work = { n: 0 };
  const grid = new Int8Array(cells);
  let status = lineSolve(puzzle, grid, budget, work);
  if (status.status === 'solved') return { grid, solved: true, work: work.n };
  if (status.status === 'contradiction') return { grid, solved: false, work: work.n };
  if (cells <= 2500) {
    const probeBudget = 60000 + 15 * cells;
    const probeStatus = probe(puzzle, grid, probeBudget, work);
    if (probeStatus === 'solved') return { grid, solved: true, work: work.n };
    if (probeStatus === 'contradiction') return { grid, solved: false, work: work.n };
    const found = search(puzzle, grid, budget, work, 1500 + cells);
    if (found) return { grid: found, solved: true, work: work.n };
  } else {
    const found = search(puzzle, grid, budget, work, 800);
    if (found) return { grid: found, solved: true, work: work.n };
  }
  // Budget exhausted: answer with the partial grid (unknowns as empty).
  // A valid format that earns 0 for this instance, but keeps the run valid.
  return { grid, solved: false, work: work.n };
}

// ------------------------------------------------------------------ driver
const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
for (const id of readdirSync(I).sort()) {
  const puzzle = readPuzzle(readFileSync(join(I, id, 'puzzle.txt'), 'utf8'));
  const { grid } = solveOne(puzzle);
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), gridText(puzzle, grid));
}
