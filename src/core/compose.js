// Pictures made of parts: the mark, words set in Montserrat ExtraBold, an image of your own, each placed
// in a box of the code. Words, "Mark and words" and "Mark and your image" are built here; the mark on its
// own still comes from mark.js, unchanged, so the codes it gave keep their exact bits.
//
// Shapes (the mark's paths, the font's outlines) are filled by one scanline rasteriser with the nonzero
// rule, so a letter's counter stays open and overlapping outlines fill once. Plain arithmetic only: the
// same words give the same code in every browser.

import { FONT } from './glyphs.js';
import { ENGINE } from './engine.js';
import { SHAPES, markBox, priorities, MAIN, ACCENT } from './mark.js';
import { layout, ECL } from './qart.js';

// ---------------------------------------------------------------------------------------------
// Words: lines of text as polygons, in font units with y down, and the block's size.

export function setText(lines) {
  const { meta, glyphs } = FONT;
  const lineGap = Math.round(meta.cap * 0.28);
  const shapes = [];
  let width = 0;
  lines.forEach((line, i) => {
    let x = 0;
    const base = meta.cap + i * (meta.cap + lineGap);          // baseline of this line, y down
    const contours = [];
    for (const ch of line) {
      const g = glyphs[ch] || glyphs['?'];
      for (const p of g.p) {
        const poly = [];
        for (let k = 0; k < p.length; k += 2) poly.push([x + p[k], base - p[k + 1]]);
        contours.push(poly);
      }
      x += g.a;
    }
    shapes.push({ contours, width: x });
    width = Math.max(width, x);
  });
  const height = lines.length * meta.cap + (lines.length - 1) * lineGap;
  // centre each line in the block
  for (const s of shapes) {
    const dx = (width - s.width) / 2;
    if (dx) for (const c of s.contours) for (const pt of c) pt[0] += dx;
  }
  return { contours: shapes.flatMap((s) => s.contours), width, height };
}

// Split typed words into at most three lines: on a typed line break or " / ", else as typed.
export function wordLines(text) {
  return String(text).split(/\r?\n|\s+\/\s+/).map((s) => s.trim()).filter(Boolean).slice(0, 3);
}

// Engine 2: words typed on one line go on two or three, broken at spaces, when one line does not read
// at the starting size n (box: fractions [x0, y0, x1, y1]): the fewest lines that read there, or if none
// does, the arrangement that sets them biggest. Lines typed by hand are kept as typed.
export function bestLines(text, box, n) {
  const typed = wordLines(text);
  if (typed.length !== 1) return typed;
  const words = typed[0].split(/\s+/);
  if (words.length < 2 || letterModules(typed, box, n) >= LETTERS_MIN) return typed;
  const options = [[], []];
  for (let i = 1; i < words.length; i++) options[0].push([words.slice(0, i).join(' '), words.slice(i).join(' ')]);
  for (let i = 1; i < words.length - 1; i++) for (let j = i + 1; j < words.length; j++)
    options[1].push([words.slice(0, i).join(' '), words.slice(i, j).join(' '), words.slice(j).join(' ')]);
  let biggest = typed, size = letterModules(typed, box, n);
  for (const group of options) {
    let best = null, bestSize = 0;
    for (const lines of group) {
      const k = letterModules(lines, box, n);
      if (k > bestSize * 1.0001) { best = lines; bestSize = k; }
      if (k > size * 1.0001) { biggest = lines; size = k; }
    }
    if (best && bestSize >= LETTERS_MIN) return best;
  }
  return biggest;
}
// The size each layout's words are first tried at: its starting density (49 modules; 57 with the mark).
const START = { words: 49, markwords: 57 };

// How tall the smallest letters of these lines come out, in modules, in a box of an n x n code: the
// capitals' height, or the lowercase height when there is lowercase (it is about three quarters of it).
export function letterModules(lines, box, n) {
  const s = setText(lines);
  const k = Math.min(((box[2] - box[0]) * n) / s.width, ((box[3] - box[1]) * n) / s.height);
  return k * (/[a-z]/.test(lines.join('')) ? FONT.meta.x : FONT.meta.cap);
}

// ---------------------------------------------------------------------------------------------
// The rasteriser: shapes (each a set of contours, nonzero rule) into per-module sample counts.

const Q = 12;                     // samples per module, each way

