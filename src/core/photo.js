// A photo as the code's picture, drawn by the code's own modules (never on top of them). From the photo's
// pixels (a square the page has cropped), at each size n:
//   1 each module is the mean of the patch of photo it covers (fractional edges weighted), on white
//   2 its lightness is stretched so the photo's 2nd and 98th percentiles span dark to light, then a curve
//     close to a gamma of 1.15 deepens the mid-tones a little
//   3 the look decides which modules want to be dark:
//       graphic   lightness split by Otsu's threshold, one ink: a bold stencil
//       portrait  Floyd-Steinberg error diffusion at module resolution (serpentine): tones as module density
//       poster    Otsu's split again, in the photo's colours: flat shapes
//   4 portrait and poster take the photo's colours: 32 by k-means (seeded by lightness, so the same photo
//     always gives the same colours); a dark module is its colour deepened only as far as a phone needs
//     (luma 85 at most), a light module a pale tint of it (luma 225 at least, at most half colour)
//   5 the solver's order: the picture's own edges first (mark.js priorities), and a little extra towards the
//     centre, where a photo's subject usually is. Deep inside a large flat area (nothing but light, or
//     nothing but dark, for 6 modules all round) every third module is decided last, so it falls to the
//     error correction and comes out at random: a light grain. A reader needs it: a flat field with camera
//     noise on it is read as noise (the scan test's grainy camera shows it; a plain code with a blank box
//     half its width fails the same way).
//   6 safe: the same colours with no tints and the dark modules close to black (Rec. 601 luma 25 at most, as a
//     camera's Y channel sees it). Tints of different lightness side by side in a big light area read as noise
//     under grain, and so do dark colours of different lightness: near black, a camera's noise is half
//     clipped away, as it is on pure black. The page draws a photo safe only when none of its variants
//     passes every test tinted. (At 60, codes of 137 modules and more often had no variant that passed.)
// Plain arithmetic only: the same pixels give the same code anywhere (two browsers may decode a JPEG a
// little differently; the pixels are what count).
import { priorities } from './mark.js';

export const PHOTO_LOOKS = ['graphic', 'portrait', 'poster'];
const DARK = 85, LIGHT = 225, ALPHA = 0.5, K = 32;
const SAFE_DARK = 25;                    // Rec. 601 luma: the safe look's dark modules, close to black
const DEEP_R = 6, DEEP_EVERY = 3;        // the grain in large flat areas (step 5 above)

const luma = (r, g, b) => (2126 * r + 7152 * g + 722 * b) / 10000;
const hex = (c) => '#' + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('').toUpperCase();
// what a scanner sees: Rec. 601 luma, as ZXing and phone cameras' Y channel
const y601 = (r, g, b) => (299 * r + 587 * g + 114 * b) / 1000;
// A colour deepened to luma D at most; with a floor F, lifted (greyed) to F at least.
function deepen(c, D = DARK, F = 0, Y = luma) {
  let l = Y(c[0], c[1], c[2]);
  if (l > D) { c = c.map((v) => (v * D) / l); l = D; }
  return l < F ? c.map((v) => Math.min(255, v + (F - l))) : c;
}
function pale(c, L = LIGHT, A = ALPHA) {
  for (let a = A; a > 0.001; a -= 0.02) {
    const x = c.map((v) => a * v + (1 - a) * 255);
    if (luma(x[0], x[1], x[2]) >= L) return x;
  }
  return [255, 255, 255];
}

// The photo at n x n: each module's mean colour (RGB, alpha flattened on white).
function areaAverage({ data, width: S }, n) {
  const step = S / n, spans = [];
  for (let i = 0; i < n; i++) {
    const a = i * step, b = (i + 1) * step, list = [];
    for (let j = Math.floor(a); j < Math.ceil(b) && j < S; j++) {
      const w = Math.min(b, j + 1) - Math.max(a, j);
      if (w > 0) list.push(j, w);
    }
    spans.push(list);
  }
  const out = new Float64Array(n * n * 3);
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    let R = 0, G = 0, B = 0, W = 0;
    const ys = spans[r], xs = spans[c];
    for (let p = 0; p < ys.length; p += 2) for (let q = 0; q < xs.length; q += 2) {
      const i = 4 * (ys[p] * S + xs[q]), w = ys[p + 1] * xs[q + 1], A = data[i + 3] / 255;
      R += w * (data[i] * A + 255 * (1 - A));
      G += w * (data[i + 1] * A + 255 * (1 - A));
      B += w * (data[i + 2] * A + 255 * (1 - A));
      W += w;
    }
    const o = 3 * (r * n + c);
    out[o] = R / W; out[o + 1] = G / W; out[o + 2] = B / W;
  }
  return out;
}

