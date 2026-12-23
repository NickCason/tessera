// Photo pictures: the same pixels always give the same code; the colours stay where a phone needs them;
// large flat areas keep a grain; and the codes read back, the safe look even through a grainy camera.
// The photos here are drawn by the test itself (no files, no one's picture).
// Run: node --test test/
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { photoPicture, PHOTO_LOOKS } from '../src/core/photo.js';
import { encodeVariant, autoVersion } from '../src/core/code.js';
import { photoLikeness, encodeAtVersion } from '../src/core/qart.js';
import { readBarcodes, prepareZXingModule } from 'zxing-wasm/reader';

prepareZXingModule({ overrides: { wasmBinary: readFileSync(new URL('../node_modules/zxing-wasm/dist/reader/zxing_reader.wasm', import.meta.url)) } });

const LINK = 'https://example.com/grapes/';
const S = 384;
// A photo from a function of (x, y) in 0..1 to [r, g, b].
function photo(f) {
  const data = new Uint8ClampedArray(S * S * 4);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const [r, g, b] = f((x + 0.5) / S, (y + 0.5) / S), o = 4 * (y * S + x);
    data[o] = r; data[o + 1] = g; data[o + 2] = b; data[o + 3] = 255;
  }
  return { data, width: S, height: S };
}
// busy: rings of colour over a gradient (edges everywhere); flat: a big pale disc on white over a dark band
const BUSY = photo((x, y) => {
  const d = Math.hypot(x - 0.5, y - 0.45), ring = Math.floor(d * 14) % 2;
  return ring ? [40 + 150 * x, 90 + 100 * y, 60] : [230, 200 - 80 * x, 120 + 100 * y];
});
const FLAT = photo((x, y) => (y > 0.78 ? [30, 30, 45] : Math.hypot(x - 0.5, y - 0.42) < 0.3 ? [236, 200, 176] : [255, 255, 255]));

const y709 = (h) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const y601 = (h) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)); return 0.299 * r + 0.587 * g + 0.114 * b; };
const finder = (r, c, n) => (r < 8 && c < 8) || (r < 8 && c >= n - 8) || (r >= n - 8 && c < 8);

// The code drawn as squares in its colours (the renderer's rules for a photo): dark modules in their
// colour or ink, light ones in their tint (never in the finders) or paper. grain: the scan test's grainy
// camera (noise of up to 32 levels, the same seeded sequence).
function raster(code, look, { px = 4, border = 4, grain = 0 } = {}) {
  const n = code.size, W = (n + 2 * border) * px, data = new Uint8ClampedArray(W * W * 4).fill(255);
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    const p = r * n + c, k = code.cls[p];
    const fill = code.modules[p] ? (finder(r, c, n) ? look.ink : look.colors[k] || look.ink)
      : (!finder(r, c, n) && look.light && look.light[k]) || look.paper;
    const [R, G, B] = rgb(fill);
    for (let dy = 0; dy < px; dy++) for (let dx = 0; dx < px; dx++) {
      const o = (((r + border) * px + dy) * W + (c + border) * px + dx) * 4;
      data[o] = R; data[o + 1] = G; data[o + 2] = B;
    }
  }
  if (grain) {
    let s = 0x2545F491;
    for (let i = 0; i < data.length; i += 4) {
      s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0;
      const v = (s % (2 * grain + 1)) - grain;
      for (let ch = 0; ch < 3; ch++) data[i + ch] = Math.max(0, Math.min(255, data[i + ch] + v));
    }
  }
  return { data, width: W, height: W, colorSpace: 'srgb' };
}
async function reads(code, look, opts) {
  const r = await readBarcodes(raster(code, look, opts), { formats: ['QRCode'], tryHarder: true, maxNumberOfSymbols: 1 });
  return r.length ? r[0].text : null;
}

