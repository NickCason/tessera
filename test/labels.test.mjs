// Label printers and label stock: whole dots a module, a one-bit PNG and ZPL that hold the same code,
// the kerf allowance, and Avery 5160 laid out so every label's code reads. Run: node --test test/
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fitDots, labelFiles, LABEL_SIZES } from '../src/core/labels.js';
import { STOCK, stockFrom, stockSheetPDF } from '../src/core/pdf.js';
import { outlines, dotsOf } from '../src/core/outline.js';
import { textOutline } from '../src/core/batch.js';
import { makeCode, MARK_LOOK } from '../src/core/code.js';
import { scene } from '../src/core/render.js';
import { framed } from '../src/core/frame.js';
import { readBarcodes, prepareZXingModule } from 'zxing-wasm/reader';

prepareZXingModule({ overrides: { wasmBinary: readFileSync(new URL('../node_modules/zxing-wasm/dist/reader/zxing_reader.wasm', import.meta.url)) } });
const text = 'https://www.example.org/manuals/cp-101';
const code = makeCode(text);
const W = code.size + 8;
const label = (look = MARK_LOOK, style = 'liquid') => scene(code, code.cls, look, { border: 4, style });
const size = (key) => LABEL_SIZES.find((l) => l.key === key);

test('label printers: whole dots a module, centred; too small says so', () => {
  const one = LABEL_SIZES.find((l) => l.key === '1x1');
  const f = fitDots(W, W, one, 300);
  assert.equal(f.Wd, 300); assert.equal(f.Hd, 300);
  assert.equal(f.k, Math.floor(300 / W));
  assert.equal(f.x, Math.floor((300 - W * f.k) / 2));
  assert.ok(f.ok);
  assert.equal(fitDots(W, W, one, 203).ok, Math.floor(203 / W) >= 2);
  assert.equal(fitDots(81 + 8, 81 + 8, { w: 10, h: 10 }, 203).ok, false, 'a 10 mm label cannot hold 89 modules at 203 dpi');
});

test('the one-bit PNG: bit depth 1, its resolution recorded, and it reads as the link', async () => {
  const { fit, png } = labelFiles(label(), size('2x2'), 300);
  const dv = new DataView(png.buffer, png.byteOffset);
  assert.equal(dv.getUint32(16), fit.Wd); assert.equal(dv.getUint32(20), fit.Hd);
  assert.equal(png[24], 1, 'bit depth 1'); assert.equal(png[25], 0, 'greyscale');
  const at = Buffer.from(png).indexOf('pHYs');
  assert.equal(dv.getUint32(at + 4), Math.round(300 / 0.0254), 'pixels a metre for 300 dpi');
  const r = await readBarcodes(new Blob([png]), { formats: ['QRCode'], tryHarder: true });
  assert.equal(r[0]?.text, text);
  assert.equal(labelFiles(label(), { w: 10, h: 10 }, 203).png, undefined, 'too small: no file');
});

test('dots come from the shapes, not their colours: a pale logo colour prints as surely as black', () => {
  const pale = '#F2D16B', look = { ...MARK_LOOK, colors: MARK_LOOK.colors.map((c) => (c ? pale : c)), ink: pale, ring: pale, pupils: MARK_LOOK.pupils.map(() => pale) };
  assert.deepEqual(dotsOf(label(look), 3).bits, dotsOf(label(), 3).bits);
  // squares: each module exactly k by k dots
  const d = dotsOf(label(MARK_LOOK, 'squares'), 3), n = code.size;
  for (let y = 8; y < n - 8; y++) for (let x = 8; x < n - 8; x++)
    for (const [dx, dy] of [[0, 0], [2, 2]]) assert.equal(d.bits[((y + 4) * 3 + dy) * d.w + (x + 4) * 3 + dx], code.modules[y * n + x] ? 1 : 0);
});

test('ZPL: the same dots, where fitDots put them', () => {
  const sc = label(), { fit, zpl } = labelFiles(sc, size('1x1'), 300), d = dotsOf(sc, fit.k);
  assert.match(zpl, new RegExp(`^\\^XA\\n\\^PW${fit.Wd}\\n\\^LL${fit.Hd}\\n\\^LH0,0\\n\\^FO${fit.x},${fit.y}\\^GFA,`));
  const [, total, , rowBytes, hex] = zpl.match(/\^GFA,(\d+),(\d+),(\d+),([0-9A-F]+)\^FS\n\^XZ\n$/);
  assert.equal(hex.length, 2 * Number(total), 'two hex digits a byte, all on one line');
  const rows = Array.from({ length: hex.length / (2 * rowBytes) }, (_, y) => hex.slice(y * 2 * rowBytes, (y + 1) * 2 * rowBytes));
  assert.equal(rows.length, d.h); assert.equal(Number(total), Number(rowBytes) * d.h);
  for (let y = 0; y < d.h; y++) for (let x = 0; x < d.w; x++) {
    const byte = parseInt(rows[y].slice((x >> 3) * 2, (x >> 3) * 2 + 2), 16);
    assert.equal((byte >> (7 - (x & 7))) & 1, d.bits[y * d.w + x]);
  }
});

test('the kerf allowance: outlines drawn smaller all round by half the kerf', () => {
  const sc = scene(code, code.cls, MARK_LOOK, { border: 4, style: 'squares' });
  const area = (polys) => polys.reduce((sum, p) => { let a = 0; for (let i = 0, n = p.length / 2; i < n; i++) { const j = (i + 1) % n; a += p[2 * i] * p[2 * j + 1] - p[2 * j] * p[2 * i + 1]; } return sum + a / 2; }, 0);
  const full = Math.abs(area(outlines(sc))), shrunk = Math.abs(area(outlines(sc, { shrink: 0.1 })));
  assert.ok(shrunk < full * 0.95 && shrunk > full * 0.4, `area ${full.toFixed(0)} to ${shrunk.toFixed(0)}`);
});

