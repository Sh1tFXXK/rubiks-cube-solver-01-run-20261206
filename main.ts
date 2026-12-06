// Rubik's cube two-phase solver, written from scratch for
// rubiks-cube-solver-01-run-20261206. Move definitions follow the kit's own
// subject file (program/generator/subject/cube.mjs); the search below is my
// own implementation of the two-phase idea (phase 1: orient everything and
// put the UD-slice edges in the slice; phase 2: solve the rest with only
// U/D quarter turns and half turns of the other faces).
//
// Deterministic: the search is bounded by node counts, never by the clock.

import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------- cube model
const FACES = 'URFDLB';
// The six face turns as cubie permutations/orientation changes. Values are
// the kit's subject definition (cube.mjs BASIC), transcribed as numbers:
// cp/co over corners URF UFL ULB UBR DFR DLF DBL DRB (0..7),
// ep/eo over edges UR UF UL UB DR DF DL DB FR FL BL BR (0..11).
const BASIC = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // U
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // R
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] }, // F
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // D
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // L
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] }, // B
];
const OPP = [3, 4, 5, 0, 1, 2]; // opposite face

// Facelet indices of each corner / edge (Kociemba order, faces U R F D L B).
const CORNER_FACELET = [[8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11], [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51]];
const EDGE_FACELET = [[5, 10], [7, 19], [3, 37], [1, 46], [32, 16], [28, 25], [30, 43], [34, 52], [23, 12], [21, 41], [50, 39], [48, 14]];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

function makeState() {
  return { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
}
function cloneState(s) { return { cp: s.cp.slice(), co: s.co.slice(), ep: s.ep.slice(), eo: s.eo.slice() }; }

function applyFace(s, fi) {
  const m = BASIC[fi];
  const ocp = s.cp, oco = s.co, oep = s.ep, oeo = s.eo;
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let to = 0; to < 8; to++) { const from = m.cp[to]; cp[to] = ocp[from]; co[to] = (oco[from] + m.co[to]) % 3; }
  for (let to = 0; to < 12; to++) { const from = m.ep[to]; ep[to] = oep[from]; eo[to] = (oeo[from] + m.eo[to]) % 2; }
  s.cp = cp; s.co = co; s.ep = ep; s.eo = eo;
}
function applyMove(s, m) {
  const fi = (m / 3) | 0, pw = m % 3;
  for (let k = 0; k <= pw; k++) applyFace(s, fi);
}
function applyMoves(s, moves) { for (const m of moves) applyMove(s, m); return s; }
function isSolved(s) {
  for (let i = 0; i < 8; i++) if (s.cp[i] !== i || s.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (s.ep[i] !== i || s.eo[i] !== 0) return false;
  return true;
}

/** Parse a 54-letter facelet string into cubies, or null if invalid. */
function fromFacelets(str) {
  if (typeof str !== 'string') return null;
  const s = str.trim();
  if (!/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const c = makeState();
  const seenC = new Set();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    c.cp[i] = j;
    c.co[i] = ori;
  }
  const seenE = new Set();
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]];
    const b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) { j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a); o = 1; }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    c.ep[i] = j;
    c.eo[i] = o;
  }
  return c;
}

function moveName(m) { return FACES[(m / 3) | 0] + ['', '2', "'"][m % 3]; }
function movesToString(moves) { return moves.map(moveName).join(' '); }

// ---------------------------------------------------------------- coordinates
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
// Binomial coefficients C[n][k], n <= 12.
const C = [];
for (let n = 0; n <= 12; n++) { C.push(new Array(13).fill(0)); C[n][0] = 1; for (let k = 1; k <= n; k++) C[n][k] = C[n - 1][k - 1] + C[n - 1][k]; }

function permToIndex(arr) {
  const n = arr.length;
  let idx = 0;
  for (let i = 0; i < n - 1; i++) {
    let c = 0;
    for (let j = i + 1; j < n; j++) if (arr[j] < arr[i]) c++;
    idx += c * FACT[n - 1 - i];
  }
  return idx;
}
function indexToPerm(idx, n) {
  const out = new Array(n);
  const avail = [];
  for (let i = 0; i < n; i++) avail.push(i);
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const c = (idx / f) | 0;
    idx = idx % f;
    out[i] = avail.splice(c, 1)[0];
  }
  return out;
}

