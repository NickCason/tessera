// Draws a picture into a QR code (Russ Cox's QArt method), deterministically.
//
// A QR code's error-correction bytes are a linear function (over GF(2)) of its data bits. The link
// fixes some data bits; the rest are free. Solving that linear system, most important module first,
// picks the free bits so that as many modules as possible land dark where the picture is dark.
//
// The QR code itself is always made by Nayuki's library (vendor/, MIT) from the data bytes chosen
// here: this file only decides those bytes. Every step is integer or plain floating-point arithmetic
// with fixed tie-breaks, so the same input gives the same code in every browser and in Node.

import { qrcodegen } from '../../vendor/qrcodegen.mjs';

const { QrCode, QrSegment } = qrcodegen;
export const Ecc = QrCode.Ecc;
export const ECL = { L: Ecc.LOW, M: Ecc.MEDIUM, Q: Ecc.QUARTILE, H: Ecc.HIGH };

// ---------------------------------------------------------------------------------------------
// Layout of one version and error-correction level, taken from the library's own routines and tables.

const layouts = new Map();

export function layout(ver, ecl) {
  const key = ver * 4 + ecl.ordinal;
  if (layouts.has(key)) return layouts.get(key);
  const size = ver * 4 + 17;
  const blank = () => Array.from({ length: size }, () => new Array(size).fill(false));

  // Function modules (finders, timing, alignment, format and version areas), drawn by the
  // library's own drawFunctionPatterns() on a bare instance.
  const bare = Object.create(QrCode.prototype);
  Object.assign(bare, { version: ver, size, errorCorrectionLevel: ecl, mask: 0, modules: blank(), isFunction: blank() });
  bare.drawFunctionPatterns();
  const isFn = new Uint8Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) isFn[y * size + x] = bare.isFunction[y][x] ? 1 : 0;

  // The module of every codeword bit: the library's zigzag walk (drawCodewords).
  const rawCw = Math.floor(QrCode.getNumRawDataModules(ver) / 8);
  const bitPos = new Int32Array(rawCw * 8);
  let i = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? size - 1 - vert : vert;
        if (!isFn[y * size + x] && i < rawCw * 8) bitPos[i++] = y * size + x;
      }
    }
  }
  if (i !== rawCw * 8) throw new Error('layout: zigzag count');

  // Blocks and their interleaving (addEccAndInterleave's arithmetic).
  const numBlocks = QrCode.NUM_ERROR_CORRECTION_BLOCKS[ecl.ordinal][ver];
  const eccLen = QrCode.ECC_CODEWORDS_PER_BLOCK[ecl.ordinal][ver];
  const numShort = numBlocks - rawCw % numBlocks;
  const shortLen = Math.floor(rawCw / numBlocks);
  const blocks = [];
  let k = 0;
  for (let j = 0; j < numBlocks; j++) {
    const dLen = shortLen - eccLen + (j < numShort ? 0 : 1);
    blocks.push({ dStart: k, dLen, cw: new Int32Array(dLen + eccLen) });
    k += dLen;
  }
  const dataCw = k;
  if (dataCw !== QrCode.getNumDataCodewords(ver, ecl)) throw new Error('layout: data codeword count');
  let out = 0;
  for (let t = 0; t <= shortLen; t++) {
    for (let j = 0; j < numBlocks; j++) {
      const isShort = j < numShort;
      if (isShort && t === shortLen - eccLen) continue;            // a short block's padding slot
      blocks[j].cw[isShort && t > shortLen - eccLen ? t - 1 : t] = out++;
    }
  }
  if (out !== rawCw) throw new Error('layout: interleave count');

  // The mask bit of every module under each of the 8 masks, read off the library's own output for
  // all-zero data (whose error-correction bytes are zero too): bit m of maskBits[p] = mask m at p.
  const zeros = new Array(dataCw).fill(0);
  const maskBits = new Uint8Array(size * size);
  for (let m = 0; m < 8; m++) {
    const q = new QrCode(ver, ecl, zeros, m);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++)
      if (!isFn[y * size + x] && q.getModule(x, y)) maskBits[y * size + x] |= 1 << m;
  }

  const L = { ver, ecl, size, isFn, rawCw, bitPos, blocks, eccLen, dataCw, maskBits };
  layouts.set(key, L);
  return L;
}

