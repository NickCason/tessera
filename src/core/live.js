// A living code: the picture moves, and the code's modules flow with it from one code to the next.
//
// A QR code cannot change a little at a time: any change spreads through its error correction, so a new
// code for every frame would flicker. Instead the loop has stops. At each stop the picture has moved on a
// little and a real code of the same link draws it there. Between two stops every dark module travels:
// - it goes to the dark module of the next code nearest to where the picture carries it;
// - a module new in the next code buds off the nearest one upstream, and slides out to its place;
// - one that is gone runs into the nearest one downstream, and melts into it.
// So nothing pops in or out, and at every stop the modules lie exactly where that code has them.
//
// This file is the arithmetic: the motions, the picture as it stands at a stop, and who goes where. The
// solver worker runs it (worker.js); living.js draws it.

// The motions. Each is a shift of every point of the picture, which comes round again after one loop, dies
// away at the picture's edge (so nothing from beyond it is needed), and never folds the picture over itself.
export const MOTIONS = {
  still: { name: 'Still', how: 'The picture holds; the modules never do.' },
  sway: { name: 'Sway', how: 'As if it hung in slow water.' },
  ripple: { name: 'Ripple', how: 'Rings run out from the middle, as from a drop.' },
  swirl: { name: 'Swirl', how: 'The middle turns one way, then the other.' },
  breathe: { name: 'Breathe', how: 'It swells and settles.' },
};
const TAU = 2 * Math.PI;
const ease01 = (v) => { const u = v < 0 ? 0 : v > 1 ? 1 : v; return u * u * (3 - 2 * u); };
const edge = (x, y) => ease01(x / 0.16) * ease01((1 - x) / 0.16) * ease01(y / 0.16) * ease01((1 - y) / 0.16);
// The shift at (x, y) (0 to 1 across and down) when the loop is at t (0 to 1), in parts of the picture's side.
export function shift(motion, x, y, t, strength = 1) {
  const cx = x - 0.5, cy = y - 0.5, r = Math.sqrt(cx * cx + cy * cy), k = strength * edge(x, y);
  if (motion === 'sway') return [k * 0.042 * Math.sin(TAU * (t + 0.8 * y)), k * 0.02 * Math.sin(TAU * (t + 0.7 * x + 0.25))];
  if (motion === 'ripple') { const a = k * 0.031 * ease01(r / 0.12) * Math.sin(TAU * (2.2 * r - t)) / (r || 1); return [a * cx, a * cy]; }
  if (motion === 'swirl') { const q = Math.max(0, 1 - (r * r) / 0.25), a = strength * 0.55 * q * q * Math.sin(TAU * t), c = Math.cos(a) - 1, s = Math.sin(a); return [c * cx - s * cy, s * cx + c * cy]; }
  if (motion === 'breathe') { const a = k * 0.11 * Math.sin(TAU * t); return [a * cx, a * cy]; }
  return [0, 0];
}
// Which point of the picture lies at (x, y) at t (the shift undone, by going round four times).
export function origin(motion, x, y, t, strength = 1) {
  let px = x, py = y;
  for (let i = 0; i < 4; i++) { const [dx, dy] = shift(motion, px, py, t, strength); px = x - dx; py = y - dy; }
  return [px, py];
}
// The picture (RGBA pixels, square) as it stands at t.
export function warp({ data, width: S }, motion, t, strength = 1) {
  if (motion === 'still') return { data, width: S, height: S };
  const out = new Uint8ClampedArray(data.length);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const [ox, oy] = origin(motion, (x + 0.5) / S, (y + 0.5) / S, t, strength);
    const fx = Math.min(S - 1, Math.max(0, ox * S - 0.5)), fy = Math.min(S - 1, Math.max(0, oy * S - 0.5));
    const x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(S - 1, x0 + 1), y1 = Math.min(S - 1, y0 + 1), ax = fx - x0, ay = fy - y0;
    const a = 4 * (y0 * S + x0), b = 4 * (y0 * S + x1), c = 4 * (y1 * S + x0), d = 4 * (y1 * S + x1), o = 4 * (y * S + x);
    for (let ch = 0; ch < 4; ch++) out[o + ch] = (data[a + ch] * (1 - ax) + data[b + ch] * ax) * (1 - ay) + (data[c + ch] * (1 - ax) + data[d + ch] * ax) * ay;
  }
  return { data: out, width: S, height: S };
}
// Words or a logo, whose picture is made a module at a time (mark.js, compose.js), as it stands at t: each module
// takes what lay at its place. base: { n, dark, cls, prio, tone? }.
export function warpBase(base, motion, t, strength = 1) {
  if (motion === 'still') return base;
  const { n } = base, out = { ...base, dark: new Uint8Array(n * n), cls: new Uint8Array(n * n), prio: new Float64Array(n * n) };
  if (base.tone) out.tone = new Float64Array(n * n);
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    const [ox, oy] = origin(motion, (c + 0.5) / n, (r + 0.5) / n, t, strength), p = r * n + c;
    const q = Math.min(n - 1, Math.max(0, Math.floor(oy * n))) * n + Math.min(n - 1, Math.max(0, Math.floor(ox * n)));
    out.dark[p] = base.dark[q]; out.cls[p] = base.cls[q]; out.prio[p] = base.prio[q];
    if (base.tone) out.tone[p] = base.tone[q];
  }
  return out;
}
// How far each module's patch of the picture travels from t0 (null: from the picture at rest) to t1, in modules:
// Float32 [dx, dy] a module.
export function flowOf(motion, n, t0, t1, strength = 1) {
  const F = new Float32Array(2 * n * n);
  if (motion === 'still') return F;
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    const x = (c + 0.5) / n, y = (r + 0.5) / n, [ox, oy] = t0 === null ? [x, y] : origin(motion, x, y, t0, strength), [dx, dy] = shift(motion, ox, oy, t1, strength);
    F[2 * (r * n + c)] = (ox + dx - x) * n; F[2 * (r * n + c) + 1] = (oy + dy - y) * n;
  }
  return F;
}