function flipOf(s) { let v = 0; for (let i = 0; i < 11; i++) v |= s.eo[i] << i; return v; }
function twistOf(s) { let v = 0, mul = 1; for (let i = 0; i < 7; i++) { v += s.co[i] * mul; mul *= 3; } return v; }
/** Slice coordinate: which 4 of the 12 positions hold the UD-slice edges
 *  (FR FL BL BR, pieces 8..11). 0 = solved (positions 8,9,10,11). */
function sliceOfEp(ep) {
  const pos = [];
  for (let p = 0; p < 12; p++) if (ep[p] >= 8) pos.push(p);
  const r0 = 11 - pos[3], r1 = 11 - pos[2], r2 = 11 - pos[1], r3 = 11 - pos[0];
  return C[r0][1] + C[r1][2] + C[r2][3] + C[r3][4];
}
function sliceOf(s) { return sliceOfEp(s.ep); }
function cornerPermOf(s) { return permToIndex(s.cp); }
function edgePermOf(s) { return permToIndex(s.ep.slice(0, 8)); } // U/D edges at positions 0..7
function slicePermOf(s) { return permToIndex([s.ep[8] - 8, s.ep[9] - 8, s.ep[10] - 8, s.ep[11] - 8]); }

// Decode a slice index into the sorted positions of the slice edges.
function sliceDecode(idx) {
  let r3 = 3; for (let r = 4; r <= 11; r++) if (C[r][4] <= idx) r3 = r;
  let rem = idx - C[r3][4];
  let r2 = 2; for (let r = 3; r < r3; r++) if (C[r][3] <= rem) r2 = r;
  rem -= C[r2][3];
  let r1 = 1; for (let r = 2; r < r2; r++) if (C[r][2] <= rem) r1 = r;
  rem -= C[r1][2];
  const r0 = rem;
  return [11 - r3, 11 - r2, 11 - r1, 11 - r0];
}

// One quarter turn of face fi applied to a single coordinate array.
function faceOnCP(cp, fi) { const m = BASIC[fi].cp; const o = cp.slice(); for (let to = 0; to < 8; to++) cp[to] = o[m[to]]; }
function faceOnCO(co, fi) { const m = BASIC[fi]; const o = co.slice(); for (let to = 0; to < 8; to++) co[to] = (o[m.cp[to]] + m.co[to]) % 3; }
function faceOnEP(ep, fi) { const m = BASIC[fi].ep; const o = ep.slice(); for (let to = 0; to < 12; to++) ep[to] = o[m[to]]; }
function faceOnEO(eo, fi) { const m = BASIC[fi]; const o = eo.slice(); for (let to = 0; to < 12; to++) eo[to] = (o[m.ep[to]] + m.eo[to]) % 2; }
function applyMoveToArr(arr, kind, m) {
  const fi = (m / 3) | 0, pw = m % 3;
  for (let k = 0; k <= pw; k++) {
    if (kind === 0) faceOnCP(arr, fi);
    else if (kind === 1) faceOnCO(arr, fi);
    else if (kind === 2) faceOnEP(arr, fi);
    else faceOnEO(arr, fi);
  }
}

// ---------------------------------------------------------------- move tables
// FM[f*18+m]: edge orientation after move m. TM: corner orientation. SM: slice.
let FM, TM, SM;
// Phase-2 move tables (10 moves): CPM[c*10+pm], EPM[e*10+pm], SPM[s*10+pm].
let CPM, EPM, SPM;
const P2 = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16]; // U U2 U' D D2 D' R2 L2 F2 B2