// ---------------------------------------------------------------------------------------------
// The data bit stream: fixed bits (the link) and the free bits the picture may use.

const utf8 = (s) => Array.from(new TextEncoder().encode(s));

// "exact": the link in byte mode, the terminator, zero bits to the byte boundary; everything after
// that is free. Readers stop at the terminator, so the code reads as exactly the link. (The standard
// asks for the filler bytes 0xEC 0x11 there; this puts the picture there instead.)
export function streamExact(text, ver, dataCw) {
  const bytes = utf8(text);
  const total = dataCw * 8;
  const cc = QrSegment.Mode.BYTE.numCharCountBits(ver);
  if (bytes.length >= (1 << cc)) return null;
  const used = Math.ceil((4 + cc + 8 * bytes.length + 4) / 8) * 8;
  if (used > total) return null;
  const val = new Uint8Array(total), free = new Uint8Array(total);
  let p = 0;
  const put = (v, n) => { for (let b = n - 1; b >= 0; b--) val[p++] = (v >>> b) & 1; };
  put(0b0100, 4); put(bytes.length, cc);
  for (const b of bytes) put(b, 8);
  for (let s = used; s < total; s++) free[s] = 1;
  return { mode: 'exact', text, val, free, nFree: total - used, digits: null };
}

// "strict": by the letter of the standard. The link plus "#" in byte mode, then a run of digits in
// numeric mode whose bits carry the picture; the top bit of each digit group is held at 0, so every
// group is a valid number (000-511). Then terminator and standard filler bytes. The code reads as
// the link, "#", and the digits.
export function streamStrict(text, ver, dataCw) {
  if (text.includes('#')) return null;                              // a second "#" would change the link
  const bytes = utf8(text + '#');
  const total = dataCw * 8;
  const ccB = QrSegment.Mode.BYTE.numCharCountBits(ver);
  const ccN = QrSegment.Mode.NUMERIC.numCharCountBits(ver);
  if (bytes.length >= (1 << ccB)) return null;
  const room = total - (4 + ccB + 8 * bytes.length) - (4 + ccN);
  if (room < 4) return null;
  let digits = Math.floor(room / 10) * 3;
  const rem = room % 10;
  if (rem >= 7) digits += 2; else if (rem >= 4) digits += 1;
  digits = Math.min(digits, (1 << ccN) - 1);
  const val = new Uint8Array(total), free = new Uint8Array(total);
  const groups = [];                                                // [start bit, width] of each digit group
  let p = 0;
  const put = (v, n) => { for (let b = n - 1; b >= 0; b--) val[p++] = (v >>> b) & 1; };
  put(0b0100, 4); put(bytes.length, ccB);
  for (const b of bytes) put(b, 8);
  put(0b0001, 4); put(digits, ccN);
  for (let d = 0; d < digits; d += 3) {
    const width = digits - d >= 3 ? 10 : digits - d === 2 ? 7 : 4;
    groups.push([p, width]);
    for (let b = 1; b < width; b++) free[p + b] = 1;                // the top bit stays 0
    p += width;
  }
  p += Math.min(4, total - p);                                      // terminator
  p = Math.ceil(p / 8) * 8;                                         // zero bits to the byte boundary
  for (let pad = 0xEC; p < total; pad ^= 0xEC ^ 0x11) put(pad, 8);  // filler bytes, as the standard asks
  let nFree = 0;
  for (let s = 0; s < total; s++) nFree += free[s];
  return { mode: 'strict', text, val, free, nFree, digits, groups };
}

// ---------------------------------------------------------------------------------------------
// Reed-Solomon, linearised: the error-correction bytes of a block whose data has a single bit set.

const unitCache = new Map();

function eccUnits(dLen, eccLen) {
  const key = dLen * 1000 + eccLen;
  if (unitCache.has(key)) return unitCache.get(key);
  const div = QrCode.reedSolomonComputeDivisor(eccLen);
  const units = new Array(dLen * 8);
  const data = new Array(dLen).fill(0);
  for (let kk = 0; kk < dLen; kk++) {
    data[kk] = 1;
    const one = QrCode.reedSolomonComputeRemainder(data, div);      // the ECC of byte kk = 1
    data[kk] = 0;
    for (let i = 0; i < 8; i++) {                                   // bit i of byte kk, most significant first
      const f = 0x80 >>> i;
      units[kk * 8 + i] = Uint8Array.from(one, (e) => QrCode.reedSolomonMultiply(e, f));
    }
  }
  const res = { div, units };
  unitCache.set(key, res);
  return res;
}

