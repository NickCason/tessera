// End to end, in Chromium: the built page (dist/) and the single offline file.
// Run after `npm run build`:  npm run e2e   (PLAYWRIGHT=<path to a playwright package> if not installed here)
// - every request outside the page's own files fails the test (the page must need no network);
// - the photo code the page draws is byte for byte the code Node draws from the same pixels;
// - a photo with big flat pale areas gets small dots there, and reads in full colour; without them it is drawn
//   safe (no tints);
// - words, a logo, styles and backgrounds scan 6 of 6; the recipe makes the same code again;
// - the PNG reads back as the link; a batch makes a ZIP of codes that read; ScanLab and the quality report.
// The photos and the logo are drawn by the test itself.
import { createRequire } from 'node:module';
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { extname, join } from 'node:path';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
import { encodeVariant, codeId, SETTINGS } from '../src/core/code.js';
import { heroSVG } from '../src/core/render.js';
import { photoPicture } from '../src/core/photo.js';
import { MAKE } from '../src/app/files.js';
import { framingFrom, squareOf, adjust } from '../src/core/framing.js';
import { unzipSync } from 'fflate';
import { readBarcodes, prepareZXingModule } from 'zxing-wasm/reader';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const dist = new URL('../dist/', import.meta.url).pathname;
const shots = join(tmpdir(), 'tessera-e2e') + '/';
mkdirSync(shots, { recursive: true });
prepareZXingModule({ overrides: { wasmBinary: readFileSync(dist + 'zxing_reader.wasm') } });
const SAMPLE = readFileSync(new URL('../src/app/sample-photo.js', import.meta.url), 'utf8').match(/'(data:image\/jpeg;base64,[^']+)'/)[1];

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm',
  '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.txt': 'text/plain' };
const outside = [];
const serve = (origin) => (route) => {
  const url = route.request().url();
  if (!url.startsWith(origin)) { outside.push(url); return route.abort(); }
  const path = dist + (new URL(url).pathname.slice(1) || 'index.html');
  if (!existsSync(path)) return route.fulfill({ status: 404, body: 'not found' });
  return route.fulfill({ status: 200, contentType: TYPES[extname(path)] || 'application/octet-stream', body: readFileSync(path) });
};

let failures = 0;
const step = async (name, fn) => {
  try { await fn(); console.log('ok  ', name); } catch (e) { failures++; console.log('FAIL', name, '\n     ', e.message.split('\n').slice(0, 6).join('\n      ')); }
};
const CHIP = '#stateChip';
// Done: the chip says how it scanned and nothing is being scanned; test (a function of the page) holds.
const until = (page, test = () => true, arg = null, ms = 60000, chip = /^Scans, 6 of 6$/) => page.waitForFunction(([src, arg, chip]) => {
  if (!new RegExp(chip).test(document.querySelector('#stateChip').textContent)) return false;
  if (document.querySelector('#art').hasAttribute('data-scanning')) return false;
  return (0, eval)(`(${src})`)(arg);
}, [test.toString(), arg, chip.source], { timeout: ms });
// For until(): the code on screen is drawn as `w` (the art's label ends so). Self-contained: it runs in the page.
const DRAWN = (w) => (document.querySelector('#art').getAttribute('aria-label') || '').endsWith('drawn as ' + w);
const pick = (page, name, value) => page.click(`label:has(input[name="${name}"][value="${value}"])`);
const variantShown = async (page) => Number((await page.textContent('#variantLine')).match(/^Variant (\d+)/)[1]);
// asks: the code missed a scan test, so the page must ask first, and is told to save it anyway.
async function svgDownload(page, { asks = false } = {}) {
  const [dl] = await Promise.all([page.waitForEvent('download'), (async () => {
    await page.click('#dlSvg');
    assert.equal(await page.evaluate(() => document.querySelector('#saveDialog').open), asks, asks ? 'asks before saving' : 'saves without asking');
    if (asks) await page.click('#saveGo');
  })()]);
  return readFileSync(await dl.path(), 'utf8');
}
// The page's own way of reading a photo: cut to its middle square, drawn at 384 x 384 on white.
const pixelsIn = (page, src) => page.evaluate(async (src) => {
  const img = new Image(); img.src = src; await img.decode();
  const S = 384, c = document.createElement('canvas'); c.width = c.height = S;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, S, S);
  const w = img.naturalWidth || S, h = img.naturalHeight || S, side = Math.min(w, h);
  ctx.drawImage(img, (w - side) / 2, (h - side) / 2, side, side, 0, 0, S, S);
  const d = ctx.getImageData(0, 0, S, S).data;
  let bin = ''; for (let i = 0; i < d.length; i += 8192) bin += String.fromCharCode(...d.subarray(i, i + 8192));
  return btoa(bin);
}, src).then((b64) => ({ data: new Uint8ClampedArray(Buffer.from(b64, 'base64')), width: 384, height: 384 }));
// A PNG drawn by the page's canvas from a function of the context (for a photo or a logo to upload).
const pngFile = async (page, name, draw, W = 600, H = 600) => ({ name, mimeType: 'image/png', buffer: Buffer.from((await page.evaluate(([src, W, H]) => {
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  (0, eval)(`(${src})`)(c.getContext('2d'), W, H);
  return c.toDataURL('image/png');
}, [draw.toString(), W, H])).split(',')[1], 'base64') });
// Node's code for a photo: the best-looking of variants 0..11 at version 16, drawn as the page draws it.
function nodeSVG(pixels, text, { look = 'poster', ink = '#000000', variant = null, safe = false, screen = false, style = 'squares' } = {}) {
  const pic = photoPicture(pixels, { look, ink });
  const codes = Array.from({ length: SETTINGS.variants }, (_, k) => encodeVariant(text, 16, k, { mode: 'exact', picture: pic }));
  const best = variant === null ? codes.slice().sort((a, b) => b.likeness - a.likeness || a.variant - b.variant)[0] : codes[variant];
  const lk = safe ? pic.look.safe : pic.look;
  return { svg: heroSVG(best, best.cls, lk, { border: SETTINGS.border, px: 10, title: `QR code for ${text}`, style, solid: false, screen }), code: best };
}

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1, acceptDownloads: true });
const ORIGIN = 'http://localhost/';
await ctx.route('**/*', serve(ORIGIN));
// the steps below compare the shown code with Node's best of twelve: no background search to change it
await ctx.addInitScript(() => { globalThis.TESSERA_NO_BACKGROUND = true; });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const LINK = 'https://github.com/NickCason/tessera';

