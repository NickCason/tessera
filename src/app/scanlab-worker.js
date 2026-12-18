// ScanLab's readers, off the page's thread: every trial's damaged picture (core/scanlab.js) read by
// ZXing-C++ (zxing-wasm) and by jsQR, two readers written apart from each other. It posts its progress
// after each trial, and at the end the tally for each damage and a small picture of what one trial of
// each looked like.
import { readBarcodes, prepareZXingModule } from 'zxing-wasm/reader';
import jsQR from 'jsqr';
import { damage, trialsFor, DAMAGE } from '../core/scanlab.js';

let stop = 0;
// The reader's binary comes from the page before any run; a run waits for it, so the reader never looks
// for its binary anywhere else (zxing-wasm would otherwise fetch it from the internet).
let haveWasm;
const wasmReady = new Promise((r) => { haveWasm = r; });
const post = (m, transfer) => self.postMessage(m, transfer || []);
// a grey picture shrunk to fit 96 pixels, for the table
function thumb(p) {
  const k = 96 / Math.max(p.w, p.h), w = Math.max(1, Math.round(p.w * k)), h = Math.max(1, Math.round(p.h * k));
  const g = new Uint8ClampedArray(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) g[y * w + x] = p.g[Math.min(p.h - 1, Math.floor(y / k)) * p.w + Math.min(p.w - 1, Math.floor(x / k))];
  return { g, w, h };
}

self.onmessage = async (e) => {
  const m = e.data;
  if (m.type === 'wasm') { prepareZXingModule({ overrides: { wasmBinary: m.wasm } }); haveWasm(); return; }
  if (m.type === 'stop') { stop = m.id; return; }
  if (m.type !== 'run') return;
  await wasmReady;
  const { id, pic, px, area, expected, invert, codeKey, trials } = m;
  const list = trialsFor(codeKey, trials);
  const tally = Object.fromEntries(DAMAGE.map((d) => [d.key, { trials: 0, zxing: 0, jsqr: 0, either: 0 }]));
  const examples = {};
  const rgba = new Uint8ClampedArray(pic.w * pic.h * 4);
  for (let i = 0; i < list.length; i++) {
    if (stop === id) return;
    const t = list[i];
    const d = damage(pic, t.key, t.seed, px, area);
    for (let k = 0; k < d.g.length; k++) { const v = d.g[k]; rgba[4 * k] = v; rgba[4 * k + 1] = v; rgba[4 * k + 2] = v; rgba[4 * k + 3] = 255; }
    let zOk = false;
    try {
      const z = await readBarcodes({ data: rgba, width: d.w, height: d.h, colorSpace: 'srgb' }, { formats: ['QRCode'], tryHarder: true, tryInvert: invert, maxNumberOfSymbols: 1 });
      zOk = z.length > 0 && z[0].text === expected;
    } catch { zOk = false; }
    let jOk = false;
    try {
      const j = jsQR(rgba, d.w, d.h, { inversionAttempts: invert ? 'attemptBoth' : 'dontInvert' });
      jOk = !!j && j.data === expected;
    } catch { jOk = false; }
    const row = tally[t.key];
    row.trials++; if (zOk) row.zxing++; if (jOk) row.jsqr++; if (zOk || jOk) row.either++;
    if (!examples[t.key]) examples[t.key] = thumb(d);
    post({ type: 'progress', id, done: i + 1, total: list.length });
  }
  post({ type: 'result', id, tally, examples });
};
