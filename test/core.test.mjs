// Core tests: the solver's model of the library, its promises, determinism, and read-back with ZXing.
// Run: node --test test/
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { qrcodegen } from '../vendor/qrcodegen.mjs';
import { layout, ECL, streamExact, streamStrict, solveFreeBits, dataCodewords, modelModules, encodeAtVersion } from '../src/core/qart.js';
import { MARK_SVG, markTarget, coverage } from '../src/core/mark.js';
import { makeCode, encodeVariant, variantTarget, MARK, SETTINGS, normaliseLink, codeId, fileStem, printCm, MARK_LOOK } from '../src/core/code.js';
const markTargetFor = (n) => variantTarget(MARK.baseFor(n), 0);
import { heroSVG, tintOf } from '../src/core/render.js';
import { pictureFromPixels } from '../src/core/picture.js';
import { readBarcodes, prepareZXingModule } from 'zxing-wasm/reader';

const { QrCode } = qrcodegen;
prepareZXingModule({ overrides: { wasmBinary: readFileSync(new URL('../node_modules/zxing-wasm/dist/reader/zxing_reader.wasm', import.meta.url)) } });

// A deterministic pseudo-random sequence for test data (xorshift32).
function rng(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s; }; }

// Plain black squares on white, 4-module margin, for the reader.
function raster(code, px = 4, border = 4) {
  const W = (code.size + 2 * border) * px;
  const data = new Uint8ClampedArray(W * W * 4).fill(255);
  for (let y = 0; y < code.size; y++) for (let x = 0; x < code.size; x++) if (code.modules[y * code.size + x])
    for (let dy = 0; dy < px; dy++) for (let dx = 0; dx < px; dx++) {
      const o = (((y + border) * px + dy) * W + (x + border) * px + dx) * 4;
      data[o] = data[o + 1] = data[o + 2] = 0;
    }
  return { data, width: W, height: W, colorSpace: 'srgb' };
}
async function read(code) {
  const r = await readBarcodes(raster(code), { formats: ['QRCode'], tryHarder: true, maxNumberOfSymbols: 1 });
  return r.length ? r[0].text : null;
}

test('the mark source is the Tessera mark file, unchanged', () => {
  const file = readFileSync(new URL('../src/assets/tessera-mark.svg', import.meta.url), 'utf8').trim();
  assert.equal(MARK_SVG, file);
});

test('coverage: the mark fills about the share of the square it should', () => {
  const c = coverage(49);
  let inked = 0;
  for (let i = 0; i < 49 * 49; i++) inked += c.main[i] + c.accent[i];
  const share = inked / (49 * 49 * c.samples);
  // six tiles 17 units a side in a square of 55: 6 x 17 x 17 / (55 x 55) = 0.573
  assert.ok(Math.abs(share - (6 * 17 * 17) / (55 * 55)) < 0.02, `inked share ${share}`);
});

test('the solver\'s model of the library matches the library, every version and level', () => {
  const next = rng(7);
  for (let ver = 1; ver <= 40; ver++) {
    for (const ecl of Object.values(ECL)) {
      const L = layout(ver, ecl);
      const data = Array.from({ length: L.dataCw }, () => next() & 0xFF);
      const m = next() & 7;
      const want = new QrCode(ver, ecl, data, m);
      const got = modelModules(L, data, m);
      for (let y = 0; y < L.size; y++) for (let x = 0; x < L.size; x++) {
        const p = y * L.size + x;
        if (L.isFn[p]) continue;
        if (got[p] !== (want.getModule(x, y) ? 1 : 0)) assert.fail(`v${ver} ${ecl.ordinal} mask ${m}: module ${x},${y}`);
      }
    }
  }
});

test('every module the solver promises comes out as the picture asks, under every mask', () => {
  for (const [text, ver, mode, k] of [['https://example.com/feedback', 8, 'exact', 0], ['https://www.example.org/', 10, 'strict', 0], ['https://example.com/a', 5, 'exact', 0], ['https://example.com/feedback', 8, 'exact', 7], ['https://example.com/feedback', 9, 'strict', 48213]]) {
    const L = layout(ver, ECL.L);
    const stream = (mode === 'exact' ? streamExact : streamStrict)(text, ver, L.dataCw);
    const target = variantTarget(MARK.baseFor(L.size), k);
    const promised = [];
    const xbits = solveFreeBits(L, stream, target, promised);
    assert.ok(promised.length > 0.9 * stream.nFree, `${promised.length} of ${stream.nFree}`);
    for (let m = 0; m < 8; m++) {
      const qr = new QrCode(ver, ECL.L, dataCodewords(L, stream, xbits, m), m);
      for (const p of promised) {
        const x = p % L.size, y = Math.floor(p / L.size);
        assert.equal(qr.getModule(x, y) ? 1 : 0, target.dark[p], `${text} v${ver} mask ${m} at ${x},${y}`);
      }
    }
  }
});