function buildMoveTables() {
  FM = new Uint16Array(2048 * 18);
  for (let f = 0; f < 2048; f++) {
    const eo = new Array(12);
    let sum = 0;
    for (let i = 0; i < 11; i++) { eo[i] = (f >> i) & 1; sum += eo[i]; }
    eo[11] = sum % 2;
    for (let m = 0; m < 18; m++) {
      const e2 = eo.slice();
      applyMoveToArr(e2, 3, m);
      let v = 0; for (let i = 0; i < 11; i++) v |= e2[i] << i;
      FM[f * 18 + m] = v;
    }
  }
  TM = new Uint16Array(2187 * 18);
  for (let t = 0; t < 2187; t++) {
    const co = new Array(8);
    let x = t, sum = 0;
    for (let i = 0; i < 7; i++) { co[i] = x % 3; x = (x / 3) | 0; sum += co[i]; }
    co[7] = (3 - (sum % 3)) % 3;
    for (let m = 0; m < 18; m++) {
      const c2 = co.slice();
      applyMoveToArr(c2, 1, m);
      let v = 0, mul = 1;
      for (let i = 0; i < 7; i++) { v += c2[i] * mul; mul *= 3; }
      TM[t * 18 + m] = v;
    }
  }
  SM = new Uint16Array(495 * 18);
  for (let s = 0; s < 495; s++) {
    const pos = sliceDecode(s);
    const ep = new Array(12);
    let u = 0;
    for (let p = 0; p < 12; p++) ep[p] = -1;
    for (let j = 0; j < 4; j++) ep[pos[j]] = 8 + j;
    for (let p = 0; p < 12; p++) if (ep[p] < 0) ep[p] = u++;
    for (let m = 0; m < 18; m++) {
      const e2 = ep.slice();
      applyMoveToArr(e2, 2, m);
      SM[s * 18 + m] = sliceOfEp(e2);
    }
  }
  CPM = new Uint16Array(40320 * 10);
  for (let c = 0; c < 40320; c++) {
    const cp = indexToPerm(c, 8);
    for (let pm = 0; pm < 10; pm++) {
      const c2 = cp.slice();
      applyMoveToArr(c2, 0, P2[pm]);
      CPM[c * 10 + pm] = permToIndex(c2);
    }
  }
  EPM = new Uint16Array(40320 * 10);
  for (let e = 0; e < 40320; e++) {
    const order = indexToPerm(e, 8);
    const ep = new Array(12);
    for (let p = 0; p < 8; p++) ep[p] = order[p];
    for (let p = 8; p < 12; p++) ep[p] = p;
    for (let pm = 0; pm < 10; pm++) {
      const e2 = ep.slice();
      applyMoveToArr(e2, 2, P2[pm]);
      EPM[e * 10 + pm] = permToIndex(e2.slice(0, 8));
    }
  }
  SPM = new Uint16Array(24 * 10);
  for (let s = 0; s < 24; s++) {
    const order = indexToPerm(s, 4);
    const ep = new Array(12);
    for (let p = 0; p < 8; p++) ep[p] = p;
    for (let p = 8; p < 12; p++) ep[p] = 8 + order[p - 8];
    for (let pm = 0; pm < 10; pm++) {
      const e2 = ep.slice();
      applyMoveToArr(e2, 2, P2[pm]);
      SPM[s * 10 + pm] = permToIndex([e2[8] - 8, e2[9] - 8, e2[10] - 8, e2[11] - 8]);
    }
  }
}

// ---------------------------------------------------------------- pruning tables
// FT[flip*2187+twist]: min moves to orient all edges and corners.
// SP[slice]: min moves to bring the slice edges home. ST: (slice,twist),
// SF: (slice,flip) — optional extra phase-1 pruning.
// CSP[cp*24+sp], ESP[ep*24+sp]: phase-2 pruning.
let FT, SP, ST, SF, CSP, ESP;

function bfsPrun(size, nMoves, next) {
  const depth = new Uint8Array(size).fill(255);
  const q = new Int32Array(size);
  depth[0] = 0; q[0] = 0;
  let head = 0, tail = 1;
  while (head < tail) {
    const s = q[head++];
    const d = depth[s] + 1;
    for (let m = 0; m < nMoves; m++) {
      const ns = next(s, m);
      if (depth[ns] === 255) { depth[ns] = d; q[tail++] = ns; }
    }
  }
  return depth;
}

function buildPruningTables(useExtra) {
  // flip+twist combined (the main phase-1 table), BFS inlined for speed.
  {
    const N = 2048 * 2187;
    const depth = new Uint8Array(N).fill(255);
    const q = new Int32Array(N);
    depth[0] = 0; q[0] = 0;
    let head = 0, tail = 1;
    while (head < tail) {
      const s = q[head++];
      const d = depth[s] + 1;
      const flip = (s / 2187) | 0, twist = s - flip * 2187;
      const fb = flip * 18, tb = twist * 18;
      for (let m = 0; m < 18; m++) {
        const ns = FM[fb + m] * 2187 + TM[tb + m];
        if (depth[ns] === 255) { depth[ns] = d; q[tail++] = ns; }
      }
    }
    FT = depth;
  }
  SP = bfsPrun(495, 18, (s, m) => SM[s * 18 + m]);
  if (useExtra) {
    ST = bfsPrun(495 * 2187, 18, (s, m) => {
      const sl = (s / 2187) | 0, tw = s - sl * 2187;
      return SM[sl * 18 + m] * 2187 + TM[tw * 18 + m];
    });
    SF = bfsPrun(495 * 2048, 18, (s, m) => {
      const sl = (s / 2048) | 0, fl = s - sl * 2048;
      return SM[sl * 18 + m] * 2048 + FM[fl * 18 + m];
    });
  }
  CSP = bfsPrun(40320 * 24, 10, (s, m) => {
    const cp = (s / 24) | 0, sp = s - cp * 24;
    return CPM[cp * 10 + m] * 24 + SPM[sp * 10 + m];
  });
  ESP = bfsPrun(40320 * 24, 10, (s, m) => {
    const ep = (s / 24) | 0, sp = s - ep * 24;
    return EPM[ep * 10 + m] * 24 + SPM[sp * 10 + m];
  });
}