// Lightness 0..1 for each module: stretched between the 2nd and 98th percentiles, then the gamma.
function tones(rgb, n) {
  const L = new Float64Array(n * n);
  for (let p = 0; p < n * n; p++) L[p] = luma(rgb[3 * p], rgb[3 * p + 1], rgb[3 * p + 2]);
  const sorted = Float64Array.from(L).sort();
  let lo = sorted[Math.floor(0.02 * (sorted.length - 1))], hi = sorted[Math.floor(0.98 * (sorted.length - 1))];
  if (hi - lo < 16) { lo = 0; hi = 255; }                         // next to no contrast (a blank photo): no stretch
  const span = Math.max(1, hi - lo);
  // the gamma as a curve of plain arithmetic: t (0.8 + 0.2 t) stays within 0.01 of t^1.15 (Math.pow need
  // not give the same last digit in every browser, and the code must be the same everywhere)
  return L.map((v) => { const x = Math.min(1, Math.max(0, (v - lo) / span)); return x * (0.8 + 0.2 * x); });
}

// Otsu's threshold on 0..1 values (256 bins).
function otsu(t) {
  const hist = new Float64Array(256);
  for (const v of t) hist[Math.min(255, Math.floor(v * 256))]++;
  const total = t.length;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0, wB = 0, best = 0, at = 127;
  for (let i = 0; i < 256; i++) {
    wB += hist[i];
    if (!wB || wB === total) continue;
    sumB += i * hist[i];
    const mB = sumB / wB, mF = (sum - sumB) / (total - wB), between = wB * (total - wB) * (mB - mF) * (mB - mF);
    if (between > best) { best = between; at = i; }
  }
  return (at + 0.5) / 256;
}

// Floyd-Steinberg at module resolution, serpentine: 1 where the module wants to be dark.
function dither(t, n) {
  const e = Float64Array.from(t), dark = new Uint8Array(n * n);
  for (let r = 0; r < n; r++) {
    const d = r % 2 === 0 ? 1 : -1;
    for (let k = 0; k < n; k++) {
      const c = d === 1 ? k : n - 1 - k, p = r * n + c, v = e[p], q = v < 0.5 ? 0 : 1;
      dark[p] = q === 0 ? 1 : 0;
      const err = v - q;
      const put = (rr, cc, w) => { if (rr >= 0 && rr < n && cc >= 0 && cc < n) e[rr * n + cc] += err * w; };
      put(r, c + d, 7 / 16); put(r + 1, c - d, 3 / 16); put(r + 1, c, 5 / 16); put(r + 1, c + d, 1 / 16);
    }
  }
  return dark;
}

// K colours by k-means over the modules' colours, seeded by lightness quantiles: { centres, of } (of: per module).
function palette(rgb, n) {
  const N = n * n, order = Array.from({ length: N }, (_, p) => p)
    .sort((a, b) => luma(rgb[3 * a], rgb[3 * a + 1], rgb[3 * a + 2]) - luma(rgb[3 * b], rgb[3 * b + 1], rgb[3 * b + 2]) || a - b);
  let cent = Array.from({ length: K }, (_, k) => { const p = order[Math.floor(((k + 0.5) / K) * N)]; return [rgb[3 * p], rgb[3 * p + 1], rgb[3 * p + 2]]; });
  const of = new Uint8Array(N);
  for (let it = 0; it < 12; it++) {
    const sum = cent.map(() => [0, 0, 0, 0]);
    for (let p = 0; p < N; p++) {
      const r = rgb[3 * p], g = rgb[3 * p + 1], b = rgb[3 * p + 2];
      let best = 0, bd = Infinity;
      for (let k = 0; k < K; k++) {
        const m = cent[k], dd = (r - m[0]) * (r - m[0]) + (g - m[1]) * (g - m[1]) + (b - m[2]) * (b - m[2]);
        if (dd < bd) { bd = dd; best = k; }
      }
      of[p] = best;
      const s = sum[best]; s[0] += r; s[1] += g; s[2] += b; s[3]++;
    }
    cent = cent.map((m, k) => (sum[k][3] ? [sum[k][0] / sum[k][3], sum[k][1] / sum[k][3], sum[k][2] / sum[k][3]] : m));
  }
  return { centres: cent, of };
}

