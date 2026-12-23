// The tool's one entry point: a link in, a finished code out.

import { encodeAtVersion, traceSolve, scatter, ECL } from './qart.js';
import { markTarget, MAIN, ACCENT } from './mark.js';
import { payloadName } from './payload.js';

export { ENGINE } from './engine.js';

export const SETTINGS = {
  lift: 0.08,            // how strongly white areas are kept clean in variant 0 (see liftLight in mark.js)
  ties: 'light-scatter', // how equally important modules are ordered (see qart.js)
  variants: 12,          // the default code is the best-looking of variants 0 to 11 (SSIM likeness)
  autoFrom: 8,           // automatic density: smallest version tried (49 modules)
  autoTo: 13,            // largest: past 13 the code gains 7 more alignment squares and looks busy
  legibleTo: 16,         // engine 2: a picture that does not read at autoTo may go this far (81 modules)
  goodMatch: { L: 0.80, M: 0.74 },   // the first density whose picture matches this well is taken
                         // (level M leaves less room: its pictures run about 8 points lower at every size)
  densities: [6, 7, 8, 9, 10, 11, 12, 13],   // the densities offered to choose from
  border: 4,             // white margin, in modules (the standard's quiet zone)
  printMm: 0.5,          // smallest module to print, in mm
};
const LIFTS = [0.04, 0.08, 0.12, 0.16];      // variants 1 and up cycle through these
const JITTER = 0.02;                          // and nudge the ranking by up to this much, seeded
const SHADE_NUDGE = 0.1;                      // a shaded variant's thresholds, nudged by up to half this, seeded

// The mark's look: black tiles and a magenta one, black ink and finder rings, one magenta finder centre,
// on white. The engine uses it when no picture is given; the page always gives one.
export const MARK_LOOK = (() => {
  const main = '#000000', accent = '#D10070', ink = '#000000';
  const colors = [];
  colors[MAIN] = main; colors[ACCENT] = accent;
  return { colors: Array.from(colors, (c) => c || null), ink, ring: ink, pupils: [ink, ink, accent], paper: '#FFFFFF' };
})();

// A picture is anything with baseFor(n): its dark/light map, colour classes and plain ranking at
// n x n modules. The mark is the default; picture.js makes one from an image of your own.
// The dark ground of On black and Reversed: process black.
export const NIGHT = '#000000';
// Reversed (the code turned over): light modules on black. Each colour becomes three parts paper-white to
// one part itself (light enough to read against black), the ink becomes white, and the paper is black. A
// reader needs to try the code inverted (phones differ; the scan test does).
export function midnight(look) {
  const light = (hex) => '#' + [1, 3, 5].map((i) => Math.round((parseInt(hex.slice(i, i + 2), 16) + 3 * 255) / 4).toString(16).padStart(2, '0')).join('').toUpperCase();
  const white = '#FFFFFF';
  return {
    colors: look.colors.map((c) => (c ? light(c) : c)),
    tintBase: look.tintBase ? look.tintBase.map((c) => (c ? light(c) : c)) : undefined, light: undefined,
    ink: white, ring: white, pupils: look.pupils.map(light), paper: NIGHT, inverted: true,
  };
}

const markCache = new Map();
export const MARK = {
  baseFor(n) {
    if (!markCache.has(n)) markCache.set(n, markTarget(n));
    return markCache.get(n);
  },
};

// Variant k of a picture at n modules. Variant 0 is the plain ranking with white lifted by
// SETTINGS.lift. Variants 1 and up use another lift (cycling through LIFTS) and a small seeded
// nudge to the ranking, so the solver lands on another, equally valid code. A variant number always
// gives the same code.
export function variantTarget(base, k) {
  const lift = k === 0 ? SETTINGS.lift : LIFTS[k % LIFTS.length];
  const prio = new Float64Array(base.prio.length);
  for (let i = 0; i < prio.length; i++) {
    prio[i] = base.prio[i] + (base.dark[i] ? 0 : lift) + (k ? (JITTER * scatter(i * 31 + k * 104729)) / 4294967296 : 0);
  }
  const t = { n: base.n, dark: base.dark, cls: base.cls, prio, ties: SETTINGS.ties, seed: k };
  // a shaded picture is solved for its tone (qart.js solveShaded); its variants also differ in where
  // each module tips from light to dark, so they are different codes, not near-copies
  if (base.shaded) { t.tone = base.tone; t.nudge = k ? SHADE_NUDGE : 0; }
  return t;
}

// One variant at one version (null if the text does not fit).
// ecl: 'L' (the default: the most room for the picture) or 'M' (sturdier: survives about twice the damage).
export function encodeVariant(text, ver, k, { mode = 'exact', picture = MARK, ecl = 'L' } = {}) {
  const c = encodeAtVersion(text, ver, (n) => variantTarget(picture.baseFor(n), k), { mode, ecl: ECL[ecl] });
  return c && { ...c, variant: k };
}
// How variant k was solved, for "Watch it solve" (see qart.js traceSolve).
export function traceVariant(text, ver, k, { mode = 'exact', picture = MARK, ecl = 'L' } = {}) {
  return traceSolve(text, ver, (n) => variantTarget(picture.baseFor(n), k), { mode, ecl: ECL[ecl] });
}