// ---------------------------------------------------------------------------------------------
// The solver.

// A fixed scatter of module positions (an integer hash): spreads ties evenly over the code.
export const scatter = (p) => {
  let h = Math.imul(p + 0x9E3779B9, 0x85EBCA6B);
  h ^= h >>> 13; h = Math.imul(h, 0xC2B2AE35); h ^= h >>> 16;
  return h >>> 0;
};
const TIES = {
  'codeword': () => 0,
  'scatter': (t, pa, pb) => scatter(pa) - scatter(pb),
  'light': (t, pa, pb) => t.dark[pa] - t.dark[pb],
  'light-scatter': (t, pa, pb) => (t.dark[pa] - t.dark[pb]) || (scatter(pa + (t.seed | 0) * 7919) - scatter(pb + (t.seed | 0) * 7919)),
};

// target: { dark: Uint8Array(size*size), prio: Float64Array(size*size) } at this version's size.
// Returns xbits: Uint8Array(dataCw*8), where bit m of xbits[s] is free stream bit s's value when the
// code uses mask m (all 8 masks are solved at once: they differ only in the right-hand sides).
export function solveFreeBits(L, stream, target, promised = null) {
  const xbits = new Uint8Array(L.dataCw * 8);
  for (const blk of L.blocks) solveBlock(L, blk, stream, target, xbits, promised);
  return xbits;
}

// Bit rows are Int32Array, not Uint32Array: the same bits through every bitwise operation, but a word with its
// top bit set stays a small integer to the JIT (as a Uint32 it is a double to Safari's JavaScriptCore, which
// ran this solve six times slower for it).
// promised (tests only): an array that receives the module of every bit the solver set to match
// the target; whatever the mask, each of those modules must come out as the target asks.
function solveBlock(L, blk, stream, target, xbits, promised) {
  const { dStart, dLen, cw } = blk;
  const eccLen = L.eccLen;
  const s0 = dStart * 8;
  const vars = [];
  for (let t = 0; t < dLen * 8; t++) if (stream.free[s0 + t]) vars.push(t);
  const nv = vars.length;
  if (nv === 0) return;
  const W = (nv + 31) >>> 5;
  const nRows = (dLen + eccLen) * 8;                                // block codeword bits: data, then ECC
  const rows = new Int32Array(nRows * W);            // bit rows as signed words: the same bits, kept in fast integers
  const base = new Uint8Array(nRows);                               // each bit's value with every free bit 0

  // Data bits: a free bit is its own variable; a fixed bit is a constant.
  vars.forEach((t, v) => { rows[t * W + (v >>> 5)] |= 1 << (v & 31); });
  const baseBytes = new Array(dLen).fill(0);
  for (let t = 0; t < dLen * 8; t++) {
    base[t] = stream.val[s0 + t];
    if (base[t]) baseBytes[t >>> 3] |= 0x80 >>> (t & 7);
  }

  // ECC bits: the ECC of the fixed part, plus the ECC of each free bit that is set.
  const { div, units } = eccUnits(dLen, eccLen);
  const baseEcc = QrCode.reedSolomonComputeRemainder(baseBytes, div);
  for (let m = 0; m < eccLen; m++) for (let i = 0; i < 8; i++) base[(dLen + m) * 8 + i] = (baseEcc[m] >>> (7 - i)) & 1;
  for (let v = 0; v < nv; v++) {
    const e = units[vars[v]], word = v >>> 5, bit = 1 << (v & 31);
    for (let m = 0; m < eccLen; m++) {
      const byte = e[m];
      if (!byte) continue;
      for (let i = 0; i < 8; i++) if (byte & (0x80 >>> i)) rows[((dLen + m) * 8 + i) * W + word] |= bit;
    }
  }

  // Where each bit lands, and the value it needs there under each mask (bit m of rhs).
  const pos = new Int32Array(nRows), rhs = new Uint8Array(nRows);
  for (let t = 0; t < dLen + eccLen; t++) {
    for (let i = 0; i < 8; i++) {
      const r = t * 8 + i, p = L.bitPos[cw[t] * 8 + i];
      pos[r] = p;
      rhs[r] = (target.dark[p] ? 0xFF : 0) ^ L.maskBits[p] ^ (base[r] ? 0xFF : 0);
    }
  }

  // Most important module first. Among equals: modules the picture wants light before those it
  // wants dark (a stray dark dot in a white area shows more than a hole in a solid one), then a fixed
  // scatter of positions, so whatever is left to chance spreads evenly instead of in one corner.
  const order = Array.from({ length: nRows }, (_, r) => r);
  const tie = TIES[target.ties || 'light-scatter'];
  order.sort((a, b) => (target.prio[pos[b]] - target.prio[pos[a]]) || tie(target, pos[a], pos[b]) || (a - b));

  // Gaussian elimination over GF(2), one row at a time. A row that is independent of those taken
  // so far can be met; one that is dependent is already decided by them.
  const basis = new Int32Array(nv * W), pivWord = new Int32Array(nv), pivBit = new Int32Array(nv);
  const pivCol = new Int32Array(nv), bRhs = new Uint8Array(nv);
  const nb = eliminate(Int32Array.from(order), rows, rhs, W, nv, basis, pivWord, pivBit, pivCol, bRhs, promised, pos);
  const x = backSubstitute(nb, nv, W, basis, pivWord, pivBit, pivCol, bRhs);
  for (let v = 0; v < nv; v++) xbits[s0 + vars[v]] = x[v];
}