// The picture: { look, baseFor(n), legible(n), info }. look: 'graphic' | 'portrait' | 'poster'.
export function photoPicture(pixels, { look = 'portrait', ink = '#000000', paper = '#FFFFFF', tune = {} } = {}) {
  if (!PHOTO_LOOKS.includes(look)) look = 'portrait';
  const colour = look !== 'graphic';
  let lookObj = { colors: [null], ink, ring: ink, pupils: [ink, ink, ink], paper };
  let firstPalette = null;
  const cache = new Map();
  function baseFor(n) {
    if (cache.has(n)) return cache.get(n);
    const rgb = areaAverage(pixels, n), t = tones(rgb, n);
    let dark;
    if (look === 'portrait') dark = dither(t, n);
    else { const at = otsu(t); dark = Uint8Array.from(t, (v) => (v < at ? 1 : 0)); }
    const prio = priorities(n, dark), half = (n - 1) / 2;
    const every = tune.flatEvery ?? DEEP_EVERY, deepFlat = priorities(n, dark, tune.deepR ?? DEEP_R);
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
      const p = r * n + c;
      const dr = (r - half) / half, dc = (c - half) / half, d2 = (dr * dr + dc * dc) / 2;
      prio[p] += 0.06 * Math.max(0, 1 - d2);                    // a little towards the centre
      // deep in a flat area, every third module (a fixed, even scatter) is decided last: the grain
      if (every && deepFlat[p] === 0 && (r * 3 + c * 5 + ((r * c) % 7)) % every === 0) prio[p] = -1;
    }
    let cls = new Uint8Array(n * n);
    if (colour) {
      if (!firstPalette) {
        const pal = palette(rgb, n);
        firstPalette = pal.centres;
        cls = Uint8Array.from(pal.of, (k) => k + 1);
      } else {
        // every other size shares the first size's colours, so the look stays one look: each module its nearest
        for (let p = 0; p < n * n; p++) {
          const r = rgb[3 * p], g = rgb[3 * p + 1], b = rgb[3 * p + 2];
          let best = 0, bd = Infinity;
          for (let k = 0; k < firstPalette.length; k++) {
            const m = firstPalette[k], dd = (r - m[0]) * (r - m[0]) + (g - m[1]) * (g - m[1]) + (b - m[2]) * (b - m[2]);
            if (dd < bd) { bd = dd; best = k; }
          }
          cls[p] = best + 1;
        }
      }
    }
    const t0 = { n, dark, cls, prio };
    cache.set(n, t0);
    return t0;
  }
  if (colour) {
    baseFor(65);                                                  // the colours, fixed once
    const D = tune.dark ?? DARK, L = tune.light ?? LIGHT, A = tune.alpha ?? ALPHA;
    const tintBase = [null, ...firstPalette.map(hex)];
    lookObj = { colors: [null, ...firstPalette.map((c) => hex(deepen(c, D)))], tintBase,
      light: A > 0 ? [null, ...firstPalette.map((c) => hex(pale(c, L, A)))] : undefined, ink, ring: ink, pupils: [ink, ink, ink], paper,
      // the safe look (step 6): no tints, darker darks
      safe: { colors: [null, ...firstPalette.map((c) => hex(deepen(c, tune.safeDark ?? SAFE_DARK, tune.safeFloor ?? 0, y601)))], tintBase, light: undefined, ink, ring: ink, pupils: [ink, ink, ink], paper } };
  }
  return {
    look: lookObj, baseFor,
    // a photo reads best with the most modules: auto goes to 81 (version 16)
    legible: (n) => n >= 81,
    info: { look, colours: colour ? K : 1 },
  };
}