test('the same pixels give the same picture and the same code, in every look', () => {
  for (const look of PHOTO_LOOKS) {
    const a = photoPicture(BUSY, { look }), b = photoPicture(photo((x, y) => {
      const d = Math.hypot(x - 0.5, y - 0.45), ring = Math.floor(d * 14) % 2;
      return ring ? [40 + 150 * x, 90 + 100 * y, 60] : [230, 200 - 80 * x, 120 + 100 * y];
    }), { look });
    assert.deepEqual(a.look, b.look, look);
    const ca = encodeVariant(LINK, 16, 3, { mode: 'auto', picture: a }), cb = encodeVariant(LINK, 16, 3, { mode: 'auto', picture: b });
    assert.deepEqual(Array.from(ca.modules), Array.from(cb.modules), look);
  }
});

test('a photo asks for 81 modules a side: automatic density gives version 16', () => {
  const pic = photoPicture(BUSY, { look: 'poster' });
  assert.equal(autoVersion(LINK, { mode: 'auto', picture: pic }).version, 16);
});

test('colours: dark modules dark enough for a phone, tints pale; the safe look darker, with no tints', () => {
  for (const look of ['portrait', 'poster']) {
    const l = photoPicture(BUSY, { look }).look;
    for (const c of l.colors.slice(1)) assert.ok(y709(c) <= 85.6, `${look}: dark ${c}`);
    for (const c of l.light.slice(1)) assert.ok(y709(c) >= 224.4, `${look}: tint ${c}`);
    assert.equal(l.safe.light, undefined, 'the safe look has no tints');
    for (const c of l.safe.colors.slice(1)) assert.ok(y601(c) <= 25.6, `${look}: safe dark ${c}`);
    assert.deepEqual(l.safe.tintBase, l.tintBase, 'the same colours underneath');
  }
  const g = photoPicture(BUSY, { look: 'graphic', ink: '#133B5C' }).look;
  assert.equal(g.light, undefined, 'graphic is one ink');
  assert.equal(g.ink, '#133B5C');
});

test('a large flat area keeps a grain: about one module in ten of its inside is the other tone', () => {
  const half = photo((x) => (x < 0.5 ? [255, 255, 255] : [20, 20, 20]));
  const pic = photoPicture(half, { look: 'graphic' });
  const code = encodeVariant(LINK, 16, 0, { mode: 'auto', picture: pic });
  const n = code.size;
  let other = 0, all = 0;
  // the inside of the white half, clear of the finders and the timing row and column
  for (let r = 16; r < n - 16; r++) for (let c = 9; c < n / 2 - 8; c++) { all++; other += code.modules[r * n + c]; }
  const share = other / all;
  assert.ok(share > 0.05 && share < 0.25, `dark share inside the white half: ${share.toFixed(3)}`);
});

test('a blank photo is a light picture, not a black square', () => {
  const blank = photoPicture(photo(() => [255, 255, 255]), { look: 'poster' });
  const t = blank.baseFor(81);
  const dark = t.dark.reduce((a, b) => a + b, 0);
  assert.equal(dark, 0, 'nothing in it wants to be dark');
});

test('every look\'s best code reads back; the safe look reads through the grainy camera', async () => {
  for (const [name, px] of [['busy', BUSY], ['flat', FLAT]]) {
    for (const look of PHOTO_LOOKS) {
      const pic = photoPicture(px, { look });
      const codes = Array.from({ length: 12 }, (_, k) => encodeVariant(LINK, 16, k, { mode: 'auto', picture: pic }))
        .sort((a, b) => b.likeness - a.likeness || a.variant - b.variant);
      assert.equal(await reads(codes[0], pic.look), LINK, `${name} ${look}: the best reads`);
      // the page's promise: some variant passes the grainy camera, tinted or (failing that) safe
      let ok = false;
      for (const c of codes) if ((await reads(c, pic.look, { grain: 32 })) === LINK || (await reads(c, pic.look.safe || pic.look, { grain: 32 })) === LINK) { ok = true; break; }
      assert.ok(ok, `${name} ${look}: a variant reads through grain`);
    }
  }
});