// The two hot loops of the solve, each a small function of typed arrays only: an engine's top compiler
// takes them whole (inside the long solveBlock, Safari's ran them five times slower).
// Gaussian elimination: rows taken in order; returns how many became pivots.
function eliminate(order, rows, rhs, W, nv, basis, pivWord, pivBit, pivCol, bRhs, promised, pos) {
  const r = new Int32Array(W);
  let nb = 0;
  for (let i = 0; i < order.length; i++) {
    if (nb === nv) break;                                           // every free bit is decided
    const row = order[i];
    let any = 0;
    for (let w = 0; w < W; w++) { r[w] = rows[row * W + w]; any |= r[w]; }
    if (!any) continue;                                             // a fixed bit: nothing to choose
    let val = rhs[row];
    for (let kk = 0; kk < nb; kk++) {
      if (r[pivWord[kk]] & pivBit[kk]) {
        const o = kk * W;
        for (let w = 0; w < W; w++) r[w] ^= basis[o + w];
        val ^= bRhs[kk];
      }
    }
    let pw = -1;
    for (let w = 0; w < W; w++) if (r[w]) { pw = w; break; }
    if (pw < 0) continue;
    const pb = r[pw] & -r[pw];                                      // lowest set bit: the new pivot
    basis.set(r, nb * W);
    pivWord[nb] = pw; pivBit[nb] = pb; pivCol[nb] = pw * 32 + (31 - Math.clz32(pb)); bRhs[nb] = val;
    nb++;
    if (promised) promised.push(pos[row]);
  }
  return nb;
}
// Back-substitution, last pivot first; variables that are no row's pivot are 0.
function backSubstitute(nb, nv, W, basis, pivWord, pivBit, pivCol, bRhs) {
  const x = new Uint8Array(nv);
  for (let kk = nb - 1; kk >= 0; kk--) {
    let acc = bRhs[kk];
    const o = kk * W;
    for (let w = 0; w < W; w++) {
      let bits = basis[o + w];
      if (w === pivWord[kk]) bits &= ~pivBit[kk];
      while (bits) {
        const b = bits & -bits;
        acc ^= x[w * 32 + (31 - Math.clz32(b))];
        bits ^= b;
      }
    }
    x[pivCol[kk]] = acc;
  }
  return x;
}

