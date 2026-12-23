// The scan test: six ways a phone's camera sees a code (conditions.js), each read by ZXing.
// Two ways to run it, seeing exactly the same conditions:
//   scanScene  off the page's thread, in the scan worker: the label painted from its scene. The page uses it.
//   scanTest   on this thread: the label drawn by the browser from its SVG (the calibration tool uses it).
import { decode, rasterize, readerBytes } from './check.js';
import { LEVELS, CONDITIONS, see, thumbCanvas } from './conditions.js';

export { LEVELS, CONDITIONS };

// Tests may make every condition harsher before the page loads, to prove the fall-back to the next
// best variant works: globalThis.TESSERA_TEST_LEVELS = { grain: 60 }. Pages never set it.
const levelsNow = () => ({ ...LEVELS, ...(globalThis.TESSERA_TEST_LEVELS || {}) });
const domCanvas = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, w); c.height = Math.max(1, h); return c; };

// Runs the conditions in order, calling onEach(key, ok, text, thumb) as each finishes. stop() returning
// true abandons the run (a newer code is on its way). Returns { passed, total, results } or null if stopped.
// invert: the code is light on dark, so the reader also tries it inverted.
// thumbs: also return, per condition, a small picture of what the simulated camera saw.
export async function scanTest(svg, W, expected, { H = W, paper, onEach = () => {}, stop = () => false, only = null, invert = false, thumbs = false, levels = levelsNow() } = {}) {
  const results = {};
  let passed = 0, total = 0;
  for (const c of CONDITIONS) {
    if (only && !only.includes(c.key)) continue;
    if (stop()) return null;
    const img = await see(c.key, { drawAt: (w, h) => rasterize(svg, w, h), canvasOf: domCanvas, W, H, paper, L: levels });
    const text = await decode(img, { invert });
    if (stop()) return null;
    const ok = text === expected;
    results[c.key] = { ok, text, thumb: thumbs ? thumbCanvas(img, domCanvas).toDataURL('image/png') : null };
    passed += ok; total++;
    onEach(c.key, ok, text, results[c.key].thumb);
  }
  return { passed, total, results };
}

// The scan worker, made by the page from its source; it gets the reader's binary once.
let worker = null, ready = null, seq = 0;
const waiting = new Map();
export function startScanWorker(url) {
  worker = new Worker(url);
  worker.onmessage = (e) => { const w = waiting.get(e.data.id); if (w) w(e.data); };
  ready = readerBytes().then((wasm) => worker.postMessage({ type: 'wasm', wasm }));
  return ready;
}

// The same test as scanTest, for a scene, in the worker. The page stays free while it runs.
export async function scanScene(sc, expected, { paper = sc.paper, onEach = () => {}, stop = () => false, only = null, invert = false, thumbs = false, levels = levelsNow() } = {}) {
  await ready;
  if (stop()) return null;
  const id = ++seq, keys = CONDITIONS.map((c) => c.key).filter((k) => !only || only.includes(k));
  const results = {};
  let passed = 0, total = 0;
  return new Promise((resolve) => {
    const finish = (v) => { waiting.delete(id); clearInterval(watch); resolve(v); };
    // a newer code stops this one: the worker is told, and nothing more is reported
    const watch = setInterval(() => { if (stop()) { worker.postMessage({ type: 'cancel', id }); finish(null); } }, 50);
    waiting.set(id, (m) => {
      if (stop()) { worker.postMessage({ type: 'cancel', id }); finish(null); return; }
      if (m.type === 'cond') {
        results[m.key] = { ok: m.ok, text: m.text, thumb: m.thumb };
        passed += m.ok; total++;
        onEach(m.key, m.ok, m.text, m.thumb);
      } else if (m.type === 'scanned') finish({ passed, total, results });
      else if (m.type === 'failed') finish({ passed, total, results, error: m.error });
    });
    worker.postMessage({ type: 'scan', id, scene: sc, keys, expected, invert, thumbs, levels, paper });
  });
}

// A quick read of a scene drawn w x h pixels (a density tile's check), in the worker.
export async function readScene(sc, w, h, { invert = false } = {}) {
  await ready;
  const id = ++seq;
  return new Promise((resolve) => {
    waiting.set(id, (m) => { waiting.delete(id); resolve(m.type === 'read' ? m.text : null); });
    worker.postMessage({ type: 'read', id, scene: sc, w, h, invert });
  });
}

// A picture read as it is (a living code's frame): RGBA bytes, w x h. The bytes go to the worker. It fails if the
// reader could not run, which is not the same as a picture that does not read.
export async function readImage(data, w, h, { invert = false } = {}) {
  await ready;
  const id = ++seq;
  return new Promise((resolve, reject) => {
    waiting.set(id, (m) => { waiting.delete(id); if (m.type === 'read') resolve(m.text); else reject(new Error(m.error || 'the reader did not run')); });
    worker.postMessage({ type: 'image', id, data, w, h, invert }, [data]);
  });
}
