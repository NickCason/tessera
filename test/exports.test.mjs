// Export tests: frames, one colour, the PDF and the DXF. Each output is read back as a phone would:
// the PDF rendered by poppler (when it is installed), the DXF's outlines filled even-odd, both by ZXing.
// Run: node --test test/
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeCode, MARK_LOOK, midnight } from '../src/core/code.js';
import { scene, toSVG, STYLES } from '../src/core/render.js';
import { framed, oneColour, BAND, BLACK, CAPTION_MAX } from '../src/core/frame.js';
import { toPDF } from '../src/core/pdf.js';
import { outlines, toDXF } from '../src/core/outline.js';
import { SHAPES } from '../src/core/mark.js';
import { readBarcodes, prepareZXingModule } from 'zxing-wasm/reader';

prepareZXingModule({ overrides: { wasmBinary: readFileSync(new URL('../node_modules/zxing-wasm/dist/reader/zxing_reader.wasm', import.meta.url)) } });
const TEXT = 'https://www.example.org/';
const code = makeCode(TEXT);
const plain = (style = 'liquid', look = MARK_LOOK) => scene(code, code.cls, look, { border: 4, style });
const ascii = (bytes) => Buffer.from(bytes).toString('latin1');

// Closed polygons filled even-odd onto a white page, px a module, as a greyscale PGM for the reader.
function pgmOf(polys, W, H, px = 6) {
  const w = W * px, h = H * px, g = new Uint8Array(w * h).fill(255);
  for (let row = 0; row < h; row++) {
    const y = (row + 0.5) / px, xs = [];
    for (const p of polys) for (let i = 0, n = p.length / 2; i < n; i++) {
      const j = (i + 1) % n, y0 = p[2 * i + 1], y1 = p[2 * j + 1];
      if ((y0 <= y) !== (y1 <= y)) xs.push(p[2 * i] + ((y - y0) * (p[2 * j] - p[2 * i])) / (y1 - y0));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2)
      for (let col = Math.max(0, Math.ceil(xs[k] * px - 0.5)); col < w && col + 0.5 < xs[k + 1] * px; col++) g[row * w + col] = 0;
  }
  return new Uint8Array([...Buffer.from(`P5\n${w} ${h}\n255\n`), ...g]);
}
const readImage = async (bytes, invert = false) => {
  const r = await readBarcodes(new Blob([bytes]), { formats: ['QRCode'], tryHarder: true, tryInvert: invert, maxNumberOfSymbols: 1 });
  return r.length ? r[0].text : null;
};

test('a frame adds a band under the code: the code and its quiet zone untouched, the band in ink', () => {
  const sc = plain();
  const f = framed(sc, { caption: 'Scan for the manual' });
  const B = Math.max(6, Math.round(sc.W * BAND));
  assert.equal(f.W, sc.W);
  assert.equal(f.H, sc.W + B);
  assert.deepEqual(f.layers.slice(0, sc.layers.length), sc.layers, 'the code\'s layers come first, unchanged');
  const band = f.layers[sc.layers.length];
  assert.equal(band.role, 'band');
  assert.equal(band.fill, MARK_LOOK.ink);
  assert.deepEqual(band.shapes, [{ t: 'rect', x: 0, y: sc.W, w: sc.W, h: B }]);
  // everything knocked out (the mark, the caption) lies inside the band, in the paper's colour
  for (const l of f.layers.slice(sc.layers.length + 1)) {
    assert.equal(l.role, 'knockout');
    assert.equal(l.fill, MARK_LOOK.paper);
    for (const s of l.shapes) for (let i = 0; i < s.pts.length; i += 2) {
      assert.ok(s.pts[i] > 0 && s.pts[i] < sc.W && s.pts[i + 1] > sc.W && s.pts[i + 1] < f.H, 'inside the band');
    }
  }
  assert.match(toSVG(f), new RegExp(`viewBox="0 0 ${f.W} ${f.H}"`));
  // the caption is kept to its limit; an empty one leaves the mark alone in the band
  assert.equal(framed(sc, { caption: 'x'.repeat(60) }).frame.caption.length, CAPTION_MAX);
  assert.equal(framed(sc, { caption: '  ' }).layers.length, sc.layers.length + 1, 'the band alone: Tessera puts no mark in it');
  assert.equal(framed(sc, { caption: '  ', mark: true }).layers.length, sc.layers.length + 1 + SHAPES.length, 'the band and the mark\'s shapes, when asked');
  // Reversed turns the band over too: white band, black words
  const m = framed(plain('liquid', midnight(MARK_LOOK)), { caption: 'Scan me' });
  assert.equal(m.layers.find((l) => l.role === 'band').fill, midnight(MARK_LOOK).ink);
  assert.equal(m.layers.at(-1).fill, midnight(MARK_LOOK).paper);
});