// vines of two dark colours over a pale ground: at 137 modules its safe look needs its darks near black
// (luma 25: 3 of 12 variants read through grain; at luma 60, none did)
const VINES = photo((x, y) => (Math.sin(x * 9 + y * 4) > 0.2 ? [[38, 92, 34], [92, 66, 34]][Math.floor(y * 2)] : [234, 240, 200]));
test('at 137 modules too, a photo\'s safe look has a variant that reads through grain', async () => {
  const pic = photoPicture(VINES, { look: 'poster' });
  let ok = false;
  for (let k = 0; k < 12 && !ok; k++) {
    const c = encodeVariant(LINK, 30, k, { mode: 'exact', picture: pic });
    ok = (await reads(c, pic.look.safe, { grain: 32 })) === LINK;
  }
  assert.ok(ok);
});

test('Portrait is solved for the photo\'s tones: closer to the photo than the plain solve, and its variants differ', () => {
  const pic = photoPicture(BUSY, { look: 'portrait' }), n = 4 * 16 + 17, base = pic.baseFor(n);
  assert.equal(base.shaded, true);
  const shaded = encodeVariant(LINK, 16, 0, { mode: 'exact', picture: pic });
  // the same outlines and order, solved plainly (no tone)
  const plain = encodeAtVersion(LINK, 16, () => ({ ...base, tone: null, ties: 'light-scatter', seed: 0 }));
  const blurDark = (() => { const t = Float64Array.from(base.tone, (v) => 1 - v); return t; })();
  // photoLikeness wants the photo blurred as encodeAtVersion blurs it: compare the two codes' own scores
  assert.ok(shaded.likeness > photoLikeness(n, plain.modules, blurTwiceForTest(n, blurDark)), 'closer to the photo');
  const v1 = encodeVariant(LINK, 16, 1, { mode: 'exact', picture: pic });
  let differ = 0;
  for (let p = 0; p < n * n; p++) differ += shaded.modules[p] !== v1.modules[p];
  assert.ok(differ / (n * n) > 0.1, `variants 0 and 1 differ in ${(100 * differ / (n * n)).toFixed(1)} % of modules`);
});
// the blur encodeAtVersion applies to the photo before comparing (1 4 6 4 1, twice over)
function blurTwiceForTest(n, a) {
  const K = [1, 4, 6, 4, 1];
  let cur = a;
  for (let pass = 0; pass < 2; pass++) {
    const t = new Float64Array(n * n), o = new Float64Array(n * n);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { let s = 0, w = 0; for (let i = -2; i <= 2; i++) { const xx = x + i; if (xx >= 0 && xx < n) { s += K[i + 2] * cur[y * n + xx]; w += K[i + 2]; } } t[y * n + x] = s / w; }
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { let s = 0, w = 0; for (let i = -2; i <= 2; i++) { const yy = y + i; if (yy >= 0 && yy < n) { s += K[i + 2] * t[yy * n + x]; w += K[i + 2]; } } o[y * n + x] = s / w; }
    cur = o;
  }
  return cur;
}

test('a shaded portrait is called a long link only when the link is long', async () => {
  const { autoVersion } = await import('../src/core/code.js');
  const S = 384, data = new Uint8ClampedArray(S * S * 4);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const i = (y * S + x) * 4, v = 40 + 170 * (x / S) + 30 * Math.sin(y / 20); data[i] = v; data[i + 1] = v * 0.9; data[i + 2] = v * 0.8; data[i + 3] = 255; }
  const picture = photoPicture({ data, width: S, height: S }, { look: 'portrait' });
  const ordinary = autoVersion('https://github.com/NickCason/tessera', { picture });
  assert.deepEqual([ordinary.version, ordinary.longLink], [16, false]);
  assert.equal(autoVersion('https://example.com/' + 'a'.repeat(400), { picture }).longLink, true);
});
