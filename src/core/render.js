// Drawing a code. One scene (a display list of filled shapes in module units) feeds every output: SVG,
// PDF, DXF and the canvas. Styles:
// - liquid  each dark module a disc, joined to its dark right and lower
//           neighbours by bridges; rounded finders with round centres
// - molten  the modules melt into each other: metaball fields, one per colour, traced by marching squares
// - circuit pads and traces, like a circuit board; chamfered finders
// - dots    separate round dots
// - squares classic square modules (for engraving and label printers)
// A photo's wide flat patches may have a screen of small dots (see screen below).
// Colours come from the picture: a module in the mark's blue shapes blue, in its orange shapes orange,
// any other dark module in the ink. Solid shapes fills the light modules inside the picture's shapes with
// a pale tint of their colour. Reversed swaps paper and ink: light modules on black.
// Every coordinate is written as an exact decimal, so the same code gives the same file, byte for byte.

const isFinder = (n, r, c) => (r < 7 && c < 7) || (r < 7 && c >= n - 7) || (r >= n - 7 && c < 7);
const num = (v) => String(Math.round(v * 1000) / 1000);
export const STYLES = ['liquid', 'molten', 'circuit', 'dots', 'squares'];

// A pale tint of a colour (one part colour, four parts paper): light enough that a reader takes it for
// light on white paper (dark enough on black paper), coloured enough that a shape reads as solid.
export function tintOf(hex, paper = '#FFFFFF') {
  const a = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)), b = [1, 3, 5].map((i) => parseInt(paper.slice(i, i + 2), 16));
  return '#' + a.map((v, i) => Math.round((v + 4 * b[i]) / 5).toString(16).padStart(2, '0')).join('').toUpperCase();
}

// ---------------------------------------------------------------------------------------------
// The scene