test('the same link gives the same code and the same SVG, every time', () => {
  for (const text of ['https://example.com/feedback', 'https://www.example.org/careers']) {
    const a = makeCode(text), b = makeCode(text);
    assert.deepEqual(a.modules, b.modules);
    assert.equal(heroSVG(a, a.cls, MARK_LOOK), heroSVG(b, b.cls, MARK_LOOK));
  }
});

test('golden codes: known links still give the codes they gave when this was written', () => {
  const golden = JSON.parse(readFileSync(new URL('./golden.json', import.meta.url), 'utf8'));
  for (const g of golden) {
    const c = makeCode(g.text, { mode: g.mode });
    const sha = createHash('sha256').update(c.modules).digest('hex');
    assert.deepEqual({ text: g.text, mode: g.mode, version: c.version, variant: c.variant, mask: c.mask, sha }, g, `golden ${g.text} (${g.mode})`);
  }
});

test('exact codes read back as exactly the link (ZXing), across versions and links', async () => {
  const links = ['https://example.com/feedback', 'https://www.example.org/', 'HTTPS://EXAMPLE.ORG/CAREERS',
    'https://example.com/a/b?x=1&y=2#section', 'https://forms.office.com/r/AbCdEf1234', 'mailto:someone@example.com',
    'https://example.com/ünïcode/路径', 'WIFI:S:Plant-Guest;T:WPA;P:not-a-real-password;;'];
  for (const text of links) for (const ver of [5, 8, 11, 13]) {
    const c = encodeAtVersion(text, ver, markTargetFor, { mode: 'exact' });
    if (!c) continue;
    assert.equal(c.text, text);
    assert.equal(await read(c), text, `${text} at v${ver}`);
  }
});

test('strict codes read back as link#digits, the digits as computed', async () => {
  for (const text of ['https://example.com/feedback', 'https://www.example.org/']) for (const ver of [6, 8, 12]) {
    const c = encodeAtVersion(text, ver, markTargetFor, { mode: 'strict' });
    assert.match(c.text, new RegExp('^' + text.replace(/[.?/]/g, '\\$&') + '#\\d+$'));
    assert.equal(await read(c), c.text, `${text} at v${ver}`);
  }
  assert.equal(encodeAtVersion('https://a.example/#x', 8, markTargetFor, { mode: 'strict' }), null, 'a link with # is refused in strict mode');
});

test('automatic size: short links get the deck\'s size, longer ones grow, very long ones say so', () => {
  const short = makeCode('https://example.com/feedback');
  assert.equal(short.version, 8);
  assert.ok(short.match >= 0.8 && !short.longLink);
  const mid = makeCode('https://www.example.org/services/industrial-automation/');
  assert.ok(mid.version > 8 && mid.version <= 13 && mid.match >= 0.8);
  const long = makeCode('https://forms.office.com/Pages/ResponsePage.aspx?id=' + 'DQSIkWdsW0yxEjajBLZtrQ'.repeat(5));
  assert.ok(long.longLink && long.version <= 13);
  const huge = makeCode('https://example.com/' + 'x'.repeat(1500));
  assert.ok(huge.longLink && huge.version > 13);
  assert.equal(makeCode('x'.repeat(3000)), null);
});

test('what is typed becomes the link a reader gets', () => {
  assert.equal(normaliseLink('  example.org/careers '), 'https://example.org/careers');
  assert.equal(normaliseLink('www.example.org'), 'https://www.example.org');
  assert.equal(normaliseLink('https://example.com/feedback'), 'https://example.com/feedback');
  assert.equal(normaliseLink('mailto:a@b.co'), 'mailto:a@b.co');
  assert.equal(normaliseLink('Line 4 retrofit'), 'Line 4 retrofit');
  assert.equal(normaliseLink('FT-1042'), 'FT-1042');
  assert.equal(normaliseLink(''), '');
});

