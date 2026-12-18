// Batch tests: reading rows as people paste them, file names, the index, and the sheet of labels.
// Run: node --test test/
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseRows, fileNames, manifestCSV, textOutline, looksLikeLink, MAX_ROWS } from '../src/core/batch.js';
import { makeCode, MARK_LOOK } from '../src/core/code.js';
import { scene } from '../src/core/render.js';
import { framed } from '../src/core/frame.js';
import { sheetPDF } from '../src/core/pdf.js';
import { readBarcodes, prepareZXingModule } from 'zxing-wasm/reader';

prepareZXingModule({ overrides: { wasmBinary: readFileSync(new URL('../node_modules/zxing-wasm/dist/reader/zxing_reader.wasm', import.meta.url)) } });

test('rows: tabs from a spreadsheet, CSV with quotes, either column order, a header, bad rows said', () => {
  const { rows, skipped } = parseRows([
    'Tag\tLink',                                                   // a header: left out quietly
    'CP-101\thttps://www.example.org/manuals/cp-101',
    '"CP-102, west wall",https://www.example.org/manuals/cp-102',
    'www.example.org/careers',                                  // a link alone: no tag, https added
    'https://example.com/feedback; Feedback',                        // link first, semicolon
    '',
    'just words here',                                             // no link
  ].join('\r\n'));
  assert.deepEqual(rows, [
    { line: 2, tag: 'CP-101', link: 'https://www.example.org/manuals/cp-101' },
    { line: 3, tag: 'CP-102, west wall', link: 'https://www.example.org/manuals/cp-102' },
    { line: 4, tag: '', link: 'https://www.example.org/careers' },
    { line: 5, tag: 'Feedback', link: 'https://example.com/feedback' },
  ]);
  assert.deepEqual(skipped, [{ line: 7, text: 'just words here', why: 'no link in this row' }]);
  assert.ok(looksLikeLink('example.org') && looksLikeLink('http://10.0.0.5/hmi') && !looksLikeLink('CP-101') && !looksLikeLink('a b.com'));
  const many = parseRows(Array.from({ length: MAX_ROWS + 3 }, (_, i) => `T${i},https://x.example/${i}`).join('\n'));
  assert.equal(many.rows.length, MAX_ROWS);
  assert.equal(many.skipped.length, 3);
  assert.match(many.skipped[0].why, /limit/);
});

test('file names: safe on every system, never two alike, the link when there is no tag', () => {
  const names = fileNames([
    { tag: 'CP-102, west wall', link: 'https://a.example/' },
    { tag: 'Pump/Motor #3: Café', link: 'https://a.example/' },
    { tag: 'cp-102 WEST wall', link: 'https://a.example/' },
    { tag: '', link: 'https://www.example.org/careers' },
    { tag: '...', link: 'https://www.example.org/careers' },
  ]);
  assert.deepEqual(names, ['CP-102 west wall', 'Pump Motor 3 Cafe', 'cp-102 WEST wall-2', 'tessera-www.example.org-careers', 'tessera-www.example.org-careers-2']);
});

test('the index: one row a code, quoted where a spreadsheet needs it', () => {
  const text = manifestCSV([{ tag: 'CP-102, "west"', link: 'https://a.example/?a=1,2', file: 'f', id: '1234-ABCD', size: 57, variant: 3, likeness: 41, scan: '6 of 6', check: 'A SharePoint link' }]);
  assert.equal(text, 'tag,link,file,code id,modules,variant,likeness,scan test,link check\r\n"CP-102, ""west""","https://a.example/?a=1,2",f,1234-ABCD,57,3,41,6 of 6,A SharePoint link\r\n');
});

const poppler = (() => { try { execFileSync('pdftoppm', ['-v'], { stdio: 'ignore' }); return true; } catch { return false; } })();
test('the sheet: as many pages as it takes, every label reads back as its link', { skip: !poppler && 'pdftoppm is not installed' }, async () => {
  const links = Array.from({ length: 20 }, (_, i) => `https://www.example.org/manuals/cp-${101 + i}`);
  const labels = links.map((l, i) => {
    const code = makeCode(l);
    return { scene: framed(scene(code, code.cls, MARK_LOOK, { border: 4, style: 'liquid' }), { caption: `CP-${101 + i}` }), tag: `CP-${101 + i}` };
  });
  const sh = sheetPDF(labels, { sheet: 'letter', widthMm: 35, title: 'test', contoursFor: textOutline });
  assert.equal(sh.perPage, sh.cols * sh.rows);
  assert.equal(sh.pages, Math.ceil(20 / sh.perPage));
  assert.ok(sh.pages >= 2, `${sh.pages} pages of ${sh.perPage}`);
  assert.deepEqual(sheetPDF(labels, { sheet: 'letter', widthMm: 35, title: 'test', contoursFor: textOutline }).bytes, sh.bytes, 'the same every time');
  const dir = mkdtempSync(join(tmpdir(), 'tessera-sheet-'));
  writeFileSync(join(dir, 's.pdf'), sh.bytes);
  const info = execFileSync('pdfinfo', [join(dir, 's.pdf')], { encoding: 'utf8' });
  assert.match(info, new RegExp(`Pages:\\s+${sh.pages}\\b`));
  assert.match(info, /612 x 792 pts/);
  execFileSync('pdftoppm', ['-r', '300', '-png', join(dir, 's.pdf'), join(dir, 'p')]);
  const found = new Set();
  for (let p = 1; p <= sh.pages; p++) {
    const png = readFileSync(join(dir, `p-${p}.png`));
    const r = await readBarcodes(new Blob([png]), { formats: ['QRCode'], tryHarder: true, maxNumberOfSymbols: 40 });
    for (const x of r) found.add(x.text);
  }
  assert.deepEqual([...found].sort(), links.slice().sort());
});
