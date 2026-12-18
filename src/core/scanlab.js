// ScanLab: a code put through many damaged pictures, each read by two independent readers (ZXing and
// jsQR, in scanlab-worker.js). The damage is drawn by plain arithmetic on a grey picture of the label,
// from a seeded sequence, so the same code gets the same trials and the same rates on every computer
// (no sine, cosine or exponential; the curve uses a fixed series). It measures a rate, not a guarantee:
// the levels are set against good and broken codes, not against physical samples.

export const DAMAGE = [
  { key: 'scuffs', name: 'Scuffs and scratches', how: 'lines dragged across the code, dark or light' },
  { key: 'grime', name: 'Grime and spots', how: 'oil, dirt and paint spots, solid or see-through' },
  { key: 'glare', name: 'Glare', how: 'a bright reflection washing out part of the code' },
  { key: 'blur', name: 'Blur and shake', how: 'out of focus, or moved as the picture was taken' },
  { key: 'curve', name: 'Angles and curves', how: 'seen from one side, or wrapped round a pipe' },
  { key: 'dark', name: 'Low light', how: 'little contrast and a noisy camera' },
];
export const TRIALS = 20;                      // a damage, so 120 in all
const PAPER = 245;                             // what lies beyond the label's edge

// A seeded sequence in [0, 1) (xorshift32), and a seed from text (FNV-1a).
export function rngOf(seed) {
  let s = seed >>> 0 || 0x9E3779B9;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}
export function seedOf(text) {
  let h = 0x811C9DC5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}
// A direction from t in [0, 1), by the rational parametrisation of the circle (no trigonometry).
function direction(t) {
  const u = 4 * t, q = Math.floor(u), f = u - q, d = 1 + f * f;
  const c = (1 - f * f) / d, s = (2 * f) / d;
  return [[c, s], [-s, c], [-c, -s], [s, -c]][q];
}
const clamp = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);

// Blend a value into the pixels within `half` of a segment (a thick line, its edge a pixel soft).
function stroke(g, w, h, ax, ay, bx, by, half, value, alpha) {
  const x0 = Math.max(0, Math.floor(Math.min(ax, bx) - half - 1)), x1 = Math.min(w - 1, Math.ceil(Math.max(ax, bx) + half + 1));
  const y0 = Math.max(0, Math.floor(Math.min(ay, by) - half - 1)), y1 = Math.min(h - 1, Math.ceil(Math.max(ay, by) + half + 1));
  const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    let t = ((x - ax) * dx + (y - ay) * dy) / L2;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const ex = ax + t * dx - x, ey = ay + t * dy - y, d = Math.sqrt(ex * ex + ey * ey);
    if (d > half + 1) continue;
    const a = alpha * (d <= half ? 1 : half + 1 - d);
    const i = y * w + x;
    g[i] = g[i] + (value - g[i]) * a;
  }
}

// Sample a grey picture at (x, y) (bilinear; beyond the edge, paper).
function sample(src, w, h, x, y) {
  if (x < 0 || y < 0 || x > w - 1 || y > h - 1) return PAPER;
  const x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1), fx = x - x0, fy = y - y0;
  const a = src[y0 * w + x0], b = src[y0 * w + x1], c = src[y1 * w + x0], d = src[y1 * w + x1];
  return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
}
// Three box blurs of radius r, across then down: close to a Gaussian.
function boxBlur(g, w, h, r) {
  const t = new Float32Array(w * h);
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 0; y < h; y++) {
      let acc = 0;
      for (let x = -r; x <= r; x++) acc += g[y * w + Math.min(w - 1, Math.max(0, x))];
      for (let x = 0; x < w; x++) {
        t[y * w + x] = acc / (2 * r + 1);
        acc += g[y * w + Math.min(w - 1, x + r + 1)] - g[y * w + Math.max(0, x - r)];
      }
    }
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let y = -r; y <= r; y++) acc += t[Math.min(h - 1, Math.max(0, y)) * w + x];
      for (let y = 0; y < h; y++) {
        g[y * w + x] = acc / (2 * r + 1);
        acc += t[Math.min(h - 1, y + r + 1) * w + x] - t[Math.max(0, y - r) * w + x];
      }
    }
  }
}
// The homography taking the unit square's corners to four points (as a, b, c, d, e, f, g, h with
// x' = (a x + b y + c) / (g x + h y + 1)), solved by plain elimination.
function homography(to) {
  const from = [[0, 0], [1, 0], [1, 1], [0, 1]], A = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = from[i], [u, v] = to[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u]);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  }
  for (let c = 0; c < 8; c++) {
    let p = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]];
    for (let r = 0; r < 8; r++) if (r !== c) { const k = A[r][c] / A[c][c]; for (let k2 = c; k2 < 9; k2++) A[r][k2] -= k * A[c][k2]; }
  }
  return A.map((row, i) => row[8] / row[i]);
}
// asin by a fixed series (|z| < 1), so the pipe's curve is the same everywhere.
function asin(z) {
  const z2 = z * z;
  return z * (1 + z2 * (1 / 6 + z2 * (3 / 40 + z2 * (5 / 112 + z2 * (35 / 1152 + z2 * (63 / 2816 + z2 * (231 / 13312)))))));
}

