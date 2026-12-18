// Puts every image in a folder through the app as "an image of your own" and writes a contact sheet:
// the logo, its code, how it scanned, the colours used and any note the page gave.
// usage: node tools/logo-test/run.mjs <folder of logos> <out folder> [own|cobrand]   (after npm run build)
import { createRequire } from 'node:module';
import { readFileSync, readdirSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const [dir, out, kind = 'own'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const dist = new URL('../../dist/', import.meta.url).pathname;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1400, height: 1000 }, reducedMotion: 'reduce' });   // no ripple mid-capture
await ctx.route('**/*', (r) => { const u = r.request().url(); if (!u.startsWith('http://localhost/')) return r.abort(); const p = dist + (new URL(u).pathname.slice(1) || 'index.html'); return existsSync(p) ? r.fulfill({ status: 200, contentType: TYPES[extname(p)] || 'application/octet-stream', body: readFileSync(p) }) : r.fulfill({ status: 404 }); });
const pg = await ctx.newPage();
const errors = [];
pg.on('pageerror', (e) => errors.push(e.message));
await pg.goto('http://localhost/');
await pg.waitForFunction(() => /^Scans/.test(document.querySelector('#stateChip').textContent), null, { timeout: 60000 });
await pg.click(`label:has(input[name="pic"][value="${kind}"])`);
const rows = [];
const files = readdirSync(dir).filter((f) => /\.(svg|png|jpe?g|webp|gif)$/i.test(f)).sort();
for (const f of files) {
  const link = `https://example.com/careers?logo=${f.replace(/\.[^.]+$/, '')}`;
  await pg.fill('#link', link);
  await pg.setInputFiles('#upFile', join(dir, f));
  try {
    await pg.waitForFunction((link) => /your image$/.test(document.querySelector('#art').getAttribute('aria-label') || '')
      && document.querySelector('#fReads').textContent === link
      && /^(Scans|Did not scan)/.test(document.querySelector('#stateChip').textContent), link, { timeout: 90000 });
  } catch { rows.push({ f, error: 'did not settle: ' + (await pg.textContent('#stateChip')) }); continue; }
  const r = await pg.evaluate(() => ({
    chip: document.querySelector('#stateChip').textContent,
    variant: document.querySelector('#variantLine').textContent,
    size: document.querySelector('#fSize').textContent,
    like: document.querySelector('#fLike').textContent,
    banner: document.querySelector('#banner').hidden ? '' : document.querySelector('#banner').textContent.replace(/\s+/g, ' ').trim(),
    fills: [...new Set([...document.querySelectorAll('#art > svg [fill]')].map((e) => e.getAttribute('fill')))].join(' '),
    scans: [...document.querySelectorAll('#scanRows td:last-child')].map((t) => (t.textContent === 'Read' ? '✓' : '✗')).join(''),
  }));
  const png = `${out}/${f}.code.png`;
  await pg.locator('#art').screenshot({ path: png });
  rows.push({ f, ...r, png });
  console.log(`${f.padEnd(30)} ${r.chip.padEnd(15)} ${r.scans} ${r.size.padEnd(16)} ${r.fills.padEnd(36)} ${r.banner}`);
}
const cell = (r) => r.error ? `<div class="c"><b>${r.f}</b><p>${r.error}</p></div>` : `<div class="c"><div class="pair"><img class="logo" src="file://${join(dir, r.f)}"><img class="code" src="file://${r.png}"></div>
  <b>${r.f}</b><p>${r.chip} [${r.scans}] · ${r.size}<br>likeness ${r.like}<br>${r.variant}<br><span class="sw">${r.fills.split(' ').map((c) => `<i style="background:${c}"></i>${c}`).join(' ')}</span>${r.banner ? `<br><em>${r.banner}</em>` : ''}</p></div>`;
writeFileSync(`${out}/sheet.html`, `<!doctype html><meta charset="utf-8"><style>body{font:12px system-ui;margin:10px;background:#eee}.g{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}.c{background:#fff;padding:8px}.pair{display:grid;grid-template-columns:1fr 1.6fr;gap:8px;align-items:center}.logo{width:100%;max-height:170px;object-fit:contain;background:repeating-conic-gradient(#ddd 0 25%,#fff 0 50%) 0 0/16px 16px}.code{width:100%}i{display:inline-block;width:10px;height:10px;margin:0 2px;vertical-align:middle;border:1px solid #999}p{margin:4px 0}</style><div class="g">${rows.map(cell).join('')}</div>`);
const sp = await b.newPage({ viewport: { width: 1500, height: 1000 }, deviceScaleFactor: 1 });
await sp.goto(`file://${out}/sheet.html`);
await sp.screenshot({ path: `${out}/sheet.png`, fullPage: true });
await b.close();
console.log(errors.length ? 'page errors: ' + errors.join(' | ') : 'no page errors', `\nsheet: ${out}/sheet.png`);