// The shaded solve: dot diffusion through the code's own constraints. A target with a tone (each module's
// lightness, 0 to 1) is solved row by row in one order across all blocks (most important first, as the
// plain solve). Taking a row decides its module: a free row is set to what the module's remaining tone
// asks (dark at half or more, by a threshold that variants nudge); a row that depends on rows already
// taken is decided by them (error correction forces it). Either way the difference between the tone
// asked and the module given passes to the neighbours not yet taken, orthogonal ones twice as much as
// diagonal ones (Knuth's dot diffusion). So what the forced modules get wrong is made up around them,
// and the light and shade come out as the photo has them. All 8 masks at once, as in the plain solve.
// Plain arithmetic in a fixed order: the same input gives the same code in every engine.
const DOT = [[-1, 0, 2], [1, 0, 2], [0, -1, 2], [0, 1, 2], [-1, -1, 1], [-1, 1, 1], [1, -1, 1], [1, 1, 1]];
export function solveShaded(L, stream, target, promised = null) {
  const n = L.size, N = n * n;
  // each block's system, as solveBlock builds it, kept for one pass over all of them
  const sys = L.blocks.map((blk) => {
    const { dStart, dLen, cw } = blk, eccLen = L.eccLen, s0 = dStart * 8;
    const vars = [];
    for (let t = 0; t < dLen * 8; t++) if (stream.free[s0 + t]) vars.push(t);
    const nv = vars.length, W = Math.max(1, (nv + 31) >>> 5), nRows = (dLen + eccLen) * 8;
    const rows = new Int32Array(nRows * W), base = new Uint8Array(nRows);
    vars.forEach((t, v) => { rows[t * W + (v >>> 5)] |= 1 << (v & 31); });
    const baseBytes = new Array(dLen).fill(0);
    for (let t = 0; t < dLen * 8; t++) { base[t] = stream.val[s0 + t]; if (base[t]) baseBytes[t >>> 3] |= 0x80 >>> (t & 7); }
    const { div, units } = eccUnits(dLen, eccLen);
    const baseEcc = QrCode.reedSolomonComputeRemainder(baseBytes, div);
    for (let m = 0; m < eccLen; m++) for (let i = 0; i < 8; i++) base[(dLen + m) * 8 + i] = (baseEcc[m] >>> (7 - i)) & 1;
    for (let v = 0; v < nv; v++) {
      const e = units[vars[v]], word = v >>> 5, bit = 1 << (v & 31);
      for (let m = 0; m < eccLen; m++) {
        const byte = e[m];
        if (!byte) continue;
        for (let i = 0; i < 8; i++) if (byte & (0x80 >>> i)) rows[((dLen + m) * 8 + i) * W + word] |= bit;
      }
    }
    const pos = new Int32Array(nRows);
    for (let t = 0; t < dLen + eccLen; t++) for (let i = 0; i < 8; i++) pos[t * 8 + i] = L.bitPos[cw[t] * 8 + i];
    return { s0, vars, nv, W, nRows, rows, base, pos, nb: 0,
      basis: new Int32Array(nv * W), pivWord: new Int32Array(nv), pivBit: new Int32Array(nv), pivCol: new Int32Array(nv), bRhs: new Uint8Array(nv) };
  });
  // one order for every row of every block: most important first, then the plain solve's tie-breaks
  const order = [];
  sys.forEach((sy, b) => { for (let r = 0; r < sy.nRows; r++) order.push([b, r]); });
  const tie = TIES[target.ties || 'light-scatter'], pr = target.prio;
  order.sort((a, c) => {
    const pa = sys[a[0]].pos[a[1]], pc = sys[c[0]].pos[c[1]];
    return (pr[pc] - pr[pa]) || tie(target, pa, pc) || (a[0] - c[0]) || (a[1] - c[1]);
  });
  // the darkness each module still asks for, under each mask; the threshold each module is set by
  const want = Array.from({ length: 8 }, () => Float64Array.from(target.tone, (t) => 1 - t));
  const amp = target.nudge || 0, seed = target.seed | 0;
  const thr = Float64Array.from({ length: N }, (_, p) => 0.5 + (amp ? amp * (scatter(p * 31 + seed * 104729) / 4294967296 - 0.5) : 0));
  // frames of a moving picture (target.prev: the frame before's modules): a module leans towards staying as
  // it was by target.hold, so only what the picture really moved changes, and the frames flow
  if (target.prev && target.hold) for (let p = 0; p < N; p++) thr[p] += target.prev[p] ? -target.hold : target.hold;
  const taken = new Uint8Array(N);
  for (let p = 0; p < N; p++) if (L.isFn[p]) taken[p] = 1;          // the fixed patterns take no tone
  const r = new Int32Array(Math.max(...sys.map((sy) => sy.W)));
  for (const [b, row] of order) {
    const sy = sys[b], W = sy.W, p = sy.pos[row];
    const red = reduce(r, sy.rows, row, W, sy.basis, sy.pivWord, sy.pivBit, sy.bRhs, sy.nb);
    const S = red & 0xFF, pw = (red >> 8) - 1;                       // the rows it depends on, per mask; its first word
    const mask = L.maskBits[p];
    let dark;
    if (pw >= 0) {
      dark = 0;
      for (let m = 0; m < 8; m++) if (want[m][p] >= thr[p]) dark |= 1 << m;
      const pb = r[pw] & -r[pw];
      sy.basis.set(r.subarray(0, W), sy.nb * W);
      sy.pivWord[sy.nb] = pw; sy.pivBit[sy.nb] = pb; sy.pivCol[sy.nb] = pw * 32 + (31 - Math.clz32(pb));
      sy.bRhs[sy.nb] = (dark ^ mask ^ (sy.base[row] ? 0xFF : 0) ^ S) & 0xFF;
      sy.nb++;
      if (promised) promised.push(p);
    } else dark = ((sy.base[row] ? 0xFF : 0) ^ S ^ mask) & 0xFF;      // forced: what the rows taken make it
    taken[p] = 1;
    const y = (p / n) | 0, x = p - y * n;
    let ws = 0;
    for (const [dy, dx, w] of DOT) { const yy = y + dy, xx = x + dx; if (yy >= 0 && yy < n && xx >= 0 && xx < n && !taken[yy * n + xx]) ws += w; }
    if (!ws) continue;
    for (let m = 0; m < 8; m++) {
      const e = want[m][p] - ((dark >>> m) & 1);
      if (!e) continue;
      for (const [dy, dx, w] of DOT) {
        const yy = y + dy, xx = x + dx;
        if (yy >= 0 && yy < n && xx >= 0 && xx < n && !taken[yy * n + xx]) want[m][yy * n + xx] += (e * w) / ws;
      }
    }
  }
  // back-substitution, as in the plain solve
  const xbits = new Uint8Array(L.dataCw * 8);
  for (const sy of sys) {
    const xv = backSubstitute(sy.nb, sy.nv, sy.W, sy.basis, sy.pivWord, sy.pivBit, sy.pivCol, sy.bRhs);
    for (let v = 0; v < sy.nv; v++) xbits[sy.s0 + sy.vars[v]] = xv[v];
  }
  return xbits;
}
// One row reduced against its block's pivots so far, as eliminate() does (r holds it after): the rows it
// depends on, per mask, in the low eight bits; its first set word, plus one, above them (0: it depends).
function reduce(r, rows, row, W, basis, pivWord, pivBit, bRhs, nb) {
  let any = 0;
  for (let w = 0; w < W; w++) { r[w] = rows[row * W + w]; any |= r[w]; }
  let S = 0;
  if (any) for (let kk = 0; kk < nb; kk++) {
    if (r[pivWord[kk]] & pivBit[kk]) { const o = kk * W; for (let w = 0; w < W; w++) r[w] ^= basis[o + w]; S ^= bRhs[kk]; }
  }
  let pw = -1;
  if (any) for (let w = 0; w < W; w++) if (r[w]) { pw = w; break; }
  return ((pw + 1) << 8) | S;
}

