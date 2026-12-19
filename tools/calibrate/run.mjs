// Calibrates the scan test's levels: for each candidate set of levels, how many good codes pass all
// six conditions, and how many damaged codes (5 % and 8 % of modules flipped) still pass all six.
// usage: node tools/calibrate/run.mjs   (after npm run build; uses dist/zxing_reader.wasm)
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const root = new URL('../../', import.meta.url).pathname;
// the scan worker, as the page has it: bundled and handed over as a string
const scanSource = (await build({ entryPoints: [root + 'src/app/scan-worker.js'], bundle: true, format: 'iife', write: false })).outputFiles[0].text;
const js = (await build({ entryPoints: [root + 'tools/calibrate/entry.js'], bundle: true, format: 'esm', write: false,
  plugins: [{ name: 'virtual-scan', setup(b) {
    b.onResolve({ filter: /^virtual:scan$/ }, () => ({ path: 'scan', namespace: 'virtual' }));
    b.onLoad({ filter: /.*/, namespace: 'virtual' }, () => ({ contents: 'export default ' + JSON.stringify(scanSource), loader: 'js' }));
  } }] })).outputFiles[0].text;
const html = `<!doctype html><meta charset="utf-8"><body><script type="module">${js}</script>`;
const b = await chromium.launch();
const pg = await b.newPage();
await pg.route('**/*', (r) => {
  const u = r.request().url();
  if (u === 'http://calib.test/') return r.fulfill({ status: 200, contentType: 'text/html', body: html });
  if (u.endsWith('/zxing_reader.wasm')) return r.fulfill({ status: 200, contentType: 'application/wasm', body: readFileSync(root + 'dist/zxing_reader.wasm') });
  return r.abort();
});
await pg.goto('http://calib.test/');
await pg.waitForFunction(() => window.calibReady);
const links = ['https://www.example.org/', 'https://example.com/feedback', 'https://www.example.org/services/automation-and-controls/',
  'https://forms.example.com/Pages/ResponsePage.aspx?id=Q2FzZVN0dWR5LXRlc3NlcmEtY2FsaWJyYXRpb24tbG9uZy1saW5rLXRoYXQtaXMtbm90LXJlYWwu'];
const cases = [];
for (const t of links) for (const v of (t.length > 100 ? [13, 15] : [6, 8, 11])) for (const k of [0, 3, 777]) cases.push([t, v, k]);
if (process.env.EQUIV) {
  const styles = ['liquid', 'molten', 'circuit', 'dots', 'squares'];
  const t0 = Date.now();
  const r = await pg.evaluate((a) => window.equiv(a), { cases: cases.filter((c, i) => i % 3 === 0), styles });
  console.log(`compared ${r.compared} condition results (SVG path against scene path): ${r.differ.length} differ (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
  for (const d of r.differ) console.log('  ', d);
  await b.close();
  process.exit(0);
}
const sets = [
  ['current', {}],
  ['firmer', { closePx: 2.5, focusPx: 1.8, angleDeg: 15, shear: 0.2, contrast: 0.4, grain: 32 }],
];
for (const [name, levels] of sets) {
  const t0 = Date.now();
  const res = await pg.evaluate((a) => window.calib(a), { cases, levels, damageShares: [0.01, 0.02, 0.03] });
  const by = (share) => res.filter((r) => r.share === share);
  const allPass = (rs) => rs.filter((r) => r.passed === r.total).length;
  const fails = (rs) => { const f = {}; for (const r of rs) for (const k of r.fails) f[k] = (f[k] || 0) + 1; return JSON.stringify(f); };
  const row = (share) => `${allPass(by(share))}/${by(share).length} pass all ${fails(by(share))}`;
  console.log(`${name.padEnd(8)} good: ${row(0)}\n         1 % flipped: ${row(0.01)}\n         2 % flipped: ${row(0.02)}\n         3 % flipped: ${row(0.03)}   (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
}
await b.close();