await step('loads with no network: the sample photo as a poster, 81 modules, 6 of 6 on the strip, twelve variants', async () => {
  await page.goto(ORIGIN);
  await until(page, () => true);
  assert.equal(await page.textContent('#fReads'), LINK);
  assert.equal(await page.textContent('#fSize'), '81 × 81 modules');
  assert.match(await page.textContent('#variantLine'), /the best-looking of the first twelve$/);
  assert.equal(await page.$$eval('#strip .ts-patch.is-ok', (p) => p.length), 6);
  assert.equal(await page.textContent('#strip .ts-strip__label'), '6 of 6 read');
  assert.equal(await page.$$eval('#gallery .st-tile', (t) => t.length), SETTINGS.variants);
  const rows = await page.$$eval('#scanRows tr', (trs) => trs.map((tr) => tr.querySelector('td:last-child').textContent));
  assert.deepEqual(rows, Array(6).fill('Read'));
  assert.equal(await page.getAttribute('#art', 'aria-label'), `QR code for ${LINK}, drawn as a photo`);
  await page.screenshot({ path: shots + 'desktop.png', fullPage: true });
});

await step('density: a photo is offered 81, 97, 117 and 137 modules; 117 draws and scans 6 of 6; the menu reaches 177', async () => {
  await page.waitForFunction(() => [...document.querySelectorAll('#tiles .st-chip')].every((c) => c.textContent === 'Reads'), null, { timeout: 60000 });
  const tiles = await page.$$eval('#tiles .st-tile', (ts) => ts.map((t) => [t.querySelector('.st-tile__title').textContent, t.querySelector('.st-tile__value').textContent]));
  assert.deepEqual(tiles, [['Auto', '81'], ['Fine', '97'], ['Finer', '117'], ['Finest', '137']]);
  await page.click('#tiles .st-tile:has-text("Finer")');
  await until(page, () => document.querySelector('#fSize').textContent === '117 × 117 modules', null, 90000);
  assert.equal(await page.$$eval('#size option', (o) => o.map((x) => x.value).pop()), '40');
  assert.equal(await page.textContent('#size option[value="40"]'), '177 modules (version 40)');
  await page.click('#tiles .st-tile:has-text("Auto")');
  await until(page, () => document.querySelector('#fSize').textContent === '81 × 81 modules');
});

let samplePixels = null;
await step('the SVG file is byte for byte what Node draws from the same pixels, Poster, Portrait and Graphic', async () => {
  samplePixels = await pixelsIn(page, SAMPLE);
  const n = nodeSVG(samplePixels, LINK);
  assert.equal(await variantShown(page), n.code.variant);
  assert.equal(await page.textContent('#fId'), codeId(n.code));
  assert.equal(await svgDownload(page), n.svg);
  for (const look of ['portrait', 'graphic']) {
    await pick(page, 'photoLook', look);
    await until(page, (want) => document.querySelector('#photoNote').textContent.toLowerCase().startsWith(want), look);
    assert.equal(await svgDownload(page), nodeSVG(samplePixels, LINK, { look }).svg, look);
  }
});

