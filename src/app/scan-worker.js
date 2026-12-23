// The scan test off the page's thread. The label is painted from its scene (exactly as its SVG draws it),
// seen the six ways a phone's camera might see it (conditions.js) and read by ZXing; each condition's
// result goes back as soon as it is known. Also the density tiles' quick read, and a living code's frames. The page stays free
// whatever the size of the code.
import { readBarcodes, prepareZXingModule } from 'zxing-wasm/reader';
import { see, thumbCanvas } from './conditions.js';
import { paintScene } from './paint.js';

// The reader's binary comes from the page before any run (zxing-wasm would otherwise fetch it).
let haveWasm;
const wasmReady = new Promise((r) => { haveWasm = r; });
const cancelled = new Set();
const canvasOf = (w, h) => new OffscreenCanvas(Math.max(1, w), Math.max(1, h));
const drawer = (sc) => (w, h) => {
  const c = canvasOf(w, h);
  paintScene(c.getContext('2d', { willReadFrequently: true }), sc, w / sc.W, h / (sc.H || sc.W));
  return c;
};
async function read(img, invert) {
  const r = await readBarcodes(img, { formats: ['QRCode'], tryHarder: true, tryInvert: invert, maxNumberOfSymbols: 1 });
  return r.length ? r[0].text : null;
}
const dataUrl = async (canvas) => new FileReaderSync().readAsDataURL(await canvas.convertToBlob({ type: 'image/png' }));

self.onmessage = async (e) => {
  const m = e.data;
  if (m.type === 'wasm') { prepareZXingModule({ overrides: { wasmBinary: m.wasm } }); haveWasm(); return; }
  if (m.type === 'cancel') { cancelled.add(m.id); return; }
  await wasmReady;
  try {
    if (m.type === 'read') {
      const c = drawer(m.scene)(m.w, m.h);
      self.postMessage({ type: 'read', id: m.id, text: await read(c.getContext('2d').getImageData(0, 0, c.width, c.height), m.invert) });
      return;
    }
    if (m.type === 'image') { self.postMessage({ type: 'read', id: m.id, text: await read(new ImageData(new Uint8ClampedArray(m.data), m.w, m.h), m.invert) }); return; }
    if (m.type !== 'scan') return;
    const { id, scene, keys, expected, invert, thumbs, levels, paper } = m;
    const drawAt = drawer(scene), W = scene.W, H = scene.H || scene.W;
    for (const key of keys) {
      if (cancelled.has(id)) { cancelled.delete(id); return; }
      const img = await see(key, { drawAt, canvasOf, W, H, paper, L: levels });
      const text = await read(img, invert);
      const thumb = thumbs ? await dataUrl(thumbCanvas(img, canvasOf)) : null;
      self.postMessage({ type: 'cond', id, key, ok: text === expected, text, thumb });
    }
    self.postMessage({ type: 'scanned', id });
  } catch (err) {
    self.postMessage({ type: 'failed', id: m.id, error: String((err && err.message) || err) });
  }
};