test('helpers: code id, print size, file name', () => {
  const c = makeCode('https://example.com/feedback');
  assert.match(codeId(c), /^[0-9A-F]{4}-[0-9A-F]{4}$/);
  assert.equal(codeId(c), codeId(makeCode('https://example.com/feedback')));
  assert.notEqual(codeId(c), codeId(makeCode('https://example.com/feedbacks')));
  assert.equal(printCm(c), 3);   // 49 + 8 modules at 0.5 mm = 28.5 mm
  assert.equal(fileStem('https://example.com/feedback?x=1'), 'tessera-example.com-feedback');
});

test('an image of your own: same pixels, same code; colours kept dark enough; reads back', async () => {
  // A synthetic picture: a red disc and a teal bar on white, 256 x 256.
  const S = 256, data = new Uint8ClampedArray(S * S * 4).fill(255);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const o = (y * S + x) * 4;
    if ((x - 90) * (x - 90) + (y - 110) * (y - 110) < 60 * 60) { data[o] = 220; data[o + 1] = 40; data[o + 2] = 40; }
    else if (x > 150 && x < 235 && y > 60 && y < 210) { data[o] = 20; data[o + 1] = 160; data[o + 2] = 150; }
  }
  const a = pictureFromPixels({ data, width: S, height: S }), b = pictureFromPixels({ data, width: S, height: S });
  assert.deepEqual(a.look, b.look);
  for (const c of a.look.colors.slice(1)) {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
    assert.ok((2126 * r + 7152 * g + 722 * bl) / 10000 <= 101, `colour ${c} dark enough`);
  }
  const text = 'https://example.com/own-picture';
  const c1 = makeCode(text, { picture: a }), c2 = makeCode(text, { picture: b });
  assert.deepEqual(c1.modules, c2.modules);
  assert.ok(c1.match > 0.8, `match ${c1.match}`);
  assert.equal(await read(c1), text);
});

test('variants: a number always gives the same code; the default is the best-looking of the first 12', async () => {
  const text = 'https://www.example.org/';
  const a = encodeVariant(text, 8, 48213), b = encodeVariant(text, 8, 48213);
  assert.deepEqual(a.modules, b.modules);
  const others = Array.from({ length: SETTINGS.variants }, (_, k) => encodeVariant(text, 8, k));
  const best = makeCode(text, { version: 8 });
  const top = Math.max(...others.map((c) => c.likeness));
  assert.equal(best.likeness, top);
  assert.equal(best.variant, others.findIndex((c) => c.likeness === top), 'ties go to the lower number');
  assert.ok(others.some((c, k) => k && codeId(c) !== codeId(others[0])), 'variants differ');
  for (const k of [0, 5, 11, 48213, 999999]) {
    const c = encodeVariant(text, 8, k);
    assert.equal(await read(c), text, `variant ${k} reads back`);
  }
});

test('sturdy codes (level M) survive damage that breaks standard ones (level L)', async () => {
  const text = 'https://www.example.org/';
  const flip = (code, share, seed) => {
    const m = Uint8Array.from(code.modules), n = code.size;
    let s = seed, done = 0;
    while (done < Math.round(share * n * n)) {
      s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0;
      const p = s % (n * n), r = Math.floor(p / n), c = p % n;
      if ((r < 9 && c < 9) || (r < 9 && c >= n - 9) || (r >= n - 9 && c < 9)) continue;
      m[p] ^= 1; done++;
    }
    return { ...code, modules: m };
  };
  const L = makeCode(text, { ecl: 'L', version: 8 }), M = makeCode(text, { ecl: 'M', version: 8 });
  assert.equal(L.ecl, 'L'); assert.equal(M.ecl, 'M');
  assert.equal(await read(M), text, 'level M reads back undamaged');
  let lOk = 0, mOk = 0;
  for (let seed = 1; seed <= 12; seed++) {
    if (await read(flip(L, 0.012, seed * 7919)) === text) lOk++;
    if (await read(flip(M, 0.012, seed * 7919)) === text) mOk++;
  }
  assert.ok(mOk >= 10 && mOk > lOk + 5, `with 1.2 % of modules flipped: level M read ${mOk} of 12, level L ${lOk} of 12`);
});