await step('the PDF and the DXF, made in the drawing worker, are byte for byte what Node makes', async () => {
  const p = await ctx.newPage();
  await p.goto(ORIGIN);
  await until(p, DRAWN, 'a photo');
  const pic = photoPicture(await pixelsIn(p, SAMPLE), { look: 'poster' }), text = await p.inputValue('#link');
  const code = Array.from({ length: SETTINGS.variants }, (_, k) => encodeVariant(text, 16, k, { mode: 'exact', picture: pic })).sort((a, b) => b.likeness - a.likeness || a.variant - b.variant)[0];
  const label = { code, look: pic.look, opts: { border: SETTINGS.border, style: 'squares', solid: false, draft: false }, frame: null };
  await p.fill('#kerf', '0.15');
  for (const [id, type, more] of [['#dlPdf', 'pdf', { title: `QR code for ${text}` }], ['#dlDxf', 'dxf', { kerf: 0.15 }]]) {
    const [dl] = await Promise.all([p.waitForEvent('download'), p.click(id)]);
    const widthMm = Number(dl.suggestedFilename().match(/-([\d.]+)mm/)[1]);
    assert.ok(readFileSync(await dl.path()).equals(Buffer.from(MAKE[type]({ ...label, widthMm, ...more }).bytes)), `${type} at ${widthMm} mm`);
  }
  await p.close();
});

await step('framing: a photo moved, zoomed and adjusted draws what Node draws of that square; the recipe keeps it; Reset undoes it', async () => {
  const p = await ctx.newPage();
  await p.goto(ORIGIN);
  await until(p, DRAWN, 'a photo');
  const plain = await p.textContent('#fId');
  const recipe = () => new URLSearchParams(new URL(p.url()).hash.slice(1)).get('fr');
  const settled = (fr) => until(p, (fr) => new URLSearchParams(location.hash.slice(1)).get('fr') === fr, fr);
  // Node's drawing of the square of the sample (512 x 512) a framing takes, in the variant and with the dots the
  // page says it has
  const drawn = async (f) => {
    const b64 = await p.evaluate(async ([src, q]) => {
      const img = new Image(); img.src = src; await img.decode();
      const c = document.createElement('canvas'); c.width = c.height = 384;
      const g = c.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#FFFFFF'; g.fillRect(0, 0, 384, 384);
      g.drawImage(img, q.sx, q.sy, q.side, q.side, 0, 0, 384, 384);
      let bin = ''; const d = g.getImageData(0, 0, 384, 384).data; for (let i = 0; i < d.length; i += 8192) bin += String.fromCharCode(...d.subarray(i, i + 8192)); return btoa(bin);
    }, [SAMPLE, squareOf(f, 512, 512)]);
    return nodeSVG({ data: adjust(new Uint8ClampedArray(Buffer.from(b64, 'base64')), f), width: 384, height: 384 }, await p.inputValue('#link'),
      { variant: await variantShown(p), screen: (await p.textContent('#codeMeta')).includes('small dots') }).svg;
  };
  await p.fill('#frZoom', '2'); await p.fill('#frLight', '-20'); await p.fill('#frContrast', '10'); await p.fill('#frColour', '-20');
  await p.focus('#crop'); await p.keyboard.press('ArrowLeft'); await p.keyboard.press('Shift+ArrowUp');
  await settled('0.49,0.45,2,-20,10,-20');
  assert.ok(await svgDownload(p) === await drawn(framingFrom(recipe())), 'moved, zoomed, darker');
  // letters typed on the framing do nothing: they are not the page's shortcuts there
  const id = await p.textContent('#fId');
  await p.focus('#crop'); await p.keyboard.press('s'); await p.keyboard.press(']');
  await p.waitForTimeout(400);
  assert.ok(await p.textContent('#fId') === id && /^Scans/.test(await p.textContent(CHIP)), 'a letter typed on the framing changed the code');
  // the recipe, opened elsewhere, frames it the same way
  const p2 = await ctx.newPage();
  await p2.goto(p.url());
  await until(p2, (id) => document.querySelector('#fId').textContent === id, id);
  assert.equal(await p2.inputValue('#frZoom'), '2');
  await p2.close();
  await p.fill('#frLight', '30'); await p.fill('#frContrast', '0');
  await settled('0.49,0.45,2,30,0,-20');
  assert.ok(await svgDownload(p) === await drawn(framingFrom(recipe())), 'lighter');
  await p.click('#frameReset');
  await until(p, (id) => document.querySelector('#fId').textContent === id && !/fr=/.test(location.hash), plain);
  await p.close();
});