// contours in source units; place maps source to module units: mx = x * s + tx, my = y * s + ty.
// Adds Q-per-module sample counts for every sample inside the shape to counts (Uint16Array n*n).
function fillShape(n, contours, place, counts) {
  const { s, tx, ty } = place;
  const N = n * Q;
  // source y of each sample row's centre, and the rows the shape can touch
  let y0 = Infinity, y1 = -Infinity;
  for (const c of contours) for (const [, y] of c) { if (y < y0) y0 = y; if (y > y1) y1 = y; }
  const r0 = Math.max(0, Math.floor((y0 * s + ty) * Q)), r1 = Math.min(N - 1, Math.ceil((y1 * s + ty) * Q));
  const xs = [];
  for (let sy = r0; sy <= r1; sy++) {
    const Y = ((sy + 0.5) / Q - ty) / s;
    xs.length = 0;
    for (const c of contours) {
      for (let k = 0; k < c.length; k++) {
        const [xa, ya] = c[k], [xb, yb] = c[(k + 1) % c.length];
        if ((ya <= Y && Y < yb) || (yb <= Y && Y < ya)) xs.push([xa + ((Y - ya) * (xb - xa)) / (yb - ya), ya < yb ? 1 : -1]);
      }
    }
    xs.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    let wind = 0;
    for (let k = 0; k < xs.length; k++) {
      const before = wind;
      wind += xs[k][1];
      if (before === 0 && wind !== 0) {
        // a span starts here; find where the winding returns to zero
        let j = k + 1, w = wind;
        for (; j < xs.length; j++) { w += xs[j][1]; if (w === 0) break; }
        if (j >= xs.length) break;
        const a = Math.max(0, Math.ceil((xs[k][0] * s + tx) * Q - 0.5)), b = Math.min(N, Math.ceil((xs[j][0] * s + tx) * Q - 0.5));
        const rowBase = Math.floor(sy / Q) * n;
        for (let sx = a; sx < b; sx++) counts[rowBase + Math.floor(sx / Q)]++;
        wind = 0;
        k = j;
      }
    }
  }
}

// Fit a w x h source into a box (fractions of the code, [x0, y0, x1, y1]), whole and centred.
function fit(n, w, h, box) {
  const bw = (box[2] - box[0]) * n, bh = (box[3] - box[1]) * n;
  const s = Math.min(bw / w, bh / h);
  return { s, tx: box[0] * n + (bw - w * s) / 2, ty: box[1] * n + (bh - h * s) / 2 };
}

// Engine 3: words kept off the modules the code keeps for itself (its alignment squares and timing rows sit
// on the middle row from 45 modules up, right where centred words fall). The block moves up or down within its
// box, half a module at a time: the place where the fewest of the letters' modules fall on those, each
// module away from the middle counting a little against it, so a word only moves when it clears letters.
function placeClear(n, set, box) {
  const base = fit(n, set.width, set.height, box);
  const v = (n - 17) / 4;
  if (!Number.isInteger(v) || v < 2 || v > 40) return base;
  const fn = layout(v, ECL.L).isFn;
  const slack = ((box[3] - box[1]) * n - set.height * base.s) / 2;   // modules free above and below the words
  const counts = new Uint16Array(n * n);
  let best = base, bestScore = Infinity;
  for (let off = 0; off <= slack + 1e-9; off += 0.5) {
    for (const sign of off ? [-1, 1] : [1]) {
      const place = { s: base.s, tx: base.tx, ty: base.ty + sign * off };
      counts.fill(0);
      fillShape(n, set.contours, place, counts);
      let hit = 0;
      for (let p = 0; p < n * n; p++) if (fn[p] && 2 * counts[p] >= Q * Q) hit++;
      const score = hit + 0.6 * off;
      if (score < bestScore - 1e-9) { bestScore = score; best = place; }
    }
  }
  return best;
}

// ---------------------------------------------------------------------------------------------
// Compositions

// The boxes each layout gives its parts, as fractions of the code (the finders take the corners).
export const LAYOUTS = {
  words: { text: [0.04, 0.06, 0.96, 0.94] },
  markwords: { mark: [0.2, 0.03, 0.8, 0.6], text: [0.17, 0.63, 0.97, 0.96] },
  cobrand: { mark: [0.03, 0.21, 0.48, 0.79], image: [0.52, 0.21, 0.97, 0.79] },
};
// Engine 2: your image gets the larger share, the mark beside it as a badge; a wide image (half as tall
// again as it is wide, or more) goes under the mark, across the code.
export const COBRAND2 = {
  wide: { mark: [0.32, 0.04, 0.68, 0.40], image: [0.05, 0.45, 0.95, 0.95] },
  square: { mark: [0.05, 0.33, 0.37, 0.67], image: [0.40, 0.08, 0.96, 0.92] },
};
export const LETTERS_MIN = 6;                  // modules: the smallest letters a phone-sized eye reads