function buildTables(useExtra) {
  buildMoveTables();
  buildPruningTables(useExtra);
}

// ---------------------------------------------------------------- search
let nodes = 0;
let nodeLimit = 0;
let aborted = false;
let solutionsFound = 0;
let stopSearch = false;

function h1(flip, twist, slice) {
  let h = FT[flip * 2187 + twist];
  const s = SP[slice];
  if (s > h) h = s;
  if (ST) {
    const a = ST[slice * 2187 + twist];
    if (a > h) h = a;
    const b = SF[slice * 2048 + flip];
    if (b > h) h = b;
  }
  return h;
}
function h2(cp, ep, sp) {
  const a = CSP[cp * 24 + sp];
  const b = ESP[ep * 24 + sp];
  return a > b ? a : b;
}

// Phase-1 IDA*: enumerate solutions of exactly maxDepth moves that reach the
// subgroup H (flip=twist=slice=0), calling onSolution for each. Stops when
// onSolution returns true, the node budget is spent, or maxSolutions have
// been enumerated. Returns the number of solutions enumerated.
function dfs1(flip, twist, slice, depth, maxDepth, prevFace, seq, onSolution, maxSolutions) {
  if (aborted || solutionsFound >= maxSolutions) return;
  nodes++;
  if (nodes > nodeLimit) { aborted = true; return; }
  const rem = maxDepth - depth;
  if (h1(flip, twist, slice) > rem) return;
  if (depth === maxDepth) {
    if (flip === 0 && twist === 0 && slice === 0) {
      solutionsFound++;
      if (onSolution(seq.slice())) stopSearch = true;
    }
    return;
  }
  for (let m = 0; m < 18; m++) {
    const f = (m / 3) | 0;
    if (f === prevFace) continue;
    if (prevFace >= 0 && OPP[f] === prevFace && f < prevFace) continue;
    seq.push(m);
    dfs1(FM[flip * 18 + m], TM[twist * 18 + m], SM[slice * 18 + m], depth + 1, maxDepth, f, seq, onSolution, maxSolutions);
    seq.pop();
    if (aborted || stopSearch || solutionsFound >= maxSolutions) return;
  }
}

// Phase-2 IDA*: first solution of exactly maxDepth moves, or null. Aborts
// (returns null with callAborted set) when the per-call node cap is hit.
let callNodes = 0;
let callNodeLimit = 0;
let callAborted = false;
function dfs2(cp, ep, sp, depth, maxDepth, prevFace, seq) {
  if (aborted || callAborted) return null;
  nodes++;
  callNodes++;
  if (nodes > nodeLimit || callNodes > callNodeLimit) {
    if (callNodes > callNodeLimit) callAborted = true;
    if (nodes > nodeLimit) aborted = true;
    return null;
  }
  const rem = maxDepth - depth;
  if (h2(cp, ep, sp) > rem) return null;
  if (depth === maxDepth) {
    if (cp === 0 && ep === 0 && sp === 0) return seq.slice();
    return null;
  }
  for (let pm = 0; pm < 10; pm++) {
    const m = P2[pm];
    const f = (m / 3) | 0;
    if (f === prevFace) continue;
    if (prevFace >= 0 && OPP[f] === prevFace && f < prevFace) continue;
    seq.push(m);
    const r = dfs2(CPM[cp * 10 + pm], EPM[ep * 10 + pm], SPM[sp * 10 + pm], depth + 1, maxDepth, f, seq);
    seq.pop();
    if (r !== null) return r;
    if (aborted || callAborted) return null;
  }
  return null;
}