await step('the ink colours the Graphic look and the finders, byte for byte as Node draws it', async () => {
  await pick(page, 'ink', 'prussian');
  await until(page, () => document.querySelector('#art svg').outerHTML.includes('#133B5C'));
  assert.equal(await svgDownload(page), nodeSVG(samplePixels, LINK, { look: 'graphic', ink: '#133B5C' }).svg);
  await pick(page, 'ink', 'key');
  await pick(page, 'photoLook', 'poster');
  await until(page, () => document.querySelector('#photoNote').textContent.startsWith('Poster'));
});

await step('a photo with big flat pale areas reads in full colour, with small dots; without them it is drawn safe, or with its tints as asked', async () => {
  // a big pale disc on a pale ground, over a dark band: with plain tints none of its twelve variants reads every
  // way (checked for this link and others); with the dots, and safe, all twelve do
  const file = await pngFile(page, 'pale.png', (g, W, H) => {
    g.fillStyle = 'rgb(214,226,238)'; g.fillRect(0, 0, W, H);
    g.fillStyle = 'rgb(240,206,184)'; g.beginPath(); g.arc(W * 0.5, H * 0.42, W * 0.4, 0, 2 * Math.PI); g.fill();
    g.fillStyle = 'rgb(30,30,45)'; g.fillRect(0, H * 0.78, W, H * 0.22);
  });
  const runs = () => page.evaluate(() => Number(document.querySelector('#scanRows').dataset.runs || 0)), before = await runs();
  await page.setInputFiles('#upFile', file);
  await until(page, () => /small dots/.test(document.querySelector('#codeMeta').textContent) && /tints=dots/.test(location.hash));
  assert.equal(await runs(), before + 1, 'tested once: the dots were there from the start');
  assert.equal(await page.isVisible('#banner'), false);
  assert.ok(!(await page.textContent('#photoNote')).includes('sample'), 'the note no longer speaks of the sample');
  const px = await pixelsIn(page, `data:image/png;base64,${file.buffer.toString('base64')}`);
  assert.equal(await svgDownload(page), nodeSVG(px, LINK, { screen: true }).svg, 'dots, on the best-looking');
  // settled for the link and picture: another variant is drawn alike
  const other = await page.evaluate(() => [...document.querySelectorAll('#gallery input')].find((i) => !i.checked && !i.disabled).value);
  await page.click(`#gallery label:has(input[value="${other}"])`);
  await until(page, (v) => document.querySelector('#variantLine').textContent.startsWith(`Variant ${v},`) && /tints=dots/.test(location.hash), other);
  assert.equal(await svgDownload(page), nodeSVG(px, LINK, { variant: Number(other), screen: true }).svg, 'another variant, with the dots');
  await page.click('#best');
  await until(page, () => /[?&]v=best/.test(location.hash));
  // the dots turned off: no variant reads with its tints, so the pale ones go
  await page.click('label:has(#dotsOn)');
  await until(page, () => /Drawn without its pale tints/.test(document.querySelector('#banner').textContent) && /tints=off/.test(location.hash));
  assert.equal(await svgDownload(page), nodeSVG(px, LINK, { safe: true }).svg, 'safe, from the best-looking');
  await page.click('#banner button:has-text("Use the tints anyway")');
  await until(page, () => !/Drawn without/.test(document.querySelector('#banner').textContent) && /tints=on/.test(location.hash), null, 60000, /^Scans, \d of 6$/);
  assert.equal(await svgDownload(page, { asks: true }), nodeSVG(px, LINK, { variant: await variantShown(page) }).svg, 'tinted again, the same variant');
  // and on again
  await page.click('label:has(#dotsOn)');
  await until(page, () => /tints=dots/.test(location.hash));
});

await step('a recipe draws its photo as it was made: with its dots, or (made before there were dots) without', async () => {
  const p = await ctx.newPage(), at = (tints) => `${ORIGIN}#tessera=1&ev=3&link=${encodeURIComponent('https://example.com/a')}&pic=photo&ink=key&pl=poster&fr=0.5,0.5,2,0,0,0&d=auto&v=best&s=squares&solid=0${tints}`;
  await p.goto(at('&tints=dots'));
  await until(p, () => /small dots/.test(document.querySelector('#codeMeta').textContent));
  await p.goto('about:blank'); await p.goto(at(''));
  await until(p, () => /Drawn without its pale tints/.test(document.querySelector('#banner').textContent) && !/small dots/.test(document.querySelector('#codeMeta').textContent));
  await p.close();
});

