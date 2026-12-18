// ScanLab: the damage is the same every time, each kind really damages, and a sturdier code survives more.
// Run: node --test test/
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { damage, trialsFor, DAMAGE, TRIALS, seedOf } from '../src/core/scanlab.js';
import { makeCode } from '../src/core/code.js';
import { readBarcodes, prepareZXingModule } from 'zxing-wasm/reader';

prepareZXingModule({ overrides: { wasmBinary: readFileSync(new URL('../node_modules/zxing-wasm/dist/reader/zxing_reader.wasm', import.meta.url)) } });
const m = 6;
function picOf(code) {
  const n = code.size, W = (n + 8) * m, g = new Uint8ClampedArray(W * W).fill(255);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (code.modules[y * n + x])
    for (let dy = 0; dy < m; dy++) for (let dx = 0; dx < m; dx++) g[((y + 4) * m + dy) * W + (x + 4) * m + dx] = 20;
  return { g, w: W, h: W, area: { x: 4 * m, y: 4 * m, size: n * m } };
}
const text = 'https://www.example.org/manuals/cp-101';

test('the same code gets the same trials and the same damaged pictures; every kind of damage changes the picture', () => {
  const pic = picOf(makeCode(text));
  const list = trialsFor('ABCD-1234');
  assert.equal(list.length, DAMAGE.length * TRIALS);
  assert.deepEqual(trialsFor('ABCD-1234'), list, 'same code, same seeds');
  assert.notDeepEqual(trialsFor('ABCD-1235').map((t) => t.seed), list.map((t) => t.seed), 'another code, other seeds');
  assert.equal(new Set(list.map((t) => t.seed)).size, list.length, 'no two trials alike');
  for (const d of DAMAGE) {
    const seed = seedOf(`x|${d.key}`);
    const a = damage(pic, d.key, seed, m, pic.area), b = damage(pic, d.key, seed, m, pic.area);
    assert.deepEqual(a.g, b.g, `${d.key} is the same every time`);
    let changed = 0;
    for (let i = 0; i < a.g.length; i++) if (Math.abs(a.g[i] - pic.g[i]) > 8) changed++;
    assert.ok(changed > 0.005 * a.g.length, `${d.key} damages: ${changed} pixels changed`);
  }
});

test('level M reads through more of the damage than level L', async () => {
  const score = async (code) => {
    const pic = picOf(code), rgba = new Uint8ClampedArray(pic.w * pic.h * 4);
    let ok = 0;
    for (const t of trialsFor('compare', 8)) {
      const d = damage(pic, t.key, t.seed, m, pic.area);
      for (let k = 0; k < d.g.length; k++) { rgba[4 * k] = rgba[4 * k + 1] = rgba[4 * k + 2] = d.g[k]; rgba[4 * k + 3] = 255; }
      const r = await readBarcodes({ data: rgba, width: d.w, height: d.h, colorSpace: 'srgb' }, { formats: ['QRCode'], tryHarder: true, maxNumberOfSymbols: 1 });
      if (r[0]?.text === text) ok++;
    }
    return ok;
  };
  const L = await score(makeCode(text)), M = await score(makeCode(text, { ecl: 'M' }));
  assert.ok(M > L, `level M ${M} of 48, level L ${L} of 48`);
});
