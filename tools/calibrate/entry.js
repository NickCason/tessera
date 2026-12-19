// Calibration harness (browser): runs the scan test over good codes and deliberately damaged ones,
// at whatever levels it is given. Bundled and driven by tools/calibrate/run.mjs.
import { scanTest, scanScene, startScanWorker, LEVELS } from '../../src/app/scantest.js';
import { encodeVariant, MARK_LOOK, SETTINGS } from '../../src/core/code.js';
import { heroSVG, scene, toSVG } from '../../src/core/render.js';
import SCAN_SOURCE from 'virtual:scan';

startScanWorker(URL.createObjectURL(new Blob([SCAN_SOURCE], { type: 'text/javascript' })));
// path 'scene': the page's way (the label painted from its scene, in the scan worker); 'svg': drawn from its SVG
const test = (path, sc, text, L) => (path === 'svg'
  ? scanTest(toSVG(sc, { px: 10 }), sc.W, text, { H: sc.H, paper: sc.paper, levels: L })
  : scanScene(sc, text, { paper: sc.paper, levels: L }));

// Flip a share of the non-finder modules, picked by a seeded sequence: a code with known damage.
function damage(code, share, seed) {
  const m = Uint8Array.from(code.modules), n = code.size;
  let s = seed >>> 0 || 1;
  const want = Math.round(share * n * n);
  let flipped = 0;
  while (flipped < want) {
    s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0;
    const p = s % (n * n), r = Math.floor(p / n), c = p % n;
    if ((r < 9 && c < 9) || (r < 9 && c >= n - 9) || (r >= n - 9 && c < 9)) continue;
    m[p] ^= 1; flipped++;
  }
  return { ...code, modules: m };
}

window.calib = async ({ cases, levels, damageShares, path = 'scene' }) => {
  const L = { ...LEVELS, ...levels };
  const out = [];
  for (const [text, ver, k] of cases) {
    const c = encodeVariant(text, ver, k);
    if (!c) continue;
    const W = c.size + 2 * SETTINGS.border;
    for (const share of [0, ...damageShares]) {
      const code = share ? damage(c, share, ver * 1000 + k) : c;
      const r = await test(path, scene(code, code.cls, MARK_LOOK, { border: SETTINGS.border, style: 'liquid' }), c.text, L);
      out.push({ text, ver, k, share, passed: r.passed, total: r.total, fails: Object.entries(r.results).filter(([, v]) => !v.ok).map(([key]) => key) });
    }
  }
  return out;
};
// Both ways on the same codes, every style: where do they disagree, condition by condition?
window.equiv = async ({ cases, styles, damageShares = [0, 0.01] }) => {
  const out = { compared: 0, differ: [] };
  for (const [text, ver, k] of cases) {
    const c = encodeVariant(text, ver, k);
    if (!c) continue;
    for (const style of styles) for (const share of damageShares) {
      const code = share ? damage(c, share, ver * 1000 + k) : c;
      const sc = scene(code, code.cls, MARK_LOOK, { border: SETTINGS.border, style });
      const a = await test('svg', sc, c.text, LEVELS), b = await test('scene', sc, c.text, LEVELS);
      for (const key of Object.keys(a.results)) {
        out.compared++;
        if (a.results[key].ok !== b.results[key].ok) out.differ.push(`${text} v${ver} k${k} ${style} ${share}: ${key} svg ${a.results[key].ok} scene ${b.results[key].ok}`);
      }
    }
  }
  return out;
};
window.calibReady = true;