await step('words: the tag drawn in the code and read back; no words, a plain code', async () => {
  await pick(page, 'pic', 'words');
  await until(page, DRAWN, 'words');
  await page.fill('#words', '');
  await until(page, DRAWN, 'nothing yet');
  await page.fill('#words', 'Pinot noir');
  await until(page, DRAWN, 'words');
});

await step('a logo of your own draws in its colours and scans 6 of 6', async () => {
  const logo = await pngFile(page, 'logo.png', (g, W, H) => {
    g.clearRect(0, 0, W, H);
    g.fillStyle = '#A3005A'; g.beginPath(); g.arc(W * 0.38, H * 0.5, W * 0.24, 0, 2 * Math.PI); g.fill();
    g.fillStyle = '#000000'; g.fillRect(W * 0.52, H * 0.3, W * 0.3, H * 0.4);
  });
  await pick(page, 'pic', 'own');
  await page.setInputFiles('#upFile', logo);
  await until(page, DRAWN, 'your logo');
});

await step('every style, On black and Reversed scan 6 of 6', async () => {
  await pick(page, 'pic', 'words');
  await until(page, DRAWN, 'words');
  for (const s of ['liquid', 'molten', 'circuit', 'dots', 'squares']) {
    await pick(page, 'style', s);
    await until(page, (s) => document.querySelector('#codeMeta').textContent.endsWith(`, ${s}.`), s);
  }
  await pick(page, 'bg', 'midnight');
  await until(page, () => document.querySelector('#codeMeta').textContent.endsWith(', on black.'));
  await pick(page, 'bg', 'inverted');
  await until(page, () => document.querySelector('#codeMeta').textContent.endsWith(', reversed.'));
  await pick(page, 'bg', 'white');
  await until(page, () => document.querySelector('#codeMeta').textContent.endsWith(', squares.'));
});

await step('the recipe: the address holds it, and opening it makes the same code', async () => {
  await page.fill('#link', 'https://example.com/visit');
  await until(page, () => document.querySelector('#fReads').textContent === 'https://example.com/visit');
  await page.waitForTimeout(1700);                                   // the address is written after a pause
  const url = page.url(), id = await page.textContent('#fId');
  assert.match(url, /#tessera=1&/);
  assert.match(url, /pic=words/);
  const p2 = await ctx.newPage();
  await p2.goto(url);
  await until(p2, (id) => document.querySelector('#fId').textContent === id, id);
  await p2.close();
});

await step('the PNG is named for the link and reads back as it', async () => {
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#dlPng')]);
  assert.equal(dl.suggestedFilename(), 'tessera-example.com-visit.png');
  const r = await readBarcodes(new Blob([readFileSync(await dl.path())]), { formats: ['QRCode'], tryHarder: true });
  assert.equal(r.length && r[0].text, 'https://example.com/visit');
});

await step('a batch of two: a ZIP of codes that read, a sheet of labels and the index', async () => {
  await page.fill('#batchRows', 'Pinot noir, https://example.com/pinot\nRosé, https://example.com/rose');
  await page.waitForFunction(() => /^2 codes/.test(document.querySelector('#batchCount').textContent));
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 120000 }), page.click('#batchMake')]);
  assert.equal(dl.suggestedFilename(), 'tessera-batch-2.zip');
  const files = unzipSync(new Uint8Array(readFileSync(await dl.path())));
  const names = Object.keys(files).sort();
  assert.ok(names.includes('codes.csv') && names.some((n) => /^label-sheet-.*\.pdf$/.test(n)), names.join(', '));
  const pngs = names.filter((n) => /^codes\/.*\.png$/.test(n));
  assert.equal(pngs.length, 2, names.join(', '));
  const read = [];
  for (const name of pngs) {
    const r = await readBarcodes(new Blob([files[name]]), { formats: ['QRCode'], tryHarder: true });
    read.push(r.length ? r[0].text : `${name} did not read`);
  }
  assert.deepEqual(read.sort(), ['https://example.com/pinot', 'https://example.com/rose']);
  assert.match(new TextDecoder().decode(files['codes.csv']), /6 of 6/);
});