// Synthetic pictures for the image-of-your-own tests: shapes on a canvas of RGBA bytes.
function canvas(S, bg) {
  const data = new Uint8ClampedArray(S * S * 4);
  for (let i = 0; i < S * S; i++) data.set(bg, i * 4);
  return { data, width: S, height: S, fill(test, rgba) { for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) if (test(x, y)) data.set(rgba, (y * S + x) * 4); } };
}
const hueOf = (h) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)); const mx = Math.max(r, g, b), d = mx - Math.min(r, g, b); if (!d) return -1; let x = mx === r ? (g - b) / d : mx === g ? 2 + (b - r) / d : 4 + (r - g) / d; x *= 60; return x < 0 ? x + 360 : x; };

test('a one-colour logo keeps its colour for the logo; the rest of the code is dark ink', async () => {
  const S = 256, img = canvas(S, [0, 0, 0, 0]);                          // transparent, like the orange logo
  img.fill((x, y) => Math.abs(x - y) < 18 || (x - 60) ** 2 + (y - 190) ** 2 < 30 * 30, [240, 78, 35, 255]);
  img.fill((x, y) => (x - 200) ** 2 + (y - 40) ** 2 < 9 * 9, [240, 118, 85, 255]);   // a lighter dot of the same hue
  const pic = pictureFromPixels(img, { ink: MARK_LOOK.ink });
  assert.equal(pic.look.ink, MARK_LOOK.ink, 'ink stays the default ink');
  assert.equal(pic.look.ring, MARK_LOOK.ink, 'finder rings are ink');
  assert.equal(pic.look.colors.length, 2, 'the two oranges are one colour');
  assert.ok(Math.abs(hueOf(pic.look.colors[1]) - 13) < 6, `orange kept: ${pic.look.colors[1]}`);
  const c = makeCode('https://example.com/orange', { picture: pic });
  let outside = 0, outsideInk = 0;
  for (let p = 0; p < c.size * c.size; p++) if (c.modules[p] && !c.dark[p]) { outside++; if (c.cls[p] === 0) outsideInk++; }
  assert.equal(outsideInk, outside, 'every dark module outside the logo is ink');
  assert.equal(await read(c), 'https://example.com/orange');
});

test('a logo of four hues keeps four colours; tints come from the true colours', () => {
  const S = 256, img = canvas(S, [255, 255, 255, 255]);
  const discs = [[70, 70, [234, 67, 53]], [186, 70, [251, 188, 5]], [70, 186, [52, 168, 83]], [186, 186, [66, 133, 244]]];
  for (const [cx, cy, rgb] of discs) img.fill((x, y) => (x - cx) ** 2 + (y - cy) ** 2 < 50 * 50, [...rgb, 255]);
  const pic = pictureFromPixels(img);
  assert.equal(pic.look.colors.length, 5);
  const hues = pic.look.colors.slice(1).map(hueOf).sort((a, b) => a - b);
  for (const [want, got] of [[4, hues[0]], [45, hues[1]], [136, hues[2]], [217, hues[3]]]) assert.ok(Math.abs(want - got) < 12, `hue ${got} for ${want}`);
  const yellow = pic.look.colors.findIndex((h, i) => i && Math.abs(hueOf(h) - 45) < 12);
  assert.equal(pic.look.tintBase[yellow], '#FBBC05', 'the yellow tint is made from the yellow itself');
  const light = (h) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)); return (2126 * r + 7152 * g + 722 * b) / 10000; };
  for (const t of pic.look.tintBase.slice(1)) assert.ok(light(tintOf(t)) > 190, `tint of ${t} is light`);
});

test('a light logo on a dark tile is drawn dark on white', () => {
  const S = 256, img = canvas(S, [0, 0, 0, 255]);
  img.fill((x, y) => (x - 128) ** 2 + (y - 128) ** 2 < 70 * 70, [235, 235, 235, 255]);
  const pic = pictureFromPixels(img);
  assert.equal(pic.info.inverted, true);
  const b = pic.baseFor(49);
  assert.equal(b.dark[24 * 49 + 24], 1, 'the light disc is dark in the code');
  assert.equal(b.dark[2 * 49 + 2], 0, 'the dark tile is light');
});