// The density automatic picks: the smallest of versions autoFrom..autoTo whose variant 0 matches the
// picture well enough; failing that, the one that matches best (longLink: a shorter link would draw a
// cleaner picture); failing that, the smallest version the text fits at all.
export function autoVersion(text, { mode = 'exact', picture = MARK, ecl = 'L', encode = encodeVariant } = {}) {
  // A picture of two parts (the mark and words, the mark and an image) asks for room: minVersion.
  let from = Math.max(SETTINGS.autoFrom, picture.minVersion || 0), to = SETTINGS.autoTo, small = false;
  // Engine 2 pictures say whether they read at a size: start where they first do, up to legibleTo;
  // small: they never do, even there.
  if (picture.legible) {
    let v = from;
    while (v < SETTINGS.legibleTo && !picture.legible(4 * v + 17)) v++;
    small = !picture.legible(4 * v + 17);
    from = v; to = Math.max(to, v);
  }
  // A shaded picture never matches its black and white plan well (its tones are dithered), so what is asked of it
  // is the match a plain picture would have with as many bits to spare: those right, and half of the rest.
  const shaded = !!(picture.baseFor && picture.baseFor(4 * from + 17).shaded);
  const matchOf = (c) => (shaded ? (1 + c.freeBits / c.isFn.reduce((n, f) => n + !f, 0)) / 2 : c.match);
  let best = null;
  for (let v = from; v <= to; v++) {
    const c = encode(text, v, 0, { mode, picture, ecl });
    if (!c) continue;
    if (matchOf(c) >= SETTINGS.goodMatch[ecl]) return { version: v, longLink: false, small };
    if (!best || c.match > best.match) best = c;
  }
  if (best) return { version: best.version, longLink: true, small };
  for (let v = to + 1; v <= 40; v++) if (encode(text, v, 0, { mode, picture, ecl })) return { version: v, longLink: true, small };
  return null;
}

// The densities offered as tiles: coarser, the recommended one, finer and finer still, as far as the
// text fits and the code stays a sensible size (versions 5 to 20).
// A photo starts at its finest legible size and is offered much finer still (81, 97, 117 and 137 modules):
// a photo gains detail with every module, as long as the print or the screen is big enough.
export function tileVersions(recommended, fits, { photo = false } = {}) {
  const steps = photo ? [0, 4, 9, 14] : [-2, 0, 2, 4];
  return steps.map((d) => recommended + d).filter((v) => v >= 5 && v <= 40 && fits(v));
}

// The code for a link. version: 'auto' or a number; variant: 'best' (the best-looking of variants
// 0..SETTINGS.variants-1, ties to the lower number) or a variant number. Null if the text cannot fit.
export function makeCode(text, { mode = 'exact', version = 'auto', variant = 'best', picture = MARK, ecl = 'L' } = {}) {
  if (!text) return null;
  let ver = version, longLink = false;
  if (version === 'auto') {
    const a = autoVersion(text, { mode, picture, ecl });
    if (!a) return null;
    ver = a.version; longLink = a.longLink;
  }
  let best = null;
  const ks = variant === 'best' ? Array.from({ length: SETTINGS.variants }, (_, i) => i) : [Number(variant)];
  for (const k of ks) {
    const c = encodeVariant(text, Number(ver), k, { mode, picture, ecl });
    if (!c) return null;
    if (!best || c.likeness > best.likeness) best = c;
  }
  return { ...best, auto: version === 'auto', longLink, searched: ks.length };
}

// What a reader should get for what was typed: trimmed, and a bare address such as
// "example.com/careers" gets https:// in front. Anything with a scheme (https:, mailto:,
// WIFI:) or with spaces is left as typed.
export function normaliseLink(raw) {
  const t = String(raw).trim();
  if (!t) return '';
  if (/^[a-z][a-z0-9+.-]*:/i.test(t)) return t;
  if (/^[^\s/]+\.[a-z]{2,}(?::\d+)?(\/\S*)?$/i.test(t)) return 'https://' + t;
  return t;
}

// A short fingerprint of the modules, for telling two codes apart at a glance (FNV-1a, 32 bit).
export function codeId(code) {
  let h = 0x811C9DC5;
  const feed = (b) => { h ^= b; h = Math.imul(h, 0x01000193); };
  feed(code.size);
  for (let i = 0; i < code.modules.length; i += 8) {
    let b = 0;
    for (let k = 0; k < 8 && i + k < code.modules.length; k++) b |= code.modules[i + k] << k;
    feed(b);
  }
  const hex = (h >>> 0).toString(16).padStart(8, '0').toUpperCase();
  return hex.slice(0, 4) + '-' + hex.slice(4);
}

// Smallest sensible print width, in cm, rounded up to the next half centimetre.
export function printCm(code, border = SETTINGS.border) {
  const mm = (code.size + 2 * border) * SETTINGS.printMm;
  return Math.ceil(mm / 5) / 2;
}

// A file name for downloads: tessera-<host and path>.
export function fileStem(text) {
  // a Wi-Fi network, a number, a contact... by what it is; a link by its address
  const named = payloadName(text);
  const s = (named || text.replace(/^[a-z][a-z0-9+.-]*:\/*/i, '').replace(/[?#].*$/, ''))
    .replace(/[^A-Za-z0-9.-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  return 'tessera' + (s ? '-' + s : '');
}