// code: { size, modules, dark? }; cls: per module 0 (ink) or an index into look.colors.
// look: { colors, tintBase?, ink, ring, pupils: [top left, top right, bottom left], paper }.
// Returns { W, H, paper, ink, layers: [{ fill, rule, shapes, role }] } (H = W until a frame is added;
// role: tint, module, screen, finder, or a frame's band and knockout) with shapes
// { t: 'circle', cx, cy, r } | { t: 'rect', x, y, w, h } | { t: 'rrect', x, y, w, h, r } | { t: 'poly', pts }.
export function scene(code, cls, look, { border = 4, style = 'liquid', solid = false, draft = false, screen = false } = {}) {
  const n = code.size, W = n + 2 * border;
  const at = (r, c) => r >= 0 && c >= 0 && r < n && c < n && code.modules[r * n + c] === 1 && !isFinder(n, r, c);
  const layers = [];
  // A photo's light modules: each in a pale tint of the photo's colour there (look.light, one per colour
  // class), so the picture keeps its colours where the code is light. The finders and their separators stay
  // white. Every tint is light enough (luma 205 or more) to read as a light module.
  if (look.light) {
    const zone = (r, c) => (r < 8 && c < 8) || (r < 8 && c >= n - 8) || (r >= n - 8 && c < 8);
    const cells = Array.from({ length: n * n }, (_, p) => (code.modules[p] || zone((p - (p % n)) / n, p % n) ? null : look.light[cls[p]] || null)), order = new Map();
    for (const f of cells) if (f && !order.has(f)) order.set(f, order.size);
    const later = (r, c, f) => { const g = cells[r * n + c]; return !!g && order.get(g) > order.get(f); };
    for (const [fill, shapes] of tiled(n, border, cells, [...order.keys()], later)) layers.push({ fill, rule: 'nonzero', shapes, role: 'tint' });
  }
  // Solid shapes: a light module inside a shape (two of its four neighbours in the shape) in a tint.
  if (solid && code.dark) {
    const inShape = (r, c) => (r >= 0 && r < n && c >= 0 && c < n && code.dark[r * n + c] ? 1 : 0);
    const tints = look.colors.map(() => []);
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
      const p = r * n + c;
      if (!code.dark[p] || code.modules[p] || isFinder(n, r, c)) continue;
      if (inShape(r - 1, c) + inShape(r + 1, c) + inShape(r, c - 1) + inShape(r, c + 1) < 2) continue;
      tints[cls[p]].push({ t: 'rect', x: border + c, y: border + r, w: 1, h: 1 });
    }
    tints.forEach((sh, k) => {
      if (!sh.length) return;
      const base = k ? (look.tintBase && look.tintBase[k]) || look.colors[k] : look.ink;
      layers.push({ fill: tintOf(base, look.paper), rule: 'nonzero', shapes: sh, role: 'tint' });
    });
  }
  const per = look.colors.map(() => []);
  const add = (k, s) => per[k].push(s);
  if (style === 'molten') molten(n, border, cls, at, per, draft ? 4 : 8);
  else if (style === 'squares') {
    // the colours in the order they are drawn: 1 and up, and 0 (the ink) last
    const cells = Array.from({ length: n * n }, (_, p) => (at((p - (p % n)) / n, p % n) ? cls[p] : null)), rank = (k) => (k === 0 ? Infinity : k);
    const used = [...new Set(cells)].filter((k) => k !== null);
    for (const [k, shapes] of tiled(n, border, cells, used, (r, c, k) => { const q = cells[r * n + c]; return q !== null && rank(q) > rank(k); })) per[k] = shapes;
  } else {
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
      if (!at(r, c)) continue;
      const k = cls[r * n + c], x = border + c, y = border + r;
      if (style === 'dots') {
        add(k, { t: 'circle', cx: x + 0.5, cy: y + 0.5, r: 0.45 });
      } else if (style === 'circuit') {
        add(k, { t: 'circle', cx: x + 0.5, cy: y + 0.5, r: 0.42 });
        if (at(r, c + 1)) add(k || cls[r * n + c + 1], { t: 'rect', x: x + 0.5, y: y + 0.33, w: 1, h: 0.34 });
        if (at(r + 1, c)) add(k || cls[(r + 1) * n + c], { t: 'rect', x: x + 0.33, y: y + 0.5, w: 0.34, h: 1 });
        // a diagonal trace, 0.3 wide, where the corner between two dark modules is open
        const h = 0.106;                           // half the trace width, along each axis
        if (at(r + 1, c + 1) && !at(r, c + 1) && !at(r + 1, c)) {
          const ax = x + 0.5, ay = y + 0.5, bx = ax + 1, by = ay + 1;
          add(k || cls[(r + 1) * n + c + 1], cw({ t: 'poly', pts: [ax + h, ay - h, bx + h, by - h, bx - h, by + h, ax - h, ay + h] }));
        }
        if (at(r + 1, c - 1) && !at(r, c - 1) && !at(r + 1, c)) {
          const ax = x + 0.5, ay = y + 0.5, bx = ax - 1, by = ay + 1;
          add(k || cls[(r + 1) * n + c - 1], cw({ t: 'poly', pts: [ax + h, ay + h, bx + h, by + h, bx - h, by - h, ax - h, ay - h] }));
        }
      } else {
        // liquid: a disc, and a bridge to each dark right and lower neighbour
        add(k, { t: 'circle', cx: x + 0.5, cy: y + 0.5, r: 0.5 });
        if (at(r, c + 1)) add(k || cls[r * n + c + 1], { t: 'rect', x: x + 0.5, y, w: 1, h: 1 });
        if (at(r + 1, c)) add(k || cls[(r + 1) * n + c], { t: 'rect', x, y: y + 0.5, w: 1, h: 1 });
      }
    }
  }
  // the picture's colours first, the ink on top
  const rule = style === 'molten' ? 'evenodd' : 'nonzero';
  for (let k = 1; k < per.length; k++) if (per[k].length) layers.push({ fill: look.colors[k], rule, shapes: per[k], role: 'module' });
  if (per[0].length) layers.push({ fill: look.ink, rule, shapes: per[0], role: 'module' });
  if (screen && SCREENED.includes(style)) layers.push(...screenDots(code, cls, look, border));
  // the finders
  [[0, 0], [0, n - 7], [n - 7, 0]].forEach(([r0, c0], i) => {
    const x = border + c0, y = border + r0;
    if (style === 'squares') {
      layers.push({ fill: look.ring, rule: 'evenodd', shapes: [{ t: 'rect', x, y, w: 7, h: 7 }, { t: 'rect', x: x + 1, y: y + 1, w: 5, h: 5 }], role: 'finder' });
      layers.push({ fill: look.pupils[i], rule: 'nonzero', shapes: [{ t: 'rect', x: x + 2, y: y + 2, w: 3, h: 3 }], role: 'finder' });
    } else if (style === 'circuit') {
      layers.push({ fill: look.ring, rule: 'evenodd', shapes: [chamfer(x, y, 7, 1.4), chamfer(x + 1, y + 1, 5, 0.9)], role: 'finder' });
      layers.push({ fill: look.pupils[i], rule: 'nonzero', shapes: [chamfer(x + 2, y + 2, 3, 0.7)], role: 'finder' });
    } else {
      layers.push({ fill: look.ring, rule: 'evenodd', shapes: [{ t: 'rrect', x, y, w: 7, h: 7, r: 1.7 }, { t: 'rrect', x: x + 1, y: y + 1, w: 5, h: 5, r: 1.15 }], role: 'finder' });
      layers.push({ fill: look.pupils[i], rule: 'nonzero', shapes: [{ t: 'circle', cx: x + 3.5, cy: y + 3.5, r: 1.5 }], role: 'finder' });
    }
  });
  return { W, H: W, paper: look.paper, ink: look.ink, layers };
}