// The solve, step by step, for "Watch it solve": the modules the link fixes (its own data bits), then
// the modules the solver chose for the picture, most important first across all blocks (each block is
// solved on its own; merged by the same priority each used). Everything else follows from those.
export function traceSolve(text, ver, targetFor, { ecl = Ecc.LOW, mode = 'exact' } = {}) {
  const L = layout(ver, ecl);
  const stream = (mode === 'strict' ? streamStrict : streamExact)(text, ver, L.dataCw);
  if (!stream) return null;
  const target = targetFor(L.size);
  const promised = [];
  if (target.tone) solveShaded(L, stream, target, promised); else solveFreeBits(L, stream, target, promised);
  const fixed = [];
  for (const blk of L.blocks) for (let t = 0; t < blk.dLen * 8; t++) {
    if (!stream.free[blk.dStart * 8 + t]) fixed.push(L.bitPos[blk.cw[t >>> 3] * 8 + (t & 7)]);
  }
  const rank = new Map(promised.map((p, i) => [p, i]));
  promised.sort((a, b) => (target.prio[b] - target.prio[a]) || (rank.get(a) - rank.get(b)));
  return { size: L.size, fixed: Int32Array.from(fixed), promised: Int32Array.from(promised), free: stream.nFree };
}

// The solver's own model of the library (tests only): the modules for these data codewords under
// mask m, from the layout, the linearised Reed-Solomon and the mask bits. Function modules are 0.
export function modelModules(L, data, m) {
  const out = new Uint8Array(L.size * L.size);
  const cwAll = new Array(L.rawCw).fill(0);
  for (const blk of L.blocks) {
    const { units } = eccUnits(blk.dLen, L.eccLen);
    const ecc = new Uint8Array(L.eccLen);
    for (let t = 0; t < blk.dLen * 8; t++) {
      if ((data[blk.dStart + (t >>> 3)] >>> (7 - (t & 7))) & 1) {
        const e = units[t];
        for (let k = 0; k < L.eccLen; k++) ecc[k] ^= e[k];
      }
    }
    for (let t = 0; t < blk.dLen; t++) cwAll[blk.cw[t]] = data[blk.dStart + t];
    for (let k = 0; k < L.eccLen; k++) cwAll[blk.cw[blk.dLen + k]] = ecc[k];
  }
  for (let s = 0; s < L.rawCw * 8; s++) out[L.bitPos[s]] = (cwAll[s >>> 3] >>> (7 - (s & 7))) & 1;
  for (let p = 0; p < out.length; p++) if (!L.isFn[p]) out[p] ^= (L.maskBits[p] >>> m) & 1;
  return out;
}