// Solve one cube. budget: node allowance for this cube. target: stop early
// once a solution this short (or shorter) is found.
function solveCube(facelets, budget, target, maxP1) {
  const state = fromFacelets(facelets);
  if (!state) return { moves: [], nodes: 0, ok: false };
  const flip0 = flipOf(state), twist0 = twistOf(state), slice0 = sliceOf(state);
  if (flip0 === 0 && twist0 === 0 && slice0 === 0 && cornerPermOf(state) === 0 && edgePermOf(state) === 0 && slicePermOf(state) === 0) {
    return { moves: [], nodes: 0, ok: true };
  }
  const lb1 = h1(flip0, twist0, slice0);
  nodes = 0;
  nodeLimit = budget;
  aborted = false;
  stopSearch = false;
  let best = null;
  let bestTotal = Infinity;
  let d1min = -1;
  // Phase-1 depth from the lower bound upward. The bound only measures
  // orientation (and the slice), so the true phase-1 depth is usually
  // several above it: keep going while no solution at all (up to lb1+8),
  // and once the minimal depth is found, try two more depths above it —
  // a longer phase 1 often allows a much shorter phase 2. Phase-2 runs on
  // each phase-1 solution as it is found, so a good total stops the search.
  for (let d1 = lb1; d1 <= lb1 + 8 && !aborted && !stopSearch; d1++) {
    if (bestTotal <= target) break;
    if (d1min >= 0 && d1 > d1min + 3) break;
    solutionsFound = 0;
    dfs1(flip0, twist0, slice0, 0, d1, -1, [], (p1) => {
      if (aborted) return true;
      const mid = cloneState(state);
      applyMoves(mid, p1);
      const cp = cornerPermOf(mid), ep = edgePermOf(mid), sp = slicePermOf(mid);
      const lb2 = h2(cp, ep, sp);
      const limit = bestTotal === Infinity ? 14 : Math.min(14, bestTotal - d1 - 1);
      if (lb2 > limit) return false;
      // One phase-2 call may not eat the whole budget: cap it so the search
      // keeps trying fresh phase-1 solutions instead of grinding on one.
      const cap = bestTotal === Infinity ? 2000000 : 200000;
      for (let d2 = lb2; d2 <= limit; d2++) {
        callNodes = 0;
        callNodeLimit = cap;
        callAborted = false;
        const p2 = dfs2(cp, ep, sp, 0, d2, -1, []);
        if (p2 !== null) { best = p1.concat(p2); bestTotal = d1 + d2; break; }
        if (aborted) return true;
        if (callAborted) break; // this phase-1 solution is too hard; move on
      }
      return bestTotal <= target;
    }, maxP1 === undefined ? 5000 : maxP1);
    if (solutionsFound > 0 && d1min < 0) d1min = d1;
  }
  const used = nodes;
  if (!best) return { moves: [], nodes: used, ok: false };
  // Safety: replay the solution on the cube; never emit a wrong answer.
  const check = cloneState(state);
  applyMoves(check, best);
  if (!isSolved(check)) return { moves: [], nodes: used, ok: false };
  return { moves: best, nodes: used, ok: true };
}

// Solve a whole set (map id -> facelet string) under a total node budget,
// sharing the leftover budget deterministically across cubes.
function solveSet(cubes, totalBudget, target, maxP1) {
  const ids = Object.keys(cubes).sort();
  const out = {};
  let remaining = totalBudget;
  for (let i = 0; i < ids.length; i++) {
    const left = ids.length - i;
    const budget = Math.floor(remaining / left);
    const r = solveCube(cubes[ids[i]], budget, target, maxP1);
    remaining -= r.nodes;
    out[ids[i]] = r;
  }
  return out;
}

// ---------------------------------------------------------------- entry point

function main() {
  const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  buildTables(true);
  const cubes = {};
  for (const id of readdirSync(I).sort()) {
    try { cubes[id] = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim(); } catch { /* skip */ }
  }
  const results = solveSet(cubes, TOTAL_NODES, TARGET_LEN, MAX_P1);
  for (const id of Object.keys(results).sort()) {
    mkdirSync(join(O, id), { recursive: true });
    writeFileSync(join(O, id, 'solution.txt'), movesToString(results[id].moves) + '\n');
  }
}

// Calibrated constants (measured on the practice set: score 661694, ~9 s
// locally; the 60 s wall leaves room for a harder set and a slower machine).
// The search is bounded by node counts, never by the clock, so two runs
// produce byte-identical outputs.
const TOTAL_NODES = 100000000;
const TARGET_LEN = 19;
const MAX_P1 = 50000;

main();