// ---------------------------------------------------------------------------------------------
// The screen
//
// A reader tells dark from light by the darkest and the lightest it finds nearby (grain.js). In a photo's wide
// flat patch there is one kind only, so all it finds is the camera's grain, and the patch reads as noise. A
// small dot gives it something to go by: the patch's own deep colour on a pale one, its pale tint on a dark one.
// The dots draw nothing of the picture and change nothing in the code: each sits at the corner four like
// modules share, as far as can be from their centres, where a reader looks. They stand as a printer's screen
// does, in rows at 45 degrees, the angle an eye notices least, and only in patches: where fewer than half of
// the 2 x 2 blocks within REACH have a dark and a light module already.
export const SCREENED = ['squares', 'liquid', 'molten'];   // (the other styles leave gaps between modules)
export const DOT = 0.28;                                   // a dot's radius, in modules
const REACH = 5;
function screenDots(code, cls, look, border) {
  const n = code.size, m = code.modules, N = n - 1, W = n;
  const corner = (r, c) => (r < 8 && c < 8) || (r < 8 && c >= n - 8) || (r >= n - 8 && c < 8);
  // S: running sums of the 2 x 2 blocks that are all of one kind (a block by its top left module)
  const flat = new Uint8Array(N * N), S = new Int32Array(W * W);
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
    const p = r * n + c, k = m[p];
    flat[r * N + c] = m[p + 1] === k && m[p + n] === k && m[p + n + 1] === k && !corner(r, c) && !corner(r, c + 1) && !corner(r + 1, c) && !corner(r + 1, c + 1) ? 1 : 0;
    S[(r + 1) * W + c + 1] = flat[r * N + c] + S[r * W + c + 1] + S[(r + 1) * W + c] - S[r * W + c];
  }
  const by = new Map();
  for (let r = 0; r < N; r += 2) for (let c = r % 4; c < N; c += 4) {
    if (!flat[r * N + c]) continue;
    const r0 = Math.max(0, r - REACH), c0 = Math.max(0, c - REACH), r1 = Math.min(N, r + REACH + 1), c1 = Math.min(N, c + REACH + 1);
    const like = S[r1 * W + c1] - S[r0 * W + c1] - S[r1 * W + c0] + S[r0 * W + c0];
    if (2 * like <= (r1 - r0) * (c1 - c0)) continue;
    const p = r * n + c, k = cls[p], fill = m[p] ? (k && look.light && look.light[k]) || look.paper : (k && look.colors[k]) || look.ink;
    if (!by.has(fill)) by.set(fill, []);
    by.get(fill).push({ t: 'circle', cx: border + c + 1, cy: border + r + 1, r: DOT });
  }
  return [...by].map(([fill, shapes]) => ({ fill, rule: 'nonzero', shapes, role: 'screen' }));
}