// kind: 'words' | 'markwords' | 'cobrand'. text: what to write; textColor: '#RRGGBB' or the ink;
// image: a picture from pictureFromPixels (for cobrand); look: the mark's look (its colours and ink).
export function composePicture(kind, { text = '', textColor, image = null, markLook, engine = ENGINE }) {
  const layout = kind === 'cobrand' && engine >= 2 ? COBRAND2[image && image.aspect >= 1.5 ? 'wide' : 'square'] : LAYOUTS[kind];
  const lines = layout.text ? (engine >= 2 ? bestLines(text, layout.text, START[kind]) : wordLines(text)) : [];
  const set = lines.length ? setText(lines) : null;
  // the palette: the mark's two colours, then the image's, then the words' colour if it is not the ink
  const colors = [null], tintBase = [null];
  const markCls = {};
  if (layout.mark) {
    markCls[MAIN] = colors.push(markLook.colors[MAIN]) - 1; tintBase.push(markLook.colors[MAIN]);
    markCls[ACCENT] = colors.push(markLook.colors[ACCENT]) - 1; tintBase.push(markLook.colors[ACCENT]);
  }
  let imageOffset = 0;
  if (layout.image && image) {
    imageOffset = colors.length - 1;
    image.look.colors.slice(1).forEach((c, i) => { colors.push(c); tintBase.push(image.look.tintBase[i + 1]); });
  }
  const ink = markLook.ink;
  const textCls = !set || !textColor || textColor === ink ? 0 : colors.push(textColor) - 1;
  if (textCls) tintBase.push(textColor);
  const accent = textCls ? colors[textCls] : ink;
  const pupils = layout.mark ? markLook.pupils.slice()
    : layout.image && image ? image.look.pupils.slice() : [accent, accent, accent];
  const look = { colors, tintBase, ink, ring: markLook.ring, pupils, paper: markLook.paper };

  const cache = new Map();
  function baseFor(n) {
    if (cache.has(n)) return cache.get(n);
    const K = colors.length;                               // class 0 is the ink
    const counts = Array.from({ length: K }, () => new Uint16Array(n * n));
    if (layout.mark) {
      const box = markBox(SHAPES), place = fit(n, box.side, box.side, layout.mark);
      const at = { s: place.s, tx: place.tx - box.x * place.s, ty: place.ty - box.y * place.s };
      for (const sh of SHAPES) fillShape(n, sh.polys, at, counts[markCls[sh.cls]]);
    }
    if (set) fillShape(n, set.contours, engine >= 3 ? placeClear(n, set, layout.text) : fit(n, set.width, set.height, layout.text), counts[textCls]);
    if (layout.image && image) {
      const cov = image.coverIn(n, layout.image);
      for (let p = 0; p < n * n; p++) if (cov.cover[p]) counts[cov.cls[p] ? imageOffset + cov.cls[p] : 0][p] += Math.round(cov.cover[p] * Q * Q);
    }
    const dark = new Uint8Array(n * n), cls = new Uint8Array(n * n);
    for (let p = 0; p < n * n; p++) {
      let total = 0, best = 0, bestK = 0;
      for (let k = 0; k < K; k++) { total += counts[k][p]; if (counts[k][p] > best) { best = counts[k][p]; bestK = k; } }
      if (2 * total >= Q * Q) { dark[p] = 1; cls[p] = bestK; }
    }
    const t = { n, dark, cls, prio: priorities(n, dark) };
    cache.set(n, t);
    return t;
  }
  // Engine 2: whether the picture reads at n x n: the words' smallest letters tall enough, the image's
  // own test in its box. The automatic density goes up until it does.
  const legible = engine >= 2 ? (n) => (!set || letterModules(lines, layout.text, n) >= LETTERS_MIN)
    && (!(layout.image && image && image.legibleIn) || image.legibleIn(n, layout.image)) : null;
  // two parts need room: start the automatic density at 57 modules (version 10) for them
  return { look, baseFor, legible, minVersion: kind === 'words' ? 0 : 10, info: { kind, lines } };
}