// The data codewords for mask m: fixed bits as they are, free bits as solved.
export function dataCodewords(L, stream, xbits, m) {
  const data = new Array(L.dataCw).fill(0);
  for (let s = 0; s < L.dataCw * 8; s++) {
    const bit = stream.free[s] ? (xbits[s] >>> m) & 1 : stream.val[s];
    if (bit) data[s >>> 3] |= 0x80 >>> (s & 7);
  }
  return data;
}

// What a reader returns for this code: the link, or (strict) the link, "#" and the digits.
export function payloadText(stream, data) {
  if (stream.mode === 'exact') return stream.text;
  const bit = (s) => (data[s >>> 3] >>> (7 - (s & 7))) & 1;
  let digits = '';
  for (const [start, width] of stream.groups) {
    let v = 0;
    for (let b = 0; b < width; b++) v = (v << 1) | bit(start + b);
    digits += String(v).padStart(width === 10 ? 3 : width === 7 ? 2 : 1, '0');
  }
  return stream.text + '#' + digits;
}

// ---------------------------------------------------------------------------------------------
// Likeness: how much the code looks like the picture, as SSIM (structural similarity, the standard
// measure of how alike two images look) between the picture's dark/light map and the code's modules,
// over 5 x 5 windows weighted 1 4 6 4 1 each way. It rewards solid shapes and crisp edges, which is
// what makes the mark recognisable; an error count alone does not. Plain arithmetic, so every engine
// ranks candidates the same way. The finder corners (8 x 8) are drawn as finders, so they are left out.
const K5 = [1, 4, 6, 4, 1];
export function likeness(n, modules, dark) {
  const C1 = 0.0001, C2 = 0.0009;
  let sum = 0, cnt = 0;
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    if ((r < 8 && c < 8) || (r < 8 && c >= n - 8) || (r >= n - 8 && c < 8)) continue;
    let w = 0, ma = 0, mb = 0, aa = 0, bb = 0, ab = 0;
    for (let i = -2; i <= 2; i++) {
      const rr = r + i;
      if (rr < 0 || rr >= n) continue;
      for (let j = -2; j <= 2; j++) {
        const cc = c + j;
        if (cc < 0 || cc >= n) continue;
        const k = K5[i + 2] * K5[j + 2], x = dark[rr * n + cc], y = modules[rr * n + cc];
        w += k; ma += k * x; mb += k * y; aa += k * x; bb += k * y; ab += k * x * y;   // x*x = x for 0/1
      }
    }
    ma /= w; mb /= w;
    const va = aa / w - ma * ma, vb = bb / w - mb * mb, cov = ab / w - ma * mb;
    sum += ((2 * ma * mb + C1) * (2 * cov + C2)) / ((ma * ma + mb * mb + C1) * (va + vb + C2));
    cnt++;
  }
  return sum / cnt;
}

