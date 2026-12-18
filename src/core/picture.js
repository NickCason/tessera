// A picture of your own instead of the mark: from its pixels, what each module should be and in what
// colour. Integer and plain arithmetic only, so the same pixels give the same code anywhere. (The page's
// canvas makes the pixels; two browsers may decode a JPEG a little differently. The built-in mark does
// not go through a canvas at all: see mark.js.)
//
// What it does with an image:
// - The background is the colour that fills at least three quarters of the image's edge (transparent
//   counts as white); otherwise it is white, so a square logo that runs to its edges is not mistaken
//   for its own background. Everything clearly different from it is the logo, so a
//   logo on white, on a colour or on black all work; on a dark background the logo's light parts are
//   drawn dark.
// - The logo's colours are found by hue (one per peak of its hue histogram, up to six), so shades and
//   anti-aliased tints of one colour are one colour, and each is darkened only as far as a phone needs
//   (luma 100 of 255; the brand blue and orange are 92 and 95). For "solid shapes", the light modules inside a shape are a
//   pale tint of the logo's own colour, not of the darkened one: a yellow stays yellow there.
// - Greys, black and white in the logo, and every dark module outside the logo, take the ink: the chosen ink or
//   black, never the logo's colour. The finder rings are ink; their centres take the logo's colours.
// - A dot smaller than a module is not lost: a module the logo covers in part, with no dark neighbour,
//   is drawn dark when it is the most covered of its neighbourhood.

import { priorities } from './mark.js';
import { ENGINE } from './engine.js';

const luma = (r, g, b) => Math.floor((2126 * r + 7152 * g + 722 * b + 5000) / 10000);   // 0..255
const hex = ([r, g, b]) => '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase();
const chroma = ([r, g, b]) => Math.max(r, g, b) - Math.min(r, g, b);
// Hue in degrees, 0-360 (plain arithmetic), for colours with some chroma.
function hue([r, g, b]) {
  const mx = Math.max(r, g, b), d = mx - Math.min(r, g, b);
  if (!d) return 0;
  let h = mx === r ? (g - b) / d : mx === g ? 2 + (b - r) / d : 4 + (r - g) / d;
  h *= 60;
  return h < 0 ? h + 360 : h;
}

const FOREGROUND = 56;          // RGB distance from the background beyond which a pixel is the logo
const GREY = 36;                // chroma below which a colour is grey (black, grey, white)
const MAX_LUMA = 100;           // the brightest a dark module may be

// Darken a colour, keeping its hue, until its luma is at most MAX_LUMA.
function darken(c) {
  let d = c.slice();
  for (let i = 0; i < 60 && luma(d[0], d[1], d[2]) > MAX_LUMA; i++) d = d.map((v) => Math.floor((v * 94) / 100));
  return d;
}

