// Drawing a code. One scene (a display list of filled shapes in module units) feeds every output: SVG,
// PDF, DXF and the canvas. Styles:
// - liquid  each dark module a disc, joined to its dark right and lower
//           neighbours by bridges; rounded finders with round centres
// - molten  the modules melt into each other: metaball fields, one per colour, traced by marching squares
// - circuit pads and traces, like a circuit board; chamfered finders
// - dots    separate round dots
// - squares classic square modules (for engraving and label printers)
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
// role: tint, module, finder, or a frame's band and knockout) with shapes
// { t: 'circle', cx, cy, r } | { t: 'rect', x, y, w, h } | { t: 'rrect', x, y, w, h, r } | { t: 'poly', pts }.
export function scene(code, cls, look, { border = 4, style = 'liquid', solid = false, draft = false } = {}) {
  const n = code.size, W = n + 2 * border;
  const at = (r, c) => r >= 0 && c >= 0 && r < n && c < n && code.modules[r * n + c] === 1 && !isFinder(n, r, c);
  const layers = [];
  // A photo's light modules: each in a pale tint of the photo's colour there (look.light, one per colour
  // class), so the picture keeps its colours where the code is light. The finders and their separators stay
  // white. Every tint is light enough (luma 205 or more) to read as a light module.
  if (look.light) {
    const zone = (r, c) => (r < 8 && c < 8) || (r < 8 && c >= n - 8) || (r >= n - 8 && c < 8);
    const by = new Map();
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
      const p = r * n + c, f = look.light[cls[p]];
      if (code.modules[p] || !f || zone(r, c)) continue;
      if (!by.has(f)) by.set(f, []);
      by.get(f).push({ t: 'rect', x: border + c, y: border + r, w: 1, h: 1 });
    }
    for (const [fill, shapes] of by) layers.push({ fill, rule: 'nonzero', shapes, role: 'tint' });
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
  else {
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
      if (!at(r, c)) continue;
      const k = cls[r * n + c], x = border + c, y = border + r;
      if (style === 'squares') {
        // one rectangle per run along the row
        if (at(r, c - 1) && cls[r * n + c - 1] === k) continue;
        let len = 1;
        while (at(r, c + len) && cls[r * n + c + len] === k) len++;
        add(k, { t: 'rect', x, y, w: len, h: 1 });
      } else if (style === 'dots') {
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
  const M = 1, G = (n + 2 * M) * S + 1;
  const classes = new Set();
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (at(r, c)) classes.add(cls[r * n + c]);
  const reach = Math.ceil(R * S);
  for (const k of [...classes].sort((a, b) => a - b)) {
    const F = new Float64Array(G * G);
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
      if (!at(r, c) || cls[r * n + c] !== k) continue;
      const cx = (c + 0.5 + M) * S, cy = (r + 0.5 + M) * S;
      for (let gy = Math.max(0, Math.ceil(cy - reach)); gy <= Math.min(G - 1, Math.floor(cy + reach)); gy++) {
        for (let gx = Math.max(0, Math.ceil(cx - reach)); gx <= Math.min(G - 1, Math.floor(cx + reach)); gx++) {
          const dx = (gx - cx) / S, dy = (gy - cy) / S, q = 1 - (dx * dx + dy * dy) / (R * R);
          if (q > 0) F[gy * G + gx] += q * q;
        }
      }
    }
    for (const pts of trace(F, G, G, T)) per[k].push({ t: 'poly', pts: pts.map((v) => border + v / S - M) });
  }
}

// Marching squares: the closed contours of F >= T on a G x GY grid (G points a row), as point lists in
// grid units. Saddles are split by the cell's mean. Each crossing is keyed by its grid edge, so contours
// join exactly. The grid's edge must lie outside every contour (below T), or a contour stays open.
export function trace(F, G, GY, T) {
  const v = (x, y) => F[y * G + x];
  const point = (key) => {
    // key: horizontal edge (x,y)-(x+1,y) is 2*(y*G+x); vertical edge (x,y)-(x,y+1) is 2*(y*G+x)+1
    const e = key >> 1, x = e % G, y = (e - x) / G;
    if (key & 1) { const a = v(x, y), b = v(x, y + 1); return [x, y + (T - a) / (b - a)]; }
    const a = v(x, y), b = v(x + 1, y); return [x + (T - a) / (b - a), y];
  };
  const next = new Map();                          // edge key -> the next edge key along a contour
  const link = (a, b) => next.set(a, b);
  for (let y = 0; y < GY - 1; y++) {
    for (let x = 0; x < G - 1; x++) {
      const tl = v(x, y) >= T, tr = v(x + 1, y) >= T, br = v(x + 1, y + 1) >= T, bl = v(x, y + 1) >= T;
      const idx = (tl ? 8 : 0) | (tr ? 4 : 0) | (br ? 2 : 0) | (bl ? 1 : 0);
      if (idx === 0 || idx === 15) continue;
      const top = 2 * (y * G + x), bottom = 2 * ((y + 1) * G + x), left = 2 * (y * G + x) + 1, right = 2 * (y * G + x + 1) + 1;
      const mid = () => (v(x, y) + v(x + 1, y) + v(x + 1, y + 1) + v(x, y + 1)) / 4 >= T;
      switch (idx) {
        case 1: link(left, bottom); break;
        case 2: link(bottom, right); break;
        case 3: link(left, right); break;
        case 4: link(right, top); break;
        case 5: if (mid()) { link(left, top); link(right, bottom); } else { link(left, bottom); link(right, top); } break;
        case 6: link(bottom, top); break;
        case 7: link(left, top); break;
        case 8: link(top, left); break;
        case 9: link(top, bottom); break;
        case 10: if (mid()) { link(top, right); link(bottom, left); } else { link(top, left); link(bottom, right); } break;
        case 11: link(top, right); break;
        case 12: link(right, left); break;
        case 13: link(right, bottom); break;
        case 14: link(bottom, left); break;
      }
    }
  }
  const loops = [];
  const seen = new Set();
  for (const start of [...next.keys()].sort((a, b) => a - b)) {
    if (seen.has(start)) continue;
    const pts = [];
    let k = start;
    while (k !== undefined && !seen.has(k)) { seen.add(k); const [px, py] = point(k); pts.push(px, py); k = next.get(k); }
    if (pts.length >= 6) loops.push(pts);
  }
  return loops;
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
export function heroSVG(code, cls, look, { border = 4, px = 10, title = '', solid = false, style = 'liquid', draft = false } = {}) {
  return toSVG(scene(code, cls, look, { border, style, solid, draft }), { px, title });
}

function escapeXml(s) {
  return String(s).replace(/[<>&"']/g, (ch) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[ch]));
}
