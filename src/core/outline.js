// Outlines for engraving and cutting: everything the scene draws dark, as closed polygons (outer edges
// and the holes inside them, to be filled even-odd), and those polygons as a DXF file.
//
// A scene overlaps shapes freely (a liquid module is a disc with a bridge to each neighbour; a frame's
// caption is knocked out of its band). An engraver fills each closed outline it is given, so overlaps
// must become one outline. The scene is painted onto a fine grid, S cells a module, layer over layer as
// it is drawn (tints left out: they are light; knockouts clear what is under them), and the painted
// area is traced with marching squares. Plain arithmetic only: the same scene gives the same file.
import { trace } from './render.js';

const PAD = 2;                                  // empty cells round the grid, so every contour closes

// A quarter circle's points by the rational parametrisation, t = 0..1 in q steps:
// (1 - t², 2t) / (1 + t²) is exactly on the unit circle, with no sine or cosine, so the file is the
// same on every computer.
const quarters = new Map();
function quarter(q) {
  if (!quarters.has(q)) {
    const pts = [];
    for (let i = 0; i <= q; i++) { const t = i / q, d = 1 + t * t; pts.push([(1 - t * t) / d, (2 * t) / d]); }
    quarters.set(q, pts);
  }
  return quarters.get(q);
}
// Quarter k (0: right to bottom, 1: bottom to left, 2: left to top, 3: top to right; y runs down, so
// each turns clockwise on the page) of a circle about (cx, cy), skipping its last point if `open`.
function arc(out, cx, cy, r, k, q, open = false) {
  const pts = quarter(q), n = open ? q : q + 1;
  for (let i = 0; i < n; i++) {
    const [c, s] = pts[i];
    const [dx, dy] = k === 0 ? [c, s] : k === 1 ? [-s, c] : k === 2 ? [-c, -s] : [s, -c];
    out.push(cx + r * dx, cy + r * dy);
  }
}

// A shape as a polygon, clockwise on the page like the scene's own (q segments a quarter circle).
function polygon(s, q) {
  if (s.t === 'poly') return s.pts;
  if (s.t === 'rect') return [s.x, s.y, s.x + s.w, s.y, s.x + s.w, s.y + s.h, s.x, s.y + s.h];
  const out = [];
  if (s.t === 'circle') { for (let k = 0; k < 4; k++) arc(out, s.cx, s.cy, s.r, k, q, true); return out; }
  const { x, y, w, h, r } = s;                          // rrect: corners from the top right, clockwise
  arc(out, x + w - r, y + r, r, 3, q);
  arc(out, x + w - r, y + h - r, r, 0, q);
  arc(out, x + r, y + h - r, r, 1, q);
  arc(out, x + r, y + r, r, 2, q);
  return out;
}

// Fill the cells whose centres a layer covers (nonzero or even-odd), calling paint(index).
function fillLayer(polys, rule, S, GX, GY, paint, pad = PAD) {
  const rows = new Map();                               // row -> [x, direction, x, direction, ...]
  for (const p of polys) {
    const n = p.length / 2;
    for (let i = 0; i < n; i++) {
      const x0 = (p[2 * i] * S) + pad, y0 = (p[2 * i + 1] * S) + pad;
      const j = (i + 1) % n;
      const x1 = (p[2 * j] * S) + pad, y1 = (p[2 * j + 1] * S) + pad;
      if (y0 === y1) continue;
      const dir = y1 > y0 ? 1 : -1;
      const ya = Math.min(y0, y1), yb = Math.max(y0, y1);
      // cell centres at row + 0.5 within [ya, yb)
      for (let row = Math.max(0, Math.ceil(ya - 0.5)); row < GY && row + 0.5 < yb; row++) {
        const yc = row + 0.5;
        const x = x0 + ((yc - y0) * (x1 - x0)) / (y1 - y0);
        let list = rows.get(row);
        if (!list) rows.set(row, (list = []));
        list.push(x, dir);
      }
    }
  }
  for (const [row, list] of rows) {
    const idx = [];
    for (let i = 0; i < list.length; i += 2) idx.push(i);
    idx.sort((a, b) => list[a] - list[b] || list[a + 1] - list[b + 1]);
    let wind = 0;
    for (let m = 0; m < idx.length; m++) {
      wind += list[idx[m] + 1];                         // the winding of the span after this crossing
      const inside = rule === 'evenodd' ? (wind & 1) !== 0 : wind !== 0;
      if (!inside || m + 1 >= idx.length) continue;
      const xa = list[idx[m]], xb = list[idx[m + 1]];
      for (let col = Math.max(0, Math.ceil(xa - 0.5)); col < GX && col + 0.5 < xb; col++) paint(row * GX + col);
    }
  }
}

