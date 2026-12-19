// The six ways a phone's camera sees a code, as pixel work on a canvas. Shared by the page's scan
// worker (which draws the label from its scene) and by scantest.js (which draws it from its SVG, for
// the batch and the calibration tool), so both see exactly the same conditions.
// The simulations are fixed (the grain is a seeded sequence): a code passes or fails the same way every time.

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

const pixels = (canvas) => canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, canvas.width, canvas.height);

// What the camera sees under one condition, as ImageData. drawAt(w, h) gives a canvas holding the label
// drawn w x h pixels; canvasOf(w, h) a blank canvas (a page's or a worker's). W x H: the label in modules;
// paper fills the corners a turn uncovers.
export async function see(key, { drawAt, canvasOf, W, H, paper, L = LEVELS }) {
  const at = (px) => drawAt(Math.round(W * px), Math.round(H * px));
  if (key === 'close') return pixels(await at(L.closePx));
  if (key === 'print') return pixels(await at(L.printPx));
  if (key === 'focus') {
    const small = await at(L.focusPx);
    const c = canvasOf(W * 5, H * 5);
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(small, 0, 0, W * 5, H * 5);
    return pixels(c);
  }
  if (key === 'angle') {
    const base = await at(5);
    const S = Math.ceil(Math.max(W, H) * 5 * 1.45);
    const c = canvasOf(S, S);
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

// A small picture (96 pixels on its longer side) of an ImageData, on a canvas from canvasOf.
export function thumbCanvas(img, canvasOf) {
  const full = canvasOf(img.width, img.height);
  full.getContext('2d').putImageData(img, 0, 0);
  const k = 96 / Math.max(img.width, img.height);
  const t = canvasOf(Math.round(img.width * k), Math.round(img.height * k));
  const ctx = t.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(full, 0, 0, t.width, t.height);
  return t;
}