// pic: { g: grey Uint8ClampedArray, w, h }; key: a DAMAGE key; seed: the trial's; m: pixels a module;
// area: the code's square in pixels { x, y, size } (the damage falls on the code). Returns a new picture.
export function damage(pic, key, seed, m, area) {
  const { w, h } = pic, r = rngOf(seed);
  const g = Float32Array.from(pic.g);
  const inX = () => area.x + r() * area.size, inY = () => area.y + r() * area.size;
  if (key === 'scuffs') {
    for (let n = 2 + Math.floor(r() * 5); n > 0; n--) {
      const ax = inX(), ay = inY(), [dx, dy] = direction(r()), L = (0.3 + 0.7 * r()) * area.size;
      stroke(g, w, h, ax, ay, ax + dx * L, ay + dy * L, (0.12 + 0.38 * r()) * m, r() < 0.6 ? 35 : 235, 0.85 + 0.15 * r());
    }
  } else if (key === 'grime') {
    for (let n = 3 + Math.floor(r() * 8); n > 0; n--) {
      const cx = inX(), cy = inY(), R = (0.5 + 2 * r()) * m, value = r() < 0.75 ? 40 : 120, alpha = 0.5 + 0.5 * r();
      for (let y = Math.max(0, Math.floor(cy - R)); y <= Math.min(h - 1, Math.ceil(cy + R)); y++) for (let x = Math.max(0, Math.floor(cx - R)); x <= Math.min(w - 1, Math.ceil(cx + R)); x++) {
        const q = ((x - cx) * (x - cx) + (y - cy) * (y - cy)) / (R * R);
        if (q >= 1) continue;
        const i = y * w + x, a = alpha * (1 - q * q);
        g[i] = g[i] + (value - g[i]) * a;
      }
    }
  } else if (key === 'glare') {
    const cx = inX(), cy = inY(), rx = (0.15 + 0.3 * r()) * area.size, ry = (0.1 + 0.25 * r()) * area.size, k = 0.55 + 0.4 * r();
    for (let y = Math.max(0, Math.floor(cy - ry)); y <= Math.min(h - 1, Math.ceil(cy + ry)); y++) for (let x = Math.max(0, Math.floor(cx - rx)); x <= Math.min(w - 1, Math.ceil(cx + rx)); x++) {
      const qx = (x - cx) / rx, qy = (y - cy) / ry, q = qx * qx + qy * qy;
      if (q >= 1) continue;
      const i = y * w + x, f = (1 - q) * (1 - q);
      g[i] = g[i] + (255 - g[i]) * k * f;
    }
  } else if (key === 'blur') {
    if (r() < 0.6) boxBlur(g, w, h, Math.max(1, Math.round((0.15 + 0.3 * r()) * m)));
    else {
      const [dx, dy] = direction(r()), L = (0.3 + 0.7 * r()) * m, taps = Math.max(2, Math.ceil(L));
      const src = Float32Array.from(g);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        let acc = 0;
        for (let t = 0; t < taps; t++) { const f = t / (taps - 1) - 0.5; acc += sample(src, w, h, x + dx * L * f, y + dy * L * f); }
        g[y * w + x] = acc / taps;
      }
    }
  } else if (key === 'curve') {
    const src = Float32Array.from(g);
    if (r() < 0.5) {
      // seen from one side: the far edge shorter by 25-45 %, about a random axis
      const d = (0.125 + 0.1 * r()) , side = Math.floor(r() * 4);
      const corners = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([x, y]) => [x, y]);
      const squeeze = { 0: [[1, d], [1, 1 - d]], 1: [[d, 1], [1 - d, 1]], 2: [[0, d], [0, 1 - d]], 3: [[d, 0], [1 - d, 0]] }[side];
      const pairs = { 0: [1, 2], 1: [3, 2], 2: [0, 3], 3: [0, 1] }[side];
      corners[pairs[0]] = squeeze[0]; corners[pairs[1]] = squeeze[1];
      // inverse: from each output point back into the picture
      const [a, b, c, dd, e, f, gg, hh] = homography(corners);
      // invert the 3x3 [[a b c] [dd e f] [gg hh 1]]
      const M = [[a, b, c], [dd, e, f], [gg, hh, 1]];
      const det = M[0][0] * (M[1][1] * M[2][2] - M[1][2] * M[2][1]) - M[0][1] * (M[1][0] * M[2][2] - M[1][2] * M[2][0]) + M[0][2] * (M[1][0] * M[2][1] - M[1][1] * M[2][0]);
      const I = [
        [(M[1][1] * M[2][2] - M[1][2] * M[2][1]) / det, (M[0][2] * M[2][1] - M[0][1] * M[2][2]) / det, (M[0][1] * M[1][2] - M[0][2] * M[1][1]) / det],
        [(M[1][2] * M[2][0] - M[1][0] * M[2][2]) / det, (M[0][0] * M[2][2] - M[0][2] * M[2][0]) / det, (M[0][2] * M[1][0] - M[0][0] * M[1][2]) / det],
        [(M[1][0] * M[2][1] - M[1][1] * M[2][0]) / det, (M[0][1] * M[2][0] - M[0][0] * M[2][1]) / det, (M[0][0] * M[1][1] - M[0][1] * M[1][0]) / det],
      ];
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const u = x / (w - 1), v = y / (h - 1), z = I[2][0] * u + I[2][1] * v + I[2][2];
        const sx = (I[0][0] * u + I[0][1] * v + I[0][2]) / z, sy = (I[1][0] * u + I[1][1] * v + I[1][2]) / z;
        g[y * w + x] = sample(src, w, h, sx * (w - 1), sy * (h - 1));
      }
    } else {
      // wrapped round a pipe whose radius is 0.7 to 2 times the code's width, across or along it
      const R = (0.7 + 1.3 * r()) * area.size, across = r() < 0.5, cx = area.x + area.size / 2, cy = area.y + area.size / 2;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const p = across ? x - cx : y - cy;
        const z = p / R;
        if (z <= -0.98 || z >= 0.98) { g[y * w + x] = PAPER; continue; }
        const s = R * asin(z);
        g[y * w + x] = across ? sample(src, w, h, cx + s, y) : sample(src, w, h, x, cy + s);
      }
    }
  } else if (key === 'dark') {
    const c = 0.3 + 0.2 * r(), mean = 70 + 50 * r(), amp = 8 + 16 * r();
    for (let i = 0; i < g.length; i++) g[i] = mean + (g[i] - 128) * c + (r() * 2 - 1) * amp;
  }
  const out = new Uint8ClampedArray(w * h);
  for (let i = 0; i < out.length; i++) out[i] = clamp(Math.round(g[i]));
  return { g: out, w, h };
}

// The trials of a run: every damage, TRIALS times, each with its own seed from the code and the trial.
export function trialsFor(codeKey, trials = TRIALS) {
  const out = [];
  for (const d of DAMAGE) for (let t = 0; t < trials; t++) out.push({ key: d.key, seed: seedOf(`${codeKey}|${d.key}|${t}`) });
  return out;
}