// Who goes where, from code A to code B (two codes of one size), the picture moving by F: ITEM numbers a
// drop, [x0, y0, x1, y1, size0, size1, class0, class1], in modules from the code's corner (a module's own
// place is its column and row). fixed: the modules that never travel (the code's own structure); skip: those
// drawn apart from the drops (the finders).
export const ITEM = 8;
const REACH = 2.5, NEAR = 3.6;           // how far from its place a drop may be sent; how far to a neighbour to bud from
export function drops(A, B, F, { n, fixed, skip }) {
  const N = n * n, to = new Int32Array(N).fill(-1), from = new Int32Array(N).fill(-1), pairs = [];
  const travels = (p) => !fixed[p];
  for (let p = 0; p < N; p++) {
    if (!A.modules[p] || !travels(p)) continue;
    const c = p % n, r = (p - c) / n, x = c + F[2 * p], y = r + F[2 * p + 1];
    for (let rr = Math.max(0, Math.ceil(y - REACH)); rr <= Math.min(n - 1, Math.floor(y + REACH)); rr++)
      for (let cc = Math.max(0, Math.ceil(x - REACH)); cc <= Math.min(n - 1, Math.floor(x + REACH)); cc++) {
        const q = rr * n + cc;
        if (!B.modules[q] || !travels(q)) continue;
        const d = (cc - x) * (cc - x) + (rr - y) * (rr - y);
        if (d <= REACH * REACH) pairs.push([d, p, q]);
      }
  }
  // the closest pairs first; each place is given once
  pairs.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
  for (const [, p, q] of pairs) if (to[p] < 0 && from[q] < 0) { to[p] = q; from[q] = p; }
  const nearest = (code, x, y) => {
    let best = -1, bd = NEAR * NEAR;
    for (let rr = Math.max(0, Math.ceil(y - NEAR)); rr <= Math.min(n - 1, Math.floor(y + NEAR)); rr++)
      for (let cc = Math.max(0, Math.ceil(x - NEAR)); cc <= Math.min(n - 1, Math.floor(x + NEAR)); cc++) {
        const q = rr * n + cc, d = (cc - x) * (cc - x) + (rr - y) * (rr - y);
        if (code.modules[q] && travels(q) && d < bd) { bd = d; best = q; }
      }
    return best;
  };
  const out = [];
  const put = (x0, y0, x1, y1, s0, s1, k0, k1) => out.push(x0, y0, x1, y1, s0, s1, k0, k1);
  for (let p = 0; p < N; p++) {
    const c = p % n, r = (p - c) / n;
    if (skip[p]) continue;
    if (!travels(p)) {                                            // the structure: in its place, or changing there
      if (A.modules[p] || B.modules[p]) put(c, r, c, r, A.modules[p] ? 1 : 0, B.modules[p] ? 1 : 0, A.modules[p] ? A.cls[p] : B.cls[p], B.modules[p] ? B.cls[p] : A.cls[p]);
      continue;
    }
    if (A.modules[p]) {
      const q = to[p];
      if (q >= 0) { const c1 = q % n; put(c, r, c1, (q - c1) / n, 1, 1, A.cls[p], B.cls[q]); }
      else {                                                      // gone: it runs into the nearest one where it is carried
        const z = nearest(B, c + F[2 * p], r + F[2 * p + 1]), c1 = z % n;
        if (z >= 0) put(c, r, c1, (z - c1) / n, 1, 0, A.cls[p], B.cls[z]); else put(c, r, c + F[2 * p], r + F[2 * p + 1], 1, 0, A.cls[p], A.cls[p]);
      }
    }
    if (B.modules[p] && from[p] < 0) {                            // new: it buds off the nearest one upstream
      const z = nearest(A, c - F[2 * p], r - F[2 * p + 1]), c0 = z % n;
      if (z >= 0) put(c0, (z - c0) / n, c, r, 0, 1, A.cls[z], B.cls[p]); else put(c - F[2 * p], r - F[2 * p + 1], c, r, 0, 1, B.cls[p], B.cls[p]);
    }
  }
  return Float32Array.from(out);
}