// Square cells of several colours, as rectangles: a run of one colour along a row is one. Where two colours only
// touch, each covers a part of the pixels along the join and the paper shows through between them, a white hairline.
// So, as a printer traps one ink under the next, a colour reaches LAP under a neighbour that is drawn after it: it
// cannot be seen there, except in the join. (From light to dark there is no need: no hairline shows on an edge.)
// (trap: a shape that is only that.) cells: a colour's key, or null; later(r, c, key): whether what is at
// (r, c) is drawn after key's colour. Returns a map from each key (in the order given) to its shapes.
const LAP = 0.3, INSET = 0.1;
function tiled(n, border, cells, keys, later) {
  const out = new Map(keys.map((k) => [k, []]));
  const over = (r, c, k) => r >= 0 && c >= 0 && r < n && c < n && cells[r * n + c] !== k && later(r, c, k);
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    const k = cells[r * n + c];
    if (k === null || (c && cells[r * n + c - 1] === k)) continue;
    let end = c + 1;
    while (end < n && cells[r * n + end] === k) end++;
    const x0 = c - (over(r, c - 1, k) ? LAP : 0), x1 = end + (over(r, end, k) ? LAP : 0), shapes = out.get(k);
    shapes.push({ t: 'rect', x: border + x0, y: border + r, w: x1 - x0, h: 1 });
    // under what is above and below it, along each stretch of the run that has a later colour there
    for (const [dy, y] of [[-1, r - LAP], [1, r + 1]]) for (let a = c; a < end; a++) {
      if (!over(r + dy, a, k)) continue;
      let b = a + 1;
      while (b < end && over(r + dy, b, k)) b++;
      shapes.push({ t: 'rect', x: border + a + INSET, y: border + y, w: b - a - 2 * INSET, h: LAP, trap: true });
      a = b;
    }
  }
  return out;
}

// A square with its corners cut, as a polygon.
function chamfer(x, y, s, k) {
  return { t: 'poly', pts: [x + k, y, x + s - k, y, x + s, y + k, x + s, y + s - k, x + s - k, y + s, x + k, y + s, x, y + s - k, x, y + k] };
}
// Clockwise on the page (y down), like the circles and rectangles, so overlaps add under the nonzero rule.
function cw(shape) {
  const p = shape.pts;
  let a = 0;
  for (let i = 0; i < p.length; i += 2) { const j = (i + 2) % p.length; a += p[i] * p[j + 1] - p[j] * p[i + 1]; }
  if (a < 0) { const q = []; for (let i = p.length - 2; i >= 0; i -= 2) q.push(p[i], p[i + 1]); shape.pts = q; }
  return shape;
}

// Molten: for each colour, a field that is the sum over its dark modules of (1 - d²/R²)² within R,
// traced at T. A dark module's centre is 1 or more; a light module's centre is at most 4 x 0.06 (four
// dark neighbours at one module): far under T, so every centre a reader samples keeps its value.
const R = 1.15, T = 0.6;                           // radius in modules, threshold
function molten(n, border, cls, at, per, S) {     // S: samples per module (8; 4 for a draft)
  // The grid runs one module past the code on every side, where the field is zero, so every contour
  // closes inside it (a field still above T at the grid's edge would leave a contour open).
  // Each colour's field is zero beyond its own modules, so it is built and traced only over the box they
  // span (with a module of zero all round): the same sums in the same order, the same contours, the same
  // coordinates to the last bit, at a fraction of the work of the whole grid for every colour.
  const M = 1, G = (n + 2 * M) * S + 1;
  const box = new Map();                          // colour -> [r0, c0, r1, c1], its modules' extent
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (at(r, c)) {
    const k = cls[r * n + c], b = box.get(k);
    if (!b) box.set(k, [r, c, r, c]);
    else { if (c < b[1]) b[1] = c; if (r > b[2]) b[2] = r; if (c > b[3]) b[3] = c; }
  }
  const reach = Math.ceil(R * S);
  // A module's centre falls on a grid point (S is even), so its share of the field depends only on how far
  // each point is from it: worked out once, as a list of offsets and values (the same numbers the sum
  // would work out at every module). A box reaches far enough that no module's share is ever cut off.
  const kern = [];
  for (let oy = -reach; oy <= reach; oy++) for (let ox = -reach; ox <= reach; ox++) {
    const dx = ox / S, dy = oy / S, q = 1 - (dx * dx + dy * dy) / (R * R);
    if (q > 0) kern.push(oy, ox, q * q);
  }
  for (const k of [...box.keys()].sort((a, b) => a - b)) {
    const [r0, c0, r1, c1] = box.get(k);
    const x0 = Math.max(0, (c0 + M - 1) * S), y0 = Math.max(0, (r0 + M - 1) * S);
    const x1 = Math.min(G - 1, (c1 + M + 2) * S), y1 = Math.min(G - 1, (r1 + M + 2) * S);
    const w = x1 - x0 + 1, h = y1 - y0 + 1, F = new Float64Array(w * h);
    const offs = new Int32Array(kern.length / 3), vals = new Float64Array(kern.length / 3);
    for (let i = 0, j = 0; i < kern.length; i += 3, j++) { offs[j] = kern[i] * w + kern[i + 1]; vals[j] = kern[i + 2]; }
    // each row's span of points the field reaches (outside it a row is all zero): the tracer looks only there
    const lo = new Int32Array(h).fill(w), hi = new Int32Array(h).fill(-1);
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
      if (!at(r, c) || cls[r * n + c] !== k) continue;
      const py = (r + M) * S + S / 2 - y0, px = (c + M) * S + S / 2 - x0, base = py * w + px;
      for (let j = 0; j < offs.length; j++) F[base + offs[j]] += vals[j];
      for (let y = py - reach; y <= py + reach; y++) { if (px - reach < lo[y]) lo[y] = px - reach; if (px + reach > hi[y]) hi[y] = px + reach; }
    }
    for (const pts of traceBox(F, w, h, T, x0, y0, lo, hi)) per[k].push({ t: 'poly', pts: pts.map((v) => border + v / S - M) });
  }
}