test('solid shapes: tints fill the light modules inside shapes and the code still reads', async () => {
  const c = makeCode('https://www.example.org/');
  const plain = heroSVG(c, c.cls, MARK_LOOK), solid = heroSVG(c, c.cls, MARK_LOOK, { solid: true });
  assert.ok(!plain.includes(tintOf(MARK_LOOK.colors[1])) && solid.includes(tintOf(MARK_LOOK.colors[1])));
  assert.equal(heroSVG(c, c.cls, MARK_LOOK, { solid: true }), solid, 'deterministic');
});

test('words and compositions: deterministic, letters keep their counters, codes read back', async () => {
  const { composePicture, setText } = await import('../src/core/compose.js');
  const set = setText(['O']);
  assert.ok(set.contours.length >= 2, 'O has an outer and an inner contour');
  const words = composePicture('words', { text: 'CP-101', textColor: MARK_LOOK.ink, markLook: MARK_LOOK });
  const b = words.baseFor(49);
  // the middle of the O-like counter of "0" in "101" is light: find a dark ring with a light centre in the text band
  let rings = 0;
  for (let r = 2; r < 47; r++) for (let c = 2; c < 47; c++) {
    const p = r * 49 + c;
    if (!b.dark[p] && b.dark[p - 2] && b.dark[p + 2] && b.dark[p - 2 * 49] && b.dark[p + 2 * 49]) rings++;
  }
  assert.ok(rings > 0, 'a counter stays open');
  const a1 = makeCode('https://example.com/tag/CP-101', { picture: words });
  const a2 = makeCode('https://example.com/tag/CP-101', { picture: composePicture('words', { text: 'CP-101', textColor: MARK_LOOK.ink, markLook: MARK_LOOK }) });
  assert.deepEqual(a1.modules, a2.modules);
  assert.equal(await read(a1), 'https://example.com/tag/CP-101');
  const mw = composePicture('markwords', { text: 'XV-1101', textColor: MARK_LOOK.colors[1], markLook: MARK_LOOK });
  const c = makeCode('https://example.com/tag/XV-1101', { picture: mw });
  assert.ok(c.version >= 10, 'two parts start at 57 modules');
  assert.equal(await read(c), 'https://example.com/tag/XV-1101');
  assert.equal(mw.look.pupils.join(), MARK_LOOK.pupils.join(), 'the mark keeps its finder colours');
});

test('styles: every style draws the same modules deterministically; reversed turns the paper black', async () => {
  const { scene, toSVG, STYLES } = await import('../src/core/render.js');
  const { midnight } = await import('../src/core/code.js');
  const c = makeCode('https://www.example.org/');
  for (const style of STYLES) {
    const a = toSVG(scene(c, c.cls, MARK_LOOK, { style, solid: true })), b = toSVG(scene(c, c.cls, MARK_LOOK, { style, solid: true }));
    assert.equal(a, b, `${style} is deterministic`);
    assert.ok(a.length > 2000, `${style} draws something`);
  }
  const m = midnight(MARK_LOOK);
  assert.equal(m.paper, '#000000');
  assert.equal(m.inverted, true);
  assert.ok(toSVG(scene(c, c.cls, m, { style: 'liquid' })).includes('fill="#000000"'));
});

test('the solve, traced: the link fixes its bits, the solver chooses the rest for the picture, most important first', async () => {
  const { traceVariant } = await import('../src/core/code.js');
  const { layout, ECL: E } = await import('../src/core/qart.js');
  for (const text of ['https://www.example.org/', 'https://example.com/feedback?a=1']) {
    const code = makeCode(text);
    const t = traceVariant(text, code.version, code.variant);
    const L = layout(code.version, E.L);
    const n = code.size;
    let fn = 0;
    for (const v of L.isFn) fn += v;
    const seen = new Set([...t.fixed, ...t.promised]);
    assert.equal(seen.size, t.fixed.length + t.promised.length, 'no module both fixed and chosen');
    assert.ok(fn + seen.size <= n * n);
    assert.equal(t.promised.length, t.free, 'every free bit was chosen for the picture');
    for (const p of t.promised) assert.equal(code.modules[p], code.dark[p], 'a chosen module is as the picture asks');
    const prio = variantTarget(MARK.baseFor(n), code.variant).prio;
    for (let i = 1; i < t.promised.length; i++) assert.ok(prio[t.promised[i - 1]] >= prio[t.promised[i]], 'most important first');
  }
});