// Likeness for a shaded target: how much the code looks like the photo from a little way off. The modules
// and the photo's darkness are both blurred (1 4 6 4 1, twice over: about 1.4 modules), then compared by
// SSIM over 7 x 7 windows, every other module. The finder corners are left out.
function blurTwice(n, a) {
  let cur = a;
  for (let pass = 0; pass < 2; pass++) {
    const t = new Float64Array(n * n), o = new Float64Array(n * n);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      let s = 0, w = 0;
      for (let i = -2; i <= 2; i++) { const xx = x + i; if (xx >= 0 && xx < n) { s += K5[i + 2] * cur[y * n + xx]; w += K5[i + 2]; } }
      t[y * n + x] = s / w;
    }
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      let s = 0, w = 0;
      for (let i = -2; i <= 2; i++) { const yy = y + i; if (yy >= 0 && yy < n) { s += K5[i + 2] * t[yy * n + x]; w += K5[i + 2]; } }
      o[y * n + x] = s / w;
    }
    cur = o;
  }
  return cur;
}
export function photoLikeness(n, modules, photoBlurred) {
  const a = blurTwice(n, modules), b = photoBlurred, C1 = 0.0001, C2 = 0.0009;
  let sum = 0, cnt = 0;
  for (let y = 3; y < n - 3; y += 2) for (let x = 3; x < n - 3; x += 2) {
    if ((y < 11 && x < 11) || (y < 11 && x >= n - 11) || (y >= n - 11 && x < 11)) continue;
    let ma = 0, mb = 0, aa = 0, bb = 0, ab = 0;
    for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) {
      const q = (y + i) * n + x + j, u = a[q], v = b[q];
      ma += u; mb += v; aa += u * u; bb += v * v; ab += u * v;
    }
    ma /= 49; mb /= 49;
    const va = aa / 49 - ma * ma, vb = bb / 49 - mb * mb, cv = ab / 49 - ma * mb;
    sum += ((2 * ma * mb + C1) * (2 * cv + C2)) / ((ma * ma + mb * mb + C1) * (va + vb + C2));
    cnt++;
  }
  return sum / cnt;
}

// ---------------------------------------------------------------------------------------------
// Making a code: one version (all 8 masks, the best kept) or a range of versions.

// targetFor(size) -> { dark, prio, cls }. Returns null if the text does not fit this version.
export function encodeAtVersion(text, ver, targetFor, { ecl = Ecc.LOW, mode = 'exact', mask = null } = {}) {
  const L = layout(ver, ecl);
  const stream = (mode === 'strict' ? streamStrict : streamExact)(text, ver, L.dataCw);
  if (!stream) return null;
  const target = targetFor(L.size);
  const shaded = !!target.tone;
  const xbits = shaded ? solveShaded(L, stream, target) : solveFreeBits(L, stream, target);
  const photoBlurred = shaded ? blurTwice(L.size, Float64Array.from(target.tone, (t) => 1 - t)) : null;
  let best = null;
  for (let m = 0; m < 8; m++) {
    if (mask !== null && m !== mask) continue;                       // a mask asked for (frames that must match)
    const data = dataCodewords(L, stream, xbits, m);
    const qr = new QrCode(ver, ecl, data, m);
    const n = L.size, modules = new Uint8Array(n * n);
    let hit = 0, tot = 0;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const p = y * n + x, d = qr.getModule(x, y) ? 1 : 0;
      modules[p] = d;
      if (!L.isFn[p]) { tot++; hit += d === target.dark[p] ? 1 : 0; }
    }
    const like = shaded ? photoLikeness(n, modules, photoBlurred) : likeness(n, modules, target.dark);
    // The mask that looks most like the picture; ties go to more matching modules, then the lower mask.
    if (!best || like > best.like || (like === best.like && hit > best.hit))
      best = { mask: m, data, modules, hit, tot, like };
  }
  return {
    version: ver, ecl: ['L', 'M', 'Q', 'H'][ecl.ordinal], mode, size: L.size, mask: best.mask,
    modules: best.modules, isFn: L.isFn, cls: target.cls, dark: target.dark,
    match: best.hit / best.tot, likeness: best.like,
    freeBits: stream.nFree, dataBits: L.dataCw * 8,
    data: best.data, text: payloadText(stream, best.data),
  };
}