// trace() over a box of a larger grid whose corner is (x0, y0): the same contours as trace() over the whole
// grid would give (its points in the whole grid's units, worked to the same bits). Rows are looked at only
// where the field reaches (lo..hi: a cell with four zero corners has no edge to link), the links between
// edges go in a typed array kept from one call to the next, and only the edges that have a link are
// walked, in order: the order a Map's sorted keys gave, so every contour starts where it did.
let linkBuf = new Int32Array(0);
function traceBox(F, G, GY, T, x0, y0, lo, hi) {
  if (linkBuf.length < 2 * G * GY) linkBuf = new Int32Array(2 * G * GY).fill(-1);
  const next = linkBuf;
  let keys = new Int32Array(1024), nk = 0;
  const link = (a, b) => { next[a] = b; if (nk === keys.length) { const k2 = new Int32Array(nk * 2); k2.set(keys); keys = k2; } keys[nk++] = a; };
  for (let y = 0; y < GY - 1; y++) {
    const xa = Math.max(0, Math.min(lo[y], lo[y + 1]) - 1), xb = Math.min(G - 2, Math.max(hi[y], hi[y + 1]) + 1);
    for (let x = xa; x <= xb; x++) {
      const a = F[y * G + x], b = F[y * G + x + 1], c = F[(y + 1) * G + x + 1], d = F[(y + 1) * G + x];
      const idx = (a >= T ? 8 : 0) | (b >= T ? 4 : 0) | (c >= T ? 2 : 0) | (d >= T ? 1 : 0);
      if (idx === 0 || idx === 15) continue;
      const top = 2 * (y * G + x), bottom = 2 * ((y + 1) * G + x), left = top + 1, right = 2 * (y * G + x + 1) + 1;
      switch (idx) {
        case 1: link(left, bottom); break;
        case 2: link(bottom, right); break;
        case 3: link(left, right); break;
        case 4: link(right, top); break;
        case 5: if ((a + b + c + d) / 4 >= T) { link(left, top); link(right, bottom); } else { link(left, bottom); link(right, top); } break;
        case 6: link(bottom, top); break;
        case 7: link(left, top); break;
        case 8: link(top, left); break;
        case 9: link(top, bottom); break;
        case 10: if ((a + b + c + d) / 4 >= T) { link(top, right); link(bottom, left); } else { link(top, left); link(bottom, right); } break;
        case 11: link(top, right); break;
        case 12: link(right, left); break;
        case 13: link(right, bottom); break;
        case 14: link(bottom, left); break;
      }
    }
  }
  const starts = keys.subarray(0, nk).sort();
  const loops = [];
  for (let i = 0; i < nk; i++) {
    const start = starts[i];
    if (next[start] < 0) continue;                 // walked already (marked -2) or never linked
    const pts = [];
    let k = start;
    while (k >= 0 && next[k] !== -2) {
      const e = k >> 1, x = e % G, y = (e - x) / G, X = x + x0, Y = y + y0;
      if (k & 1) { const p = F[y * G + x], q = F[(y + 1) * G + x]; pts.push(X, Y + (T - p) / (q - p)); }
      else { const p = F[y * G + x], q = F[y * G + x + 1]; pts.push(X + (T - p) / (q - p), Y); }
      const to = next[k];
      if (to === -1) break;                        // an open end (never at the grid's zero edge): stop there
      next[k] = -2;
      k = to;
    }
    if (pts.length >= 6) loops.push(pts);
  }
  for (let i = 0; i < nk; i++) next[starts[i]] = -1;  // the buffer back to empty for the next call
  if (linkBuf.length > 1 << 22) linkBuf = new Int32Array(0);   // a whole fine grid's (a DXF): not kept
  return loops;
}