// Perpendicular distance from (px, py) to the line through a and b.
function dist(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy);
  return L === 0 ? Math.hypot(px - ax, py - ay) : Math.abs(dy * px - dx * py + bx * ay - by * ax) / L;
}
// Ramer-Douglas-Peucker on an open run of points [x, y, ...]; keeps both ends.
function rdp(pts, eps) {
  const n = pts.length / 2;
  if (n < 3) return pts.slice();
  const keep = new Uint8Array(n); keep[0] = keep[n - 1] = 1;
  const stack = [[0, n - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let far = -1, dmax = eps;
    for (let i = a + 1; i < b; i++) {
      const d = dist(pts[2 * i], pts[2 * i + 1], pts[2 * a], pts[2 * a + 1], pts[2 * b], pts[2 * b + 1]);
      if (d > dmax) { dmax = d; far = i; }
    }
    if (far >= 0) { keep[far] = 1; stack.push([a, far], [far, b]); }
  }
  const out = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(pts[2 * i], pts[2 * i + 1]);
  return out;
}
// A closed loop simplified: split at its first point and the point furthest from it.
function simplifyLoop(pts, eps) {
  const n = pts.length / 2;
  if (n <= 4) return pts;
  let far = 0, dmax = -1;
  for (let i = 1; i < n; i++) { const d = Math.hypot(pts[2 * i] - pts[0], pts[2 * i + 1] - pts[1]); if (d > dmax) { dmax = d; far = i; } }
  const a = rdp(pts.slice(0, 2 * far + 2), eps);
  const b = rdp([...pts.slice(2 * far), pts[0], pts[1]], eps);
  return [...a.slice(0, -2), ...b.slice(0, -2)];
}

// Every dark cell within n cells of a light one turned light: the dark parts drawn n cells smaller all
// round (chamfer distance, 3 a step and 4 a diagonal, so the shrink is nearly round at corners).
function erode(dark, GX, GY, n) {
  const D = new Uint32Array(GX * GY);
  for (let i = 0; i < D.length; i++) D[i] = dark[i] ? 1e9 : 0;
  const at = (x, y) => (x < 0 || y < 0 || x >= GX || y >= GY ? 0 : D[y * GX + x]);
  for (let y = 0; y < GY; y++) for (let x = 0; x < GX; x++) {
    const i = y * GX + x;
    if (D[i]) D[i] = Math.min(D[i], at(x - 1, y) + 3, at(x, y - 1) + 3, at(x - 1, y - 1) + 4, at(x + 1, y - 1) + 4);
  }
  for (let y = GY - 1; y >= 0; y--) for (let x = GX - 1; x >= 0; x--) {
    const i = y * GX + x;
    if (D[i]) D[i] = Math.min(D[i], at(x + 1, y) + 3, at(x, y + 1) + 3, at(x + 1, y + 1) + 4, at(x - 1, y + 1) + 4);
  }
  for (let i = 0; i < D.length; i++) if (dark[i] && D[i] <= 3 * n) dark[i] = 0;
}

// The scene painted onto a grid of S cells a module (pad empty cells round it), layer over layer as it is
// drawn: 1 in each cell whose centre something dark covers. Tints are left out (they are light), as is a
// photo's screen of dots (too small to cut), and knockouts, and shapes in the paper's colour, clear what is under them.
function paint(sc, S, pad, Kind = Uint8Array) {
  const H = sc.H || sc.W, GX = sc.W * S + 2 * pad, GY = H * S + 2 * pad;
  const dark = new Kind(GX * GY), q = Math.max(4, Math.ceil(S / 2));
  for (const l of sc.layers) {
    if (l.role === 'tint' || l.role === 'screen') continue;
    const v = l.role === 'knockout' || l.fill === sc.paper ? 0 : 1;
    fillLayer(l.shapes.map((s) => polygon(s, q)), l.rule, S, GX, GY, (i) => { dark[i] = v; }, pad);
  }
  return { dark, GX, GY };
}

// The scene as dots, k to a module: { bits, w, h }, 1 where a dot is printed. Every dark part is one ink,
// whatever its colour on screen, so a light logo colour prints as surely as black does.
export function dotsOf(sc, k) {
  const { dark, GX, GY } = paint(sc, k, 0);
  return { bits: dark, w: GX, h: GY };
}

// The dark parts of a scene as closed polygons in module units [x, y, ...], to be filled even-odd.
// S: cells a module (20: a 0.5 mm module is traced to within about 0.01 mm). shrink: how much smaller
// to draw them all round, in modules (half a laser's kerf, so what it engraves comes out true).
export function outlines(sc, { S = 20, shrink = 0 } = {}) {
  const { dark, GX, GY } = paint(sc, S, PAD, Float32Array);
  if (shrink > 0) erode(dark, GX, GY, Math.round(shrink * S));
  // contours at cell centres, back to module units, straight runs merged
  return trace(dark, GX, GY, 0.5).map((loop) => {
    const pts = loop.map((v, i) => (v + 0.5 - PAD) / S);
    return simplifyLoop(pts, 0.3 / S);
  }).filter((p) => p.length >= 6);
}

// The outlines as an AutoCAD R12 DXF (the form every laser and engraving program reads): one layer,
// closed polylines in millimetres, y up. widthMm: the label's width.
export function toDXF(polys, { W, H = W, widthMm, layer = 'QR' }) {
  const k = widthMm / W;
  const n = (v) => (Math.round(v * 10000) / 10000).toString();
  const out = ['0', 'SECTION', '2', 'HEADER', '9', '$ACADVER', '1', 'AC1009', '9', '$INSUNITS', '70', '4',
    '9', '$MEASUREMENT', '70', '1',
    '9', '$EXTMIN', '10', '0', '20', '0', '30', '0', '9', '$EXTMAX', '10', n(W * k), '20', n(H * k), '30', '0',
    '0', 'ENDSEC',
    '0', 'SECTION', '2', 'TABLES',
    '0', 'TABLE', '2', 'LTYPE', '70', '1',
    '0', 'LTYPE', '2', 'CONTINUOUS', '70', '0', '3', 'Solid line', '72', '65', '73', '0', '40', '0.0', '0', 'ENDTAB',
    '0', 'TABLE', '2', 'LAYER', '70', '1',
    '0', 'LAYER', '2', layer, '70', '0', '62', '7', '6', 'CONTINUOUS', '0', 'ENDTAB', '0', 'ENDSEC',
    '0', 'SECTION', '2', 'ENTITIES'];
  for (const p of polys) {
    out.push('0', 'POLYLINE', '8', layer, '66', '1', '70', '1', '10', '0', '20', '0', '30', '0');
    for (let i = 0; i < p.length; i += 2) out.push('0', 'VERTEX', '8', layer, '10', n(p[i] * k), '20', n((H - p[i + 1]) * k), '30', '0');
    out.push('0', 'SEQEND', '8', layer);
  }
  out.push('0', 'ENDSEC', '0', 'EOF');
  return out.join('\r\n') + '\r\n';
}