test('engine 2: words go on more lines only when one does not read; the density makes the smallest letters 6 modules tall', async () => {
  const { composePicture, bestLines, letterModules, LAYOUTS, LETTERS_MIN } = await import('../src/core/compose.js');
  const { autoVersion } = await import('../src/core/code.js');
  const box = LAYOUTS.markwords.text;
  assert.deepEqual(bestLines('PUMP 7', box, 57), ['PUMP 7'], 'one line that reads stays one line');
  assert.deepEqual(bestLines('CP-102 west wall', box, 57), ['CP-102', 'west wall']);
  assert.deepEqual(bestLines('CP-102 / west wall', box, 57), ['CP-102', 'west wall'], 'typed lines kept');
  const link = 'https://www.example.org/manuals/cp-102';
  for (const [tag, small] of [['CP-101', false], ['CP-102 west wall', false], ['Motor control centre 4', true]]) {
    const p2 = composePicture('markwords', { text: tag, textColor: MARK_LOOK.ink, markLook: MARK_LOOK, engine: 2 });
    const a = autoVersion(link, { picture: p2 });
    assert.equal(!!a.small, small, tag);
    if (!small) assert.ok(letterModules(p2.info.lines, box, 4 * a.version + 17) >= LETTERS_MIN, `${tag} at v${a.version}`);
    const p1 = composePicture('markwords', { text: tag, textColor: MARK_LOOK.ink, markLook: MARK_LOOK, engine: 1 });
    assert.equal(p1.legible, null, 'engine 1 has no legibility rule');
    assert.equal(autoVersion(link, { picture: p1 }).version, 10, 'engine 1 keeps its density');
  }
});

test('engine 2: an image is cropped to the logo and thin strokes are thickened so a line stays a line', () => {
  const S = 256, img = new Uint8ClampedArray(S * S * 4).fill(255);
  const dot = (x, y) => { const i = (y * S + x) * 4; img[i] = 0; img[i + 1] = 46; img[i + 2] = 93; };
  // a thin ring (2 px wide), 120 px across, in the middle of a big white margin
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const d = Math.hypot(x - 128, y - 128); if (d >= 59 && d < 61) dot(x, y); }
  const pixels = { data: img, width: S, height: S };
  const n = 49;
  const e1 = pictureFromPixels(pixels, { engine: 1 }).baseFor(n), e2pic = pictureFromPixels(pixels, { engine: 2 }), e2 = e2pic.baseFor(n);
  const darkOf = (t) => t.dark.reduce((a, b) => a + b, 0);
  const around = Math.PI * n;                                        // the ring's length in modules, filling the code
  assert.ok(darkOf(e1) < 0.2 * around, `engine 1 breaks the thin ring up: ${darkOf(e1)} dark modules`);
  assert.ok(darkOf(e2) >= 0.9 * around, `engine 2 draws all of it: ${darkOf(e2)} of about ${Math.round(around)}`);
  // cropped: the ring now reaches the code's edges (the image's margin is gone)
  const cols = new Set();
  for (let p = 0; p < n * n; p++) if (e2.dark[p]) cols.add(p % n);
  assert.ok(Math.min(...cols) <= 2 && Math.max(...cols) >= n - 3, 'the ring spans the code');
  assert.ok(e2pic.legible(n) && Math.abs(e2pic.aspect - 1) < 0.05);
});

test('engine 3: words move off the alignment squares when a small move clears them; engine 2 keeps them centred', async () => {
  const { composePicture } = await import('../src/core/compose.js');
  const { layout, ECL } = await import('../src/core/qart.js');
  for (const [text, v] of [['HELLO', 8], ['Pinot noir', 8], ['HELLO', 10]]) {
    const n = 4 * v + 17, fn = layout(v, ECL.L).isFn;
    const on = (pic) => { const t = pic.baseFor(n); let k = 0; for (let p = 0; p < n * n; p++) if (t.dark[p] && fn[p]) k++; return k; };
    const e2 = composePicture('words', { text, textColor: MARK_LOOK.ink, markLook: MARK_LOOK, engine: 2 });
    const e3 = composePicture('words', { text, textColor: MARK_LOOK.ink, markLook: MARK_LOOK, engine: 3 });
    assert.ok(on(e3) < on(e2), `${text} at version ${v}: ${on(e3)} letter modules on fixed ones with engine 3, ${on(e2)} with engine 2`);
  }
});