// The logo's colours by hue: a histogram of the hues of its coloured pixels in 10-degree bins, one colour
// per peak (peaks closer than 20 degrees are one; at most six, the biggest). A tint (a colour blended
// with white, as at an anti-aliased edge) keeps its hue, so it falls in with its colour; two different
// colours of the logo stay apart however their RGB values compare. Each colour is the commonest colour
// (to 4 bits a channel, averaged within that bin) of the pixels nearest its peak.
const BINS = 36;
const binOf = (c) => Math.min(BINS - 1, Math.floor(hue(c) / 10));
const binGap = (a, b) => { const d = Math.abs(a - b); return Math.min(d, BINS - d); };
function huePalette(colors) {
  const counts = new Array(BINS).fill(0);
  for (const c of colors) counts[binOf(c)]++;
  const least = Math.max(1, Math.round(colors.length * 0.01));
  let peaks = [];
  for (let b = 0; b < BINS; b++) {
    const l = counts[(b + BINS - 1) % BINS], r = counts[(b + 1) % BINS];
    if (counts[b] >= least && counts[b] >= l && counts[b] > r) peaks.push(b);
  }
  if (!peaks.length && colors.length) peaks = [counts.indexOf(Math.max(...counts))];
  peaks.sort((a, b) => counts[b] - counts[a] || a - b);
  const kept = [];
  for (const p of peaks) if (!kept.some((q) => binGap(p, q) < 2)) kept.push(p);
  const chosen = kept.slice(0, 6);
  // every bin belongs to its nearest chosen peak (a tie to the bigger)
  const owner = Array.from({ length: BINS }, (_, b) => {
    let best = 0;
    chosen.forEach((p, i) => { if (binGap(b, p) < binGap(b, chosen[best])) best = i; });
    return best;
  });
  const groups = chosen.map(() => new Map());
  const sizes = chosen.map(() => 0);
  for (const c of colors) {
    const g = owner[binOf(c)], key = (c[0] >> 4) * 256 + (c[1] >> 4) * 16 + (c[2] >> 4);
    const e = groups[g].get(key) || { n: 0, s: [0, 0, 0] };
    e.n++; e.s[0] += c[0]; e.s[1] += c[1]; e.s[2] += c[2];
    groups[g].set(key, e);
    sizes[g]++;
  }
  const palette = chosen.map((p, i) => {
    let top = null, topKey = -1;
    for (const [key, e] of groups[i]) if (!top || e.n > top.n || (e.n === top.n && key < topKey)) { top = e; topKey = key; }
    return { color: top.s.map((v) => Math.round(v / top.n)), count: sizes[i] };
  });
  return { palette, owner };
}

// pixels: { data: RGBA bytes, width, height } (transparency kept); ink: '#RRGGBB' for everything dark that
// is not the logo. Returns { look, baseFor(n), info }: a picture for code.js, like the mark.
// Chamfer distance (3 a step, 4 a diagonal; 3 = one pixel) from every pixel where on[] is set to the
// nearest pixel where it is not; pixels beyond the image's edge count as "not".
function chamfer(on, w, h) {
  const D = new Uint32Array(w * h);
  for (let i = 0; i < w * h; i++) D[i] = on[i] ? 1e9 : 0;
  const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : D[y * w + x]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (D[i]) D[i] = Math.min(D[i], at(x - 1, y) + 3, at(x, y - 1) + 3, at(x - 1, y - 1) + 4, at(x + 1, y - 1) + 4);
  }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
    const i = y * w + x;
    if (D[i]) D[i] = Math.min(D[i], at(x + 1, y) + 3, at(x, y + 1) + 3, at(x + 1, y + 1) + 4, at(x - 1, y + 1) + 4);
  }
  return D;
}
// A logo's typical stroke, in pixels: twice the median distance to the background along its ridges.
function strokeOf(fg, w, h) {
  const D = chamfer(fg, w, h), ridge = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, d = D[i];
    if (!d) continue;
    if ((x > 0 && D[i - 1] > d) || (x < w - 1 && D[i + 1] > d) || (y > 0 && D[i - w] > d) || (y < h - 1 && D[i + w] > d)) continue;
    ridge.push(d);
  }
  if (!ridge.length) return 0;
  ridge.sort((a, b) => a - b);
  return (2 * ridge[ridge.length >> 1]) / 3;
}