await step('ScanLab: 120 damaged pictures, the same every run; the quality report on the press\'s own sheet', async () => {
  const run = async () => {
    await page.click('#labRun');
    await page.waitForFunction(() => !document.querySelector('#labTable').hidden && !document.querySelector('#labReport').disabled, null, { timeout: 150000 });
    return page.$$eval('#labRows tr', (trs) => trs.map((t) => [...t.querySelectorAll('td .st-chip')].map((c) => c.textContent).join(' / ')));
  };
  const first = await run();
  assert.equal(first.length, 6);
  for (const r of first) assert.match(r, /^\d+ of 20 \/ \d+ of 20$/);
  assert.deepEqual(await run(), first, 'the same trials, the same results');
  await page.click('#labReport');
  await page.waitForFunction(() => { const f = document.querySelector('iframe.qr-report'); return f && f.contentDocument && f.contentDocument.querySelector('.r-tally'); }, null, { timeout: 20000 });
  const report = await page.evaluate(() => {
    const d = document.querySelector('iframe.qr-report').contentDocument;
    return { title: d.querySelector('h1').textContent, ref: d.querySelector('.r-ref b').textContent, rows: [...d.querySelectorAll('tbody tr')].map((r) => r.dataset.result), tally: d.querySelector('.r-tally').textContent, foot: d.querySelector('.r-foot').textContent };
  });
  assert.equal(report.title, 'example.com/visit');
  assert.equal(report.ref, await page.textContent('#fId'));
  assert.equal(report.rows.length, 13, 'six camera conditions, six damages, the link check');
  const passed = report.rows.filter((r) => r === 'pass').length;
  assert.match(report.tally, new RegExp(`^${passed} of 13 steps pass`));
  assert.match(report.foot, /^Tessera/);
  const shot = await page.evaluate(() => document.querySelector('iframe.qr-report').contentDocument.documentElement.outerHTML);
  const rp = await browser.newPage({ viewport: { width: 816, height: 1056 } });
  await rp.setContent(shot);
  await rp.screenshot({ path: shots + 'report.png', fullPage: true });
  await rp.close();
});

await step('Shuffle: twelve more that are no better leave the code as it is, not drawn or read again; a better one melts in and is read', async () => {
  // Shuffle's random draws fixed by the test: from 1, none of the twelve beats the first twelve's best
  // (variant 0); from 90000, variant 91006 does (worked out in Node from the same pixels)
  const c2 = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  await c2.route('**/*', serve(ORIGIN));
  await c2.addInitScript(() => {
    globalThis.TESSERA_NO_BACKGROUND = true;
    window.__x0 = 1;
    crypto.getRandomValues = (a) => { for (let i = 0; i < a.length; i++) a[i] = window.__x0 + i; return a; };
  });
  const p = await c2.newPage();
  await p.goto(ORIGIN);
  await until(p, () => true);
  const v0 = await variantShown(p), runs0 = await p.getAttribute('#scanRows', 'data-runs');
  const pool = Array.from({ length: 12 }, (_, k) => k);
  const best = (ks) => ks.map((k) => [k, encodeVariant(LINK, 16, k, { mode: 'exact', picture: photoPicture(samplePixels, { look: 'poster', ink: '#000000' }) }).likeness])
    .sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];
  assert.equal(v0, best(pool));
  await p.click('#shuffle');
  await until(p, () => /still the best-looking of 24 variants/.test(document.querySelector('#variantLine').textContent));
  assert.equal(await variantShown(p), v0, 'the same code');
  assert.equal(await p.getAttribute('#scanRows', 'data-runs'), runs0, 'not read again');
  assert.equal(await p.$$eval('#art .qr-face', (f) => f.length), 1, 'not drawn again');
  await p.evaluate(() => { window.__x0 = 90000; });
  await p.click('#shuffle');
  const more = Array.from({ length: 12 }, (_, i) => 1000 + (90000 + i));
  const want = best([...pool, ...Array.from({ length: 12 }, (_, i) => 1000 + (1 + i)), ...more]);
  await until(p, (w) => new RegExp(`^Variant ${w},`).test(document.querySelector('#variantLine').textContent) || /passes every scan test/.test(document.querySelector('#variantLine').textContent), want);
  assert.notEqual(await p.getAttribute('#scanRows', 'data-runs'), runs0, 'the new code was read');
  await c2.close();
});

await step('the background search goes on quietly to its limit; a better code that passes every test melts in', async () => {
  const c3 = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  await c3.route('**/*', serve(ORIGIN));
  await c3.addInitScript(() => { globalThis.TESSERA_BACKGROUND_TO = 60; });
  const p = await c3.newPage();
  await p.goto(ORIGIN);
  await until(p, () => true);
  await p.waitForFunction(() => /^The twelve best-looking of 60 variants/.test(document.querySelector('#galleryMeta').textContent), null, { timeout: 120000 });
  await until(p, () => true);
  const shown = await variantShown(p), line = await p.textContent('#variantLine');
  const pic = photoPicture(samplePixels, { look: 'poster', ink: '#000000' });
  const likes = new Map(Array.from({ length: 60 }, (_, k) => [k, encodeVariant(LINK, 16, k, { mode: 'exact', picture: pic }).likeness]));
  const firstBest = Math.max(...Array.from({ length: 12 }, (_, k) => likes.get(k)));
  assert.ok(likes.get(shown) >= firstBest, `the code shown (variant ${shown}) looks at least as much like the picture as the first twelve's best`);
  if (shown >= 12) assert.match(line, /found in the background/);
  assert.equal(await p.textContent('#stateChip'), 'Scans, 6 of 6');
  assert.equal(await p.$$eval('#gallery .st-tile', (t) => t.length), 12);
  await c3.close();
});

