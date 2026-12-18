// Calibration harness (browser): runs the scan test over good codes and deliberately damaged ones,
// at whatever levels it is given. Bundled and driven by tools/calibrate/run.mjs.
import { scanTest, LEVELS } from '../../src/app/scantest.js';
import { encodeVariant, MARK_LOOK, SETTINGS } from '../../src/core/code.js';
import { heroSVG } from '../../src/core/render.js';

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

window.calib = async ({ cases, levels, damageShares }) => {
  const L = { ...LEVELS, ...levels };
  const out = [];
  for (const [text, ver, k] of cases) {
    const c = encodeVariant(text, ver, k);
    if (!c) continue;
    const W = c.size + 2 * SETTINGS.border;
    for (const share of [0, ...damageShares]) {
      const code = share ? damage(c, share, ver * 1000 + k) : c;
      const svg = heroSVG(code, code.cls, MARK_LOOK, { border: SETTINGS.border, px: 10 });
      const r = await scanTest(svg, W, c.text, { paper: MARK_LOOK.paper, levels: L });
      out.push({ text, ver, k, share, passed: r.passed, total: r.total, fails: Object.entries(r.results).filter(([, v]) => !v.ok).map(([key]) => key) });
    }
  }
  return out;
};
window.calibReady = true;