export function pictureFromPixels({ data, width, height }, { ink = '#002E5D', paper = '#FFFFFF', engine = ENGINE } = {}) {
  const N = width * height;
  // Every pixel flattened onto white.
  const rgb = new Uint8Array(N * 3);
  for (let i = 0; i < N; i++) {
    const A = data[4 * i + 3];
    for (let ch = 0; ch < 3; ch++) rgb[3 * i + ch] = Math.floor((data[4 * i + ch] * A + 255 * (255 - A) + 127) / 255);
  }
  // The background: the colour of a 2-pixel frame round the edge, if one colour fills most of it.
  const bins = new Map(), frame = [];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (x > 1 && y > 1 && x < width - 2 && y < height - 2) continue;
    const i = y * width + x, key = (rgb[3 * i] >> 4) * 256 + (rgb[3 * i + 1] >> 4) * 16 + (rgb[3 * i + 2] >> 4);
    bins.set(key, (bins.get(key) || 0) + 1);
    frame.push(i);
  }
  let topKey = -1, topCount = 0;
  for (const [k, c] of bins) if (c > topCount || (c === topCount && k < topKey)) { topKey = k; topCount = c; }
  let bg = [255, 255, 255];
  if (topCount * 4 >= frame.length * 3) {                     // a colour that fills at least 3/4 of the edge
    const s = [0, 0, 0];
    let n = 0;
    for (const i of frame) {
      const key = (rgb[3 * i] >> 4) * 256 + (rgb[3 * i + 1] >> 4) * 16 + (rgb[3 * i + 2] >> 4);
      if (key !== topKey) continue;
      s[0] += rgb[3 * i]; s[1] += rgb[3 * i + 1]; s[2] += rgb[3 * i + 2]; n++;
    }
    bg = s.map((v) => Math.round(v / n));
  }
  const inverted = luma(bg[0], bg[1], bg[2]) < 110;          // a logo on a dark background

  // The logo: every pixel clearly different from the background.
  const fg = new Uint8Array(N);
  const fgColors = [];
  for (let i = 0; i < N; i++) {
    const d0 = rgb[3 * i] - bg[0], d1 = rgb[3 * i + 1] - bg[1], d2 = rgb[3 * i + 2] - bg[2];
    if (d0 * d0 + d1 * d1 + d2 * d2 > FOREGROUND * FOREGROUND) { fg[i] = 1; fgColors.push([rgb[3 * i], rgb[3 * i + 1], rgb[3 * i + 2]]); }
  }
  const share = fgColors.length / N;

  // Its colours: one per hue, greys set aside for the ink, each darkened as far as reading needs.
  const coloured = fgColors.filter((c) => chroma(c) >= GREY);
  const hp = huePalette(coloured);
  const palette = hp.palette.map((p) => ({ ...p, ink: darken(p.color) }));
  const darkenedBy = palette.reduce((mx, p) => Math.max(mx, luma(...p.color) - luma(...p.ink)), 0);
  // Which palette entry a module colour belongs to: the one that owns its hue; greys are ink (0).
  const classOf = (c) => (chroma(c) < GREY || !palette.length ? 0 : hp.owner[binOf(c)] + 1);

  const colors = [null, ...palette.map((p) => hex(p.ink))];
  const tintBase = [null, ...palette.map((p) => hex(p.color))];
  const pupils = palette.length >= 2 ? [colors[1], colors[1], colors[2]] : palette.length === 1 ? [colors[1], colors[1], colors[1]] : [ink, ink, ink];
  const look = { colors, tintBase, ink, ring: ink, pupils, paper };
  if (engine >= 2 && fgColors.length) return engine2();

  const cache = new Map();
  function baseFor(n) {
    if (cache.has(n)) return cache.get(n);
    const dark = new Uint8Array(n * n), cls = new Uint8Array(n * n), cover = new Float64Array(n * n);
    const mean = new Array(n * n);
    for (let r = 0; r < n; r++) {
      const y0 = Math.floor((r * height) / n), y1 = Math.max(y0 + 1, Math.floor(((r + 1) * height) / n));
      for (let c = 0; c < n; c++) {
        const x0 = Math.floor((c * width) / n), x1 = Math.max(x0 + 1, Math.floor(((c + 1) * width) / n));
        let cells = 0, hits = 0, sr = 0, sg = 0, sb = 0;
        for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
          const i = y * width + x;
          cells++;
          if (fg[i]) { hits++; sr += rgb[3 * i]; sg += rgb[3 * i + 1]; sb += rgb[3 * i + 2]; }
        }
        const p = r * n + c;
        cover[p] = hits / cells;
        if (hits) mean[p] = [Math.round(sr / hits), Math.round(sg / hits), Math.round(sb / hits)];
        if (2 * hits >= cells) dark[p] = 1;
      }
    }
    // Small dots: the most covered module of a neighbourhood with no dark module, if covered at least 1/4.
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
      const p = r * n + c;
      if (dark[p] || cover[p] < 0.25) continue;
      let alone = true, top = true;
      for (let dr = -1; dr <= 1 && alone; dr++) for (let dc = -1; dc <= 1; dc++) {
        if (!dr && !dc) continue;
        const rr = r + dr, cc = c + dc;
        if (rr < 0 || rr >= n || cc < 0 || cc >= n) continue;
        const q = rr * n + cc;
        if (dark[q]) { alone = false; break; }
        if (cover[q] > cover[p] || (cover[q] === cover[p] && q < p)) top = false;
      }
      if (alone && top) dark[p] = 1;
    }
    for (let p = 0; p < n * n; p++) if (dark[p] && mean[p]) cls[p] = classOf(mean[p]);
    const t = { n, dark, cls, prio: priorities(n, dark) };
    cache.set(n, t);
    return t;
  }
  // How much of each module the logo covers when the whole image is placed, centred, in a box of the code
  // (fractions [x0, y0, x1, y1]), and which colour it is there: for a picture made of parts (compose.js).
  function coverIn(n, box) {
    const cover = new Float64Array(n * n), cls = new Uint8Array(n * n);
    const bw = (box[2] - box[0]) * n, bh = (box[3] - box[1]) * n, side = Math.min(bw, bh);
    const x0 = box[0] * n + (bw - side) / 2, y0 = box[1] * n + (bh - side) / 2;
    const k = width / side, perModule = k * k;
    for (let r = Math.max(0, Math.floor(y0)); r < Math.min(n, Math.ceil(y0 + side)); r++) {
      const py0 = Math.max(0, Math.floor((r - y0) * k)), py1 = Math.min(height, Math.floor((r + 1 - y0) * k));
      for (let c = Math.max(0, Math.floor(x0)); c < Math.min(n, Math.ceil(x0 + side)); c++) {
        const px0 = Math.max(0, Math.floor((c - x0) * k)), px1 = Math.min(width, Math.floor((c + 1 - x0) * k));
        let hits = 0, sr = 0, sg = 0, sb = 0;
        for (let y = py0; y < py1; y++) for (let x = px0; x < px1; x++) {
          const i = y * width + x;
          if (fg[i]) { hits++; sr += rgb[3 * i]; sg += rgb[3 * i + 1]; sb += rgb[3 * i + 2]; }
        }
        if (!hits) continue;
        const p = r * n + c;
        cover[p] = Math.min(1, hits / perModule);
        cls[p] = classOf([Math.round(sr / hits), Math.round(sg / hits), Math.round(sb / hits)]);
      }
    }
    return { cover, cls };
  }
  return { look, baseFor, coverIn, info: { share, inverted, darkenedBy, colours: palette.length, background: hex(bg) } };

  // Engine 2: the logo's own box, not the image's (its margins dropped); strokes too thin for the
  // modules thickened, to 1.4 modules, so a line stays a line; and a test of whether it reads at a size.
  function engine2() {
    let bx0 = width, by0 = height, bx1 = 0, by1 = 0;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (fg[y * width + x]) {
      if (x < bx0) bx0 = x; if (x >= bx1) bx1 = x + 1; if (y < by0) by0 = y; if (y >= by1) by1 = y + 1;
    }
    const cw = bx1 - bx0, ch = by1 - by0;
    const stroke = strokeOf(fg, width, height);
    const near = chamfer(Uint8Array.from(fg, (v) => 1 - v), width, height);   // background: how far to the logo
    // The logo in a box of the code (module units: x0, y0, size bw x bh), centred and whole: coverage and
    // mean colour of each module, strokes thickened at this scale.
    function cover(n, X0, Y0, bw, bh) {
      const s = Math.min(bw / cw, bh / ch);                 // modules a pixel
      const ox = X0 + (bw - cw * s) / 2, oy = Y0 + (bh - ch * s) / 2;
      const m = 1 / s;                                       // pixels a module
      const grow = stroke > 0 && stroke < 1.4 * m ? Math.min(0.6 * m, (1.4 * m - stroke) / 2) : 0;
      const reach = 3 * grow;
      const covered = new Float64Array(n * n), mean = new Array(n * n);
      for (let r = Math.max(0, Math.floor(oy)); r < Math.min(n, Math.ceil(oy + ch * s)); r++) {
        const py0 = by0 + Math.max(0, Math.floor((r - oy) * m)), py1 = by0 + Math.min(ch, Math.floor((r + 1 - oy) * m));
        for (let c = Math.max(0, Math.floor(ox)); c < Math.min(n, Math.ceil(ox + cw * s)); c++) {
          const px0 = bx0 + Math.max(0, Math.floor((c - ox) * m)), px1 = bx0 + Math.min(cw, Math.floor((c + 1 - ox) * m));
          let cells = 0, hits = 0, own = 0, sr = 0, sg = 0, sb = 0;
          for (let y = py0; y < Math.max(py1, py0 + 1); y++) for (let x = px0; x < Math.max(px1, px0 + 1); x++) {
            const i = y * width + x;
            cells++;
            if (fg[i]) { hits++; own++; sr += rgb[3 * i]; sg += rgb[3 * i + 1]; sb += rgb[3 * i + 2]; }
            else if (reach && near[i] <= reach) hits++;
          }
          const p = r * n + c;
          covered[p] = hits / cells;
          if (own) mean[p] = [Math.round(sr / own), Math.round(sg / own), Math.round(sb / own)];
        }
      }
      return { covered, mean };
    }
    // a module the logo reaches only by thickening takes its neighbours' colour
    function classes(n, dark, mean) {
      const cls = new Uint8Array(n * n);
      for (let p = 0; p < n * n; p++) if (dark[p] && mean[p]) cls[p] = classOf(mean[p]);
      for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
        const p = r * n + c;
        if (!dark[p] || mean[p]) continue;
        const tally = new Map();
        for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
          const rr = r + dr, cc = c + dc;
          if ((dr || dc) && rr >= 0 && cc >= 0 && rr < n && cc < n && mean[rr * n + cc]) { const k = classOf(mean[rr * n + cc]); tally.set(k, (tally.get(k) || 0) + 1); }
        }
        let best = 0, top = 0;
        for (const [k, v] of tally) if (v > top || (v === top && k < best)) { best = k; top = v; }
        cls[p] = best;
      }
      return cls;
    }
    const cache2 = new Map();
    function baseFor(n) {
      if (cache2.has(n)) return cache2.get(n);
      const { covered, mean } = cover(n, 0, 0, n, n);
      const dark = Uint8Array.from(covered, (v) => (v >= 0.5 ? 1 : 0));
      const t = { n, dark, cls: classes(n, dark, mean), prio: priorities(n, dark) };
      cache2.set(n, t);
      return t;
    }
    function coverIn(n, box) {
      const { covered, mean } = cover(n, box[0] * n, box[1] * n, (box[2] - box[0]) * n, (box[3] - box[1]) * n);
      const cls = new Uint8Array(n * n);
      for (let p = 0; p < n * n; p++) if (covered[p] && mean[p]) cls[p] = classOf(mean[p]);
      return { cover: covered, cls };
    }
    // Reads at this size: its shorter side at least `side` modules and its strokes at least 0.8 of one
    // (thickening takes them the rest of the way).
    const readsAt = (s, side) => Math.min(cw, ch) * s >= side && (!stroke || stroke * s >= 0.8);
    const legible = (n) => readsAt(n / Math.max(cw, ch), 16);
    const legibleIn = (n, box) => readsAt(Math.min(((box[2] - box[0]) * n) / cw, ((box[3] - box[1]) * n) / ch), 12);
    return { look, baseFor, coverIn, legible, legibleIn, aspect: cw / ch, stroke,
      info: { share, inverted, darkenedBy, colours: palette.length, background: hex(bg) } };
  }
}