await step('brought to life: its modules flow over the code, the loop is read, the address holds it, a GIF saves, and it goes to rest', async () => {
  const c5 = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  await c5.route('**/*', serve(ORIGIN));
  await c5.addInitScript(() => { globalThis.TESSERA_NO_BACKGROUND = true; globalThis.TESSERA_LIVE_STOPS = 3; });
  const p = await c5.newPage(), problems = [];
  p.on('pageerror', (e) => problems.push(e.message));
  await p.goto(ORIGIN);
  await until(p, DRAWN, 'a photo');
  const id = await p.textContent('#fId'), read = (q) => q.waitForFunction(() => /^It reads in \d+ % of its frames/.test(document.querySelector('#liveState').textContent), null, { timeout: 120000 });
  await p.click('#live');
  await p.waitForSelector('#art canvas.qr-live');
  assert.ok(await p.isVisible('#liveRest') && !(await p.isVisible('#shuffle')) && !(await p.isVisible('#strip')), 'its controls take the place of the others');
  await read(p);
  assert.ok(Number((await p.textContent('#liveState')).match(/(\d+) %/)[1]) >= 25, await p.textContent('#liveState'));
  assert.match(p.url(), /live=sway/);
  assert.equal(await p.evaluate(() => document.activeElement.name), 'liveMotion', 'the focus goes to its controls');
  assert.equal(await p.textContent('#fId'), id, 'the code at rest is the same code');
  // it moves: two moments differ
  const look = () => p.evaluate(() => { const c = document.querySelector('canvas.qr-live'), k = document.createElement('canvas'); k.width = k.height = 64; const g = k.getContext('2d'); g.drawImage(c, 0, 0, 64, 64); return [...g.getImageData(0, 0, 64, 64).data].filter((_, i) => i % 4 === 0); });
  const one = await look(); await p.waitForTimeout(700); const two = await look();
  assert.ok(one.reduce((a, v, i) => a + Math.abs(v - two[i]), 0) / one.length > 1, 'it moves');
  // the GIF: 3 stops of half a second at 20 frames a second, round for ever; its first frame is a code of the link
  const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 120000 }), p.click('#liveGif')]), gif = readFileSync(await dl.path());
  assert.equal(gif.subarray(0, 6).toString('latin1'), 'GIF89a');
  assert.ok(gif.includes(Buffer.from('NETSCAPE2.0')) && gif.readUInt16LE(6) === 480 && gif.readUInt16LE(8) === 480);
  let frames = 0; for (let i = 0; i < gif.length - 8; i++) if (gif[i] === 0x21 && gif[i + 1] === 0xF9 && gif[i + 2] === 4 && gif.readUInt16LE(i + 4) === 5 && gif[i + 7] === 0) frames++;
  assert.equal(frames, 30);
  const got = await readBarcodes(await p.evaluate(async (b64) => {
    const bmp = await createImageBitmap(await (await fetch(`data:image/gif;base64,${b64}`)).blob()), c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; const g = c.getContext('2d'); g.drawImage(bmp, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data; let s = ''; for (let i = 0; i < d.length; i += 8192) s += String.fromCharCode(...d.subarray(i, i + 8192)); return { data: btoa(s), width: c.width, height: c.height };
  }, gif.toString('base64')).then((r) => ({ data: new Uint8ClampedArray(Buffer.from(r.data, 'base64')), width: r.width, height: r.height })), { formats: ['QRCode'], tryHarder: true });
  assert.ok(got.length && got[0].text === await p.inputValue('#link'), 'the first frame reads as the link');
  // the address opens it alive
  const q = await c5.newPage();
  await q.goto(p.url());
  await q.waitForSelector('#art canvas.qr-live', { timeout: 60000 });
  assert.equal(await q.evaluate(() => document.activeElement === document.body), true, 'opened alive, it takes no focus');
  await q.close();
  // Back undoes a change of its motion, and Forward does it again
  await p.click('label:has(input[name="liveMotion"][value="swirl"])');
  await p.waitForFunction(() => /live=swirl/.test(location.hash)); await read(p);
  await p.goBack(); await p.waitForFunction(() => /live=sway/.test(location.hash) && document.querySelector('canvas.qr-live')); await read(p);
  await p.goForward(); await p.waitForFunction(() => /live=swirl/.test(location.hash) && document.querySelector('canvas.qr-live')); await read(p);
  // at rest again, a GIF asked for just before still saved; and any change of the code ends it
  const late = p.waitForEvent('download', { timeout: 120000 });
  await p.click('#liveGif');
  await p.click('#liveRest');
  assert.match((await late).suggestedFilename(), /-living-swirl\.gif$/);
  await p.waitForFunction(() => !document.querySelector('canvas.qr-live') && !/live=/.test(location.hash) && document.querySelector('#liveBox').hidden);
  assert.ok(await p.isVisible('#shuffle') && await p.evaluate(() => document.activeElement.id === 'live'), 'and back to its button');
  await p.click('#live'); await p.waitForSelector('#art canvas.qr-live');
  await p.fill('#link', 'https://example.com/other');
  await until(p, (id) => document.querySelector('#fId').textContent !== id && !document.querySelector('canvas.qr-live') && document.querySelector('#liveBox').hidden, id);
  assert.deepEqual(problems, []);
  await c5.close();
});

