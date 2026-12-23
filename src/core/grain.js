// Will a grainy camera read it? Worked out from how ZXing tells dark from light, without drawing anything.
//
// It looks at blocks of 8 x 8 pixels (2 x 2 modules, at 4 pixels a module). Each gives a threshold half-way
// between its darkest and its lightest pixel, and goes by the mean of the 5 x 5 blocks about it, its own
// counted twice. A block that holds a dark and a light module gives a sound one. A block inside a flat patch
// holds one kind only: its threshold falls in the middle of the camera's grain, and in the middle of a wide
// patch a module is misread as often as not. (Paper white and ink black stand it best, half their grain being
// cut off at the end of the scale; a photo's tints and deep colours have no such end.)
//
// grainRisk gives the codewords the grain is expected to spoil in the worst block of the code, as a share of
// what that block can repair. Against the scan test's grainy camera, on 192 codes of eight photos (23 Dec
// 2026): under 1, all 83 read; over 1.2, one of 104 did.
import { layout, ECL } from './qart.js';

const GRAIN = 32;                        // the scan test's: up to this many levels either way (conditions.js)
const SPAN = 2 * GRAIN + 1;
const WOBBLE = 12;                       // how far a threshold moves with where the blocks happen to fall
export const GRAINY = 1.1;               // over this, a grainy camera will not read it

const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
// Rec. 601 luma, as ZXing and a camera's Y channel see a colour
const luma = (h) => { const [r, g, b] = rgb(h); return (299 * r + 587 * g + 114 * b) / 1000; };
// the finders and their margins, which a photo's colours leave alone
const corner = (n, r, c) => (r < 8 && c < 8) || (r < 8 && c >= n - 8) || (r >= n - 8 && c < 8);

// Each module's lightness as the look draws it, 0 to 255.
function lightness(code, look) {
  const n = code.size, of = new Map(), Y = new Float64Array(n * n);
  const y = (h) => { if (!of.has(h)) of.set(h, luma(h)); return of.get(h); };
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    const p = r * n + c, k = corner(n, r, c) ? 0 : code.cls[p];
    Y[p] = y(code.modules[p] ? (k && look.colors[k]) || look.ink : (k && look.light && look.light[k]) || look.paper);
  }
  return Y;
}

// The chance that the grain carries a module over its threshold, x levels inside the grain's reach.
function chance(x) {
  if (x <= -WOBBLE) return 0;
  return Math.min(1, (x < WOBBLE ? ((x + WOBBLE) * (x + WOBBLE)) / (4 * WOBBLE) : x) / SPAN);
}

export function grainRisk(code, look) {
  const n = code.size, m = code.modules, Y = lightness(code, look), L = layout(code.version, ECL[code.ecl]);
  // the threshold of every 2 x 2 block, by its lower right module; and their running sums, with blank paper all round
  const R = 5, N = n + 1, W = N + 2 * R, blank = 255 - GRAIN / 2, V = new Float64Array(N * N), S = new Float64Array((W + 1) * (W + 1));
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
    let lo = 255, hi = 0;
    for (let y = r - 1; y <= r; y++) for (let x = c - 1; x <= c; x++) {
      const l = y < 0 || x < 0 || y >= n || x >= n ? 255 : Y[y * n + x];
      if (l < lo) lo = l;
      if (l > hi) hi = l;
    }
    V[r * N + c] = (Math.min(255, hi + GRAIN) + Math.max(0, lo - GRAIN)) / 2;
  }
  for (let r = 0; r < W; r++) {
    let run = 0;
    for (let c = 0; c < W; c++) {
      const y = r - R, x = c - R;
      run += y >= 0 && x >= 0 && y < N && x < N ? V[y * N + x] : blank;
      S[(r + 1) * (W + 1) + c + 1] = S[r * (W + 1) + c + 1] + run;
    }
  }
  // each module's chance of being misread: the mean over the blocks about it, however the blocks fall
  const P = new Float64Array(n * n), at = (r, c) => S[r * (W + 1) + c];
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    const p = r * n + c, r0 = r + 1, c0 = c + 1;                   // the ten blocks each way with it in reach
    const all = at(r0 + 10, c0 + 10) - at(r0, c0 + 10) - at(r0 + 10, c0) + at(r0, c0);
    const own = V[r * N + c] + V[r * N + c + 1] + V[(r + 1) * N + c] + V[(r + 1) * N + c + 1];
    const T = (all + own) / 104;
    P[p] = chance((m[p] ? Y[p] - T : T - Y[p]) + GRAIN);
  }
  // a codeword is spoilt if any of its eight modules is
  let worst = 0;
  for (const b of L.blocks) {
    let spoilt = 0;
    for (const cw of b.cw) {
      let ok = 1;
      for (let i = 0; i < 8; i++) ok *= 1 - P[L.bitPos[8 * cw + i]];
      spoilt += 1 - ok;
    }
    worst = Math.max(worst, spoilt / Math.floor(L.eccLen / 2));
  }
  return worst;
}
