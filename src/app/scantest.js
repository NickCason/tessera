// The scan test: six ways a phone's camera sees a code, each simulated on a canvas and read by ZXing.
// The simulations are fixed (the grain is a seeded sequence), so a code passes or fails the same way
// every time.
import { decode, rasterize } from './check.js';

// The levels are calibrated (tools/calibrate/run.mjs, 18 Dec 2026, on the Tessera mark): 33 of 33 good codes
// pass all six; with 1 % of their modules flipped, 30 of 33 fail at least one condition (27 or more fail
// each one); at 2 %, all 33 fail every condition.
export const LEVELS = { closePx: 2.5, printPx: 6, focusPx: 1.8, angleDeg: 15, shear: 0.2, contrast: 0.4, grain: 32 };
export const CONDITIONS = [
  { key: 'close', name: 'Phone, close up', how: `${LEVELS.closePx} pixels a module` },
  { key: 'print', name: 'Printed or on a slide', how: `${LEVELS.printPx} pixels a module` },
  { key: 'focus', name: 'Out of focus', how: `drawn at ${LEVELS.focusPx} pixels a module, then enlarged` },
  { key: 'angle', name: 'At an angle', how: `turned ${LEVELS.angleDeg}° and sheared ${Math.round(LEVELS.shear * 100)} %` },
  { key: 'dim', name: 'Dim light', how: `contrast cut to ${Math.round(LEVELS.contrast * 100)} %` },
  { key: 'grain', name: 'Grainy camera', how: `noise of up to ${LEVELS.grain} levels` },
];

function pixels(canvas) { return canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height); }

// W x H: the label in modules (the code with its margin, and a frame's band if there is one).
// paper: the background to fill turned corners with.
async function picture(key, svg, W, H, paper, L = LEVELS) {
  const at = (px) => rasterize(svg, Math.round(W * px), Math.round(H * px));
  if (key === 'close') return pixels(await at(L.closePx));
  if (key === 'print') return pixels(await at(L.printPx));
  if (key === 'focus') {
    const small = await at(L.focusPx);
    const c = document.createElement('canvas');
    c.width = W * 5; c.height = H * 5;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(small, 0, 0, W * 5, H * 5);
    return pixels(c);
  }
  if (key === 'angle') {
    const base = await at(5);
    const S = Math.ceil(Math.max(W, H) * 5 * 1.45);
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = paper;
    ctx.fillRect(0, 0, S, S);
    ctx.translate(S / 2, S / 2);
    ctx.rotate((L.angleDeg * Math.PI) / 180);
    ctx.transform(1, 0, L.shear, 1, 0, 0);
    ctx.drawImage(base, -base.width / 2, -base.height / 2);
    return pixels(c);
  }
  const img = pixels(await at(4));
  const d = img.data;
  if (key === 'dim') {
    for (let i = 0; i < d.length; i += 4) for (let ch = 0; ch < 3; ch++) d[i + ch] = Math.round(128 + (d[i + ch] - 128) * L.contrast);
    return img;
  }
  if (key === 'grain') {
    let s = 0x2545F491;                                           // xorshift32, fixed seed
    for (let i = 0; i < d.length; i += 4) {
      s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0;
      const n = (s % (2 * L.grain + 1)) - L.grain;
      for (let ch = 0; ch < 3; ch++) d[i + ch] = Math.max(0, Math.min(255, d[i + ch] + n));
    }
    return img;
  }
  throw new Error('scan test: no condition ' + key);
}

// Runs the conditions in order, calling onEach(key, ok, text) as each finishes. stop() returning true
// abandons the run (a newer code is on its way). Returns { passed, total, results } or null if stopped.
// Tests may make every condition harsher before the page loads, to prove the fall-back to the next
// best variant works: globalThis.TESSERA_TEST_LEVELS = { grain: 60 }. Pages never set it.
// invert: the code is light on dark (Midnight), so the reader also tries it inverted.
// thumbs: also return, per condition, a small picture of what the simulated camera saw.
export async function scanTest(svg, W, expected, { H = W, paper, onEach = () => {}, stop = () => false, only = null, invert = false, thumbs = false, levels = { ...LEVELS, ...(globalThis.TESSERA_TEST_LEVELS || {}) } } = {}) {
  const results = {};
  let passed = 0, total = 0;
  for (const c of CONDITIONS) {
    if (only && !only.includes(c.key)) continue;
    if (stop()) return null;
    const img = await picture(c.key, svg, W, H, paper, levels);
    const text = await decode(img, { invert });
    if (stop()) return null;
    const ok = text === expected;
    results[c.key] = { ok, text, thumb: thumbs ? thumbOf(img) : null };
    passed += ok; total++;
    onEach(c.key, ok, text, results[c.key].thumb);
  }
  return { passed, total, results };
}

// A picture of an ImageData 96 pixels on its longer side, as a data URL.
function thumbOf(img) {
  const full = document.createElement('canvas');
  full.width = img.width; full.height = img.height;
  full.getContext('2d').putImageData(img, 0, 0);
  const k = 96 / Math.max(img.width, img.height);
  const t = document.createElement('canvas');
  t.width = Math.round(img.width * k); t.height = Math.round(img.height * k);
  const ctx = t.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(full, 0, 0, t.width, t.height);
  return t.toDataURL('image/png');
}