test('one colour: every part in black (white on Reversed\'s black)', () => {
  const one = oneColour(MARK_LOOK);
  assert.ok(one.colors.every((c) => c === null || c === BLACK));
  assert.equal(one.ink, BLACK); assert.equal(one.ring, BLACK);
  assert.deepEqual(one.pupils, [BLACK, BLACK, BLACK]);
  assert.equal(one.paper, MARK_LOOK.paper);
  const night = oneColour(midnight(MARK_LOOK));
  assert.ok(night.colors.every((c) => c === null || c === midnight(MARK_LOOK).ink));
  const fills = new Set(plain('liquid', one).layers.map((l) => l.fill));
  assert.deepEqual([...fills], [BLACK]);
});

test('PDF: the page is the label at the width asked, the file is well formed and the same every time', () => {
  const f = framed(plain('molten'), { caption: 'Scan me' });
  const a = toPDF(f, { widthMm: 40, title: 'QR code for ' + TEXT });
  const b = toPDF(f, { widthMm: 40, title: 'QR code for ' + TEXT });
  assert.deepEqual(a, b, 'same scene, same bytes');
  const s = ascii(a);
  assert.ok(s.startsWith('%PDF-1.4\n') && s.endsWith('%%EOF\n'));
  const box = s.match(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/).slice(1).map(Number);
  const pt = (mm) => (mm * 72) / 25.4;
  assert.ok(Math.abs(box[0] - pt(40)) < 0.01, `width ${box[0]} pt`);
  assert.ok(Math.abs(box[1] - pt(40) * (f.H / f.W)) < 0.01, `height ${box[1]} pt`);
  // every cross-reference points at its object, and startxref at the table
  const xref = Number(s.match(/startxref\n(\d+)\n/)[1]);
  assert.equal(s.slice(xref, xref + 4), 'xref');
  const offsets = [...s.slice(xref).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
  offsets.forEach((o, i) => assert.equal(s.slice(o, o + `${i + 1} 0 obj`.length), `${i + 1} 0 obj`));
  const len = Number(s.match(/\/Length (\d+) >>\nstream\n/)[1]);
  const start = s.indexOf('stream\n') + 7;
  assert.equal(s.slice(start + len, start + len + 9), 'endstream');
  // a title beyond ASCII is written as UTF-16BE
  assert.ok(ascii(toPDF(plain(), { widthMm: 30, title: 'Café ☕' })).includes('/Title <FEFF00430061006600E900202615>'));
});

const poppler = (() => { try { execFileSync('pdftoppm', ['-v'], { stdio: 'ignore' }); return true; } catch { return false; } })();
test('PDF: rendered by poppler, every style (framed, Midnight, one colour too) reads back as the link', { skip: !poppler && 'pdftoppm is not installed' }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'tessera-pdf-'));
  const cases = STYLES.map((style) => [style, plain(style), false]);
  cases.push(['framed', framed(plain('liquid'), { caption: 'Scan for the manual' }), false]);
  cases.push(['midnight', framed(plain('molten', midnight(MARK_LOOK)), { caption: 'Scan me' }), true]);
  cases.push(['one colour', framed(plain('dots', oneColour(MARK_LOOK)), { caption: 'CP-101' }), false]);
  for (const [name, sc, inverted] of cases) {
    const file = join(dir, 'c.pdf');
    writeFileSync(file, toPDF(sc, { widthMm: 40 }));
    execFileSync('pdftoppm', ['-r', '300', '-png', '-singlefile', file, join(dir, 'c')]);
    assert.equal(await readImage(readFileSync(join(dir, 'c.png')), inverted), TEXT, name);
  }
});