// Marching squares: the closed contours of F >= T on a G x GY grid (G points a row), as point lists in
// grid units. Saddles are split by the cell's mean. Each crossing is keyed by its grid edge, so contours
// join exactly. The grid's edge must lie outside every contour (below T), or a contour stays open.
export function trace(F, G, GY, T) {
  // the whole grid, every row looked at: traceBox with no box (its links in a typed array, not a Map)
  const lo = new Int32Array(GY).fill(0), hi = new Int32Array(GY).fill(G - 1);
  return traceBox(F, G, GY, T, 0, 0, lo, hi);
}

// ---------------------------------------------------------------------------------------------
// Writers

export function svgPath(shapes) {
  const out = [];
  for (const s of shapes) {
    if (s.t === 'circle') out.push(`M${num(s.cx - s.r)} ${num(s.cy)}a${num(s.r)} ${num(s.r)} 0 1 1 ${num(2 * s.r)} 0a${num(s.r)} ${num(s.r)} 0 1 1 ${num(-2 * s.r)} 0z`);
    else if (s.t === 'rect') out.push(`M${num(s.x)} ${num(s.y)}h${num(s.w)}v${num(s.h)}h${num(-s.w)}z`);
    else if (s.t === 'rrect') {
      const { x, y, w, h, r } = s;
      out.push(`M${num(x + r)} ${num(y)}h${num(w - 2 * r)}a${num(r)} ${num(r)} 0 0 1 ${num(r)} ${num(r)}v${num(h - 2 * r)}a${num(r)} ${num(r)} 0 0 1 ${num(-r)} ${num(r)}h${num(-(w - 2 * r))}a${num(r)} ${num(r)} 0 0 1 ${num(-r)} ${num(-r)}v${num(-(h - 2 * r))}a${num(r)} ${num(r)} 0 0 1 ${num(r)} ${num(-r)}z`);
    } else {
      const p = s.pts;
      let d = `M${num(p[0])} ${num(p[1])}`;
      for (let i = 2; i < p.length; i += 2) d += `L${num(p[i])} ${num(p[i + 1])}`;
      out.push(d + 'z');
    }
  }
  return out.join('');
}

export function toSVG(sc, { px = 10, title = '' } = {}) {
  const H = sc.H || sc.W;
  const out = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${sc.W} ${H}" width="${sc.W * px}" height="${H * px}">`];
  if (title) out.push(`<title>${escapeXml(title)}</title>`);
  out.push(`<rect width="${sc.W}" height="${H}" fill="${sc.paper}"/>`);
  for (const l of sc.layers) out.push(`<path fill="${l.fill}"${l.rule === 'evenodd' ? ' fill-rule="evenodd"' : ''} d="${svgPath(l.shapes)}"/>`);
  out.push('</svg>');
  return out.join('');
}

// The scene as SVG, in the liquid look unless another is asked for (kept under its old name for callers).
export function heroSVG(code, cls, look, { border = 4, px = 10, title = '', solid = false, style = 'liquid', draft = false, screen = false } = {}) {
  return toSVG(scene(code, cls, look, { border, style, solid, draft, screen }), { px, title });
}

function escapeXml(s) {
  return String(s).replace(/[<>&"']/g, (ch) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[ch]));
}