const poppler = (() => { try { execFileSync('pdftoppm', ['-v'], { stdio: 'ignore' }); return true; } catch { return false; } })();
test('Avery 5160: 30 labels a page, each code reads; an alignment page; bad figures refused', { skip: !poppler && 'pdftoppm is not installed' }, async () => {
  const S = STOCK.avery5160;
  assert.ok(Math.abs(2 * S.left + 3 * S.label.w + 2 * (S.pitchX - S.label.w) - 215.9) < 0.01, 'fills the Letter width exactly');
  assert.ok(Math.abs(2 * S.top + 10 * S.pitchY - 279.4) < 0.01, 'and its height');
  const links = Array.from({ length: 31 }, (_, i) => `https://www.example.org/manuals/cp-${101 + i}`);
  const labels = links.map((l, i) => { const c = makeCode(l); return { scene: scene(c, c.cls, MARK_LOOK, { border: 4, style: 'liquid' }), tag: `CP-${101 + i}` }; });
  const sh = stockSheetPDF(labels, { stock: S, title: 't', contoursFor: textOutline });
  assert.equal(sh.perPage, 30); assert.equal(sh.pages, 2);
  assert.ok(sh.moduleMm > 0.3 && sh.moduleMm < 0.5, `modules ${sh.moduleMm.toFixed(2)} mm`);
  const dir = mkdtempSync(join(tmpdir(), 'tessera-stock-'));
  writeFileSync(join(dir, 's.pdf'), sh.bytes);
  execFileSync('pdftoppm', ['-r', '600', '-png', join(dir, 's.pdf'), join(dir, 'p')]);
  const found = new Set();
  for (const p of [1, 2]) for (const r of await readBarcodes(new Blob([readFileSync(join(dir, `p-${p}.png`))]), { formats: ['QRCode'], tryHarder: true, maxNumberOfSymbols: 40 })) found.add(r.text);
  assert.deepEqual([...found].sort(), links.slice().sort());
  assert.equal(stockSheetPDF([], { stock: S, contoursFor: textOutline, align: true }).pages, 1);
  // figures from Word: these make Avery 5160 again; a sheet that runs off the page is refused
  assert.deepEqual(stockFrom({ unit: 'in', page: 'letter', labelW: 2.625, labelH: 1, cols: 3, rows: 10, top: 0.5, side: 0.1875, pitchX: 2.75, pitchY: 1 }).label, S.label);
  assert.equal(stockFrom({ unit: 'in', page: 'letter', labelW: 3, labelH: 1, cols: 3, rows: 10, top: 0.5, side: 0.1875, pitchX: 3, pitchY: 1 }), null);
  assert.equal(stockFrom({ unit: 'mm', page: 'a4', labelW: 'x', labelH: 25, cols: 3, rows: 10, top: 5, side: 5, pitchX: 70, pitchY: 25 }), null);
});

test('round labels: each label, band and all, inside its circle; every code reads', { skip: !poppler && 'pdftoppm is not installed' }, async () => {
  // a made-up sheet of 2 in circles, 3 across and 4 down
  const stock = stockFrom({ unit: 'in', page: 'letter', labelW: 2, labelH: 2, cols: 3, rows: 4, top: 0.625, side: 0.375, pitchX: 2.625, pitchY: 2.5, round: true });
  const links = [101, 102, 103, 104].map((n) => `https://www.example.org/manuals/cp-${n}`);
  const labels = links.map((l, i) => { const c = makeCode(l); return { scene: framed(scene(c, c.cls, MARK_LOOK, { border: 4, style: 'liquid' }), { caption: `CP-${101 + i}` }), tag: `CP-${101 + i}` }; });
  const dir = mkdtempSync(join(tmpdir(), 'tessera-round-'));
  writeFileSync(join(dir, 'r.pdf'), stockSheetPDF(labels, { stock, title: 't', contoursFor: textOutline }).bytes);
  execFileSync('pdftoppm', ['-r', '100', '-gray', '-singlefile', join(dir, 'r.pdf'), join(dir, 'g')]);
  const pgm = readFileSync(join(dir, 'g.pgm')), head = pgm.toString('latin1', 0, 40).match(/^P5\s+(\d+)\s+(\d+)\s+255\s/);
  const [w, h] = [Number(head[1]), Number(head[2])], px = pgm.subarray(head[0].length);
  let outside = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (px[y * w + x] > 200) continue;                             // white enough: nothing printed here
    const inAny = [0, 1, 2].some((c) => [0, 1, 2, 3].some((r) => Math.hypot(x + 0.5 - (0.375 + c * 2.625 + 1) * 100, y + 0.5 - (0.625 + r * 2.5 + 1) * 100) <= 100));
    if (!inAny) outside++;
  }
  assert.equal(outside, 0, 'nothing printed outside a circle');
  execFileSync('pdftoppm', ['-r', '300', '-png', '-singlefile', join(dir, 'r.pdf'), join(dir, 'c')]);
  const read = await readBarcodes(new Blob([readFileSync(join(dir, 'c.png'))]), { formats: ['QRCode'], tryHarder: true, maxNumberOfSymbols: 12 });
  assert.deepEqual(read.map((r) => r.text).sort(), links);
});