test('DXF: one outline for overlapping shapes; filled even-odd, every style reads back as the link', async () => {
  const cases = STYLES.map((style) => [style, plain(style)]);
  cases.push(['framed', framed(plain('liquid'), { caption: 'Scan for the manual' })]);
  cases.push(['midnight, framed', framed(plain('molten', midnight(MARK_LOOK)), { caption: 'Scan me' })]);
  for (const [name, sc] of cases) {
    const polys = outlines(sc);
    assert.equal(await readImage(pgmOf(polys, sc.W, sc.H)), TEXT, name);
  }
  // a liquid code's discs and bridges merge: far fewer outlines than shapes
  const sc = plain('liquid');
  const shapes = sc.layers.reduce((n, l) => n + l.shapes.length, 0);
  assert.ok(outlines(sc).length < shapes / 5, 'merged');
  // the file: R12, millimetres, one closed polyline an outline, all inside the label
  const polys = outlines(sc);
  const dxf = toDXF(polys, { W: sc.W, H: sc.H, widthMm: 40 });
  assert.ok(dxf.startsWith('0\r\nSECTION\r\n2\r\nHEADER\r\n') && dxf.endsWith('0\r\nEOF\r\n'));
  assert.match(dxf, /\$ACADVER\r\n1\r\nAC1009/);
  assert.equal(dxf.match(/\r\nPOLYLINE\r\n/g).length, polys.length);
  const xs = [...dxf.matchAll(/\r\n10\r\n([-\d.]+)\r\n20\r\n([-\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
  assert.ok(xs.every(([x, y]) => x >= 0 && x <= 40 && y >= 0 && y <= 40), 'inside the 40 mm label');
  assert.equal(toDXF(polys, { W: sc.W, H: sc.H, widthMm: 40 }), dxf, 'the same every time');
});

test('On black: the label on a dark ground, the code untouched on its own white tile, inside a surround', async () => {
  const { surround, SURROUND } = await import('../src/core/frame.js');
  const sc = framed(plain('liquid'), { caption: 'Scan me' });
  const m = surround(sc, { colour: MARK_LOOK.ink });
  assert.equal(m.W, sc.W + 2 * SURROUND);
  assert.equal(m.H, sc.H + 2 * SURROUND);
  assert.equal(m.paper, MARK_LOOK.ink);
  assert.equal(m.offset, SURROUND);
  assert.equal(m.inner, sc, 'the label inside, for the DXF');
  assert.equal(m.layers[0].role, 'tile');
  assert.equal(m.layers[0].fill, sc.paper, 'the tile is the code\'s own white');
  // every shape of the label moved in by the surround, nothing else changed
  const first = (l) => l.shapes[0];
  sc.layers.forEach((l, i) => {
    const a = first(l), b = first(m.layers[i + 1]);
    if (a.t === 'circle') assert.deepEqual([b.cx, b.cy], [a.cx + SURROUND, a.cy + SURROUND]);
    else if (a.t === 'poly') assert.equal(b.pts[0], a.pts[0] + SURROUND);
    else assert.deepEqual([b.x, b.y, b.w, b.h], [a.x + SURROUND, a.y + SURROUND, a.w, a.h]);
  });
});

test('files made from a label: the PDF is the whole label, the DXF only the code, both at true size', async () => {
  const { MAKE, drawLabel } = await import('../src/app/files.js');
  const { toPDF } = await import('../src/core/pdf.js');
  const { makeCode, MARK_LOOK, NIGHT } = await import('../src/core/code.js');
  const code = makeCode('https://example.com/feedback', { mode: 'exact' });
  const label = { code, look: MARK_LOOK, opts: { border: 4, style: 'liquid', solid: false }, frame: { band: true, caption: 'Scan me', ground: NIGHT } };
  const sc = drawLabel(label);
  assert.ok(sc.inner && sc.H > sc.W, 'on black, with a band');
  assert.deepEqual(MAKE.pdf({ ...label, widthMm: 40, title: 't' }).bytes, toPDF(sc, { widthMm: 40, title: 't' }));
  const dxf = new TextDecoder().decode(MAKE.dxf({ ...label, widthMm: 40 }).bytes);
  const max = Number(dxf.match(/\$EXTMAX\r\n10\r\n([\d.]+)/)[1]);
  assert.ok(Math.abs(max - (40 * sc.inner.W) / sc.W) < 0.001, `the code cut ${max} mm wide of a 40 mm label`);
  const sheet = MAKE.sheet({ labels: [{ ...label, tag: 'One' }, { ...label, tag: 'Two' }], sheet: 'letter', widthMm: 40, title: 's' });
  assert.ok(sheet.pages === 1 && sheet.perPage > 2 && sheet.bytes.length > 1000);
});