await step('the single offline file draws the sample photo and scans 6 of 6, with no network', async () => {
  const p = await browser.newPage();
  const asked = [];
  await p.route('**/*', (r) => { const u = r.request().url(); if (u.startsWith('file:') || u.startsWith('data:') || u.startsWith('blob:')) return r.continue(); asked.push(u); return r.abort(); });
  await p.goto('file://' + dist + 'single/tessera.html');
  await until(p, () => true);
  assert.equal(await p.textContent('#fSize'), '81 × 81 modules');
  assert.deepEqual(asked, []);
  await p.close();
});

await step('a code that missed a scan test is saved only after a yes, asked once for each code', async () => {
  const c4 = await browser.newContext({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
  await c4.route('**/*', serve(ORIGIN));
  // a camera too grainy for any code: every one reads five ways of six
  await c4.addInitScript(() => { globalThis.TESSERA_NO_BACKGROUND = true; globalThis.TESSERA_TEST_LEVELS = { grain: 230 }; });
  const p = await c4.newPage(), saved = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('download', (d) => saved.push(d.suggestedFilename()));
  await p.goto(ORIGIN);
  await until(p, () => true, null, 180000, /^Scans, 5 of 6$/);
  assert.match(await p.textContent('#banner'), /grainy camera failed/);
  await p.click('#dlSvg');
  assert.equal(await p.textContent('#saveTitle'), 'This code missed 1 of its 6 scan tests');
  assert.match(await p.textContent('#saveList'), /^Grainy camera/);
  await p.screenshot({ path: shots + 'save-anyway.png' });
  await p.click('#saveBack');
  await p.waitForTimeout(400);
  assert.deepEqual(saved, [], 'going back saves nothing');
  await p.click('#dlSvg');
  await Promise.all([p.waitForEvent('download'), p.click('#saveGo')]);
  await Promise.all([p.waitForEvent('download'), p.click('#dlPdf')]);      // the same code: not asked again
  assert.equal(await p.evaluate(() => document.querySelector('#saveDialog').open), false);
  assert.equal(saved.length, 2);
  await pick(p, 'style', 'dots');                                          // another label: asked again
  await until(p, (s) => document.querySelector('#codeMeta').textContent.endsWith(`, ${s}.`), 'dots', 180000, /^(Scans, \d of 6|Did not scan)$/);
  if (await p.isEnabled('#dlPng')) { await p.click('#dlPng'); assert.equal(await p.evaluate(() => document.querySelector('#saveDialog').open), true); }
  await c4.close();
});

await step('a phone: the code first, the controls under it, nothing wider than the screen', async () => {
  const p = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  await p.route('**/*', serve(ORIGIN));
  await p.goto(ORIGIN);
  await until(p, () => true);
  const wide = await p.evaluate(() => document.documentElement.scrollWidth);
  assert.ok(wide <= 390, `page ${wide} px wide`);
  const [art, link] = await Promise.all([p.locator('#art').boundingBox(), p.locator('#link').boundingBox()]);
  assert.ok(art.y < link.y, 'the code above the link field');
  assert.ok(art.width >= 270, `the code ${Math.round(art.width)} px wide`);
  await p.screenshot({ path: shots + 'phone.png', fullPage: true });
  // past the code, over plain text: the corner copy shows it
  await p.evaluate(() => document.querySelector('#hHow').scrollIntoView({ block: 'start' }));
  await p.waitForFunction(() => { const i = document.querySelector('#peekArt'); return !document.querySelector('#peek').hidden && i.naturalWidth > 0; }, null, { timeout: 5000 });
  await p.close();
});

await step('no page errors, no requests outside the page', async () => {
  assert.deepEqual(errors, []);
  assert.deepEqual(outside, []);
});

await browser.close();
console.log(failures ? `${failures} failed` : 'all passed');
process.exitCode = failures ? 1 : 0;
