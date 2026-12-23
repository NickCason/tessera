// Many codes at once. Rows of a tag and a link become codes drawn with the page's style, colours and
// frame; each is scan-tested like the page's own code (the best-looking of twelve that passes all six,
// else the one that passes most) and packed into a ZIP: the files for each code, a sheet of labels
// with crop marks, and an index (codes.csv). The rows are ranked in a worker of their own, so the page
// stays free while a batch runs.
import { zip as zipAsync, zipSync } from 'fflate';
import { toSVG, SCREENED } from '../core/render.js';
import { GRAINY } from '../core/grain.js';
import { SHEETS, STOCK, stockFrom, stockSheetPDF } from '../core/pdf.js';
import { codeId, printCm, NIGHT, SETTINGS } from '../core/code.js';
import { parseRows, fileNames, manifestCSV, textOutline, MAX_ROWS } from '../core/batch.js';
import { checkLink } from '../core/linkcheck.js';
import { scanScene } from './scantest.js';
import { rasterize } from './check.js';

const $ = (id) => document.getElementById(id);
const NB = String.fromCharCode(160);             // a no-break space: a number keeps its unit
const FIRST_POOL = Array.from({ length: SETTINGS.variants }, (_, k) => k);

// env: { newWorker(), prime(worker), pictureSpec(), settings(), styleLook(look), buildScene(code, look, opts, frame),
//        labelOfCode(code, { look, opts, frame }), makeFile(type, m), download(blob, name), toast(text) }
// The files are made in the page's drawing worker (files.js), so the page stays free while a batch is packed.
// prime(worker) hands a new worker the page's photo or logo, so "The picture above" draws the same picture.
// settings(): { style, bg ('white', 'midnight', 'inverted'), one, solid(kind), dots, frame, caption, printMm ('min' or mm), ecl, mode }
export function initBatch(env) {
  const ui = {
    rows: $('batchRows'), count: $('batchCount'), load: $('batchLoad'), file: $('batchFile'), make: $('batchMake'), stop: $('batchStop'),
    box: $('batchProgressBox'), bar: $('batchProgress'), state: $('batchState'), body: $('batchBody'),
    sheet: $('batchSheet'), stockBox: $('stockBox'), alignBox: $('alignBox'), align: $('batchAlign'),
  };
  // The sheet: plain paper with crop marks, Avery 5160, or another from Word's figures.
  const stockNow = () => {
    const v = ui.sheet.value;
    if (v === 'letter' || v === 'a4') return null;
    if (STOCK[v]) return STOCK[v];
    const f = {};
    for (const el of ui.stockBox.querySelectorAll('[data-s]')) f[el.dataset.s] = el.type === 'checkbox' ? el.checked : el.value;
    return stockFrom(f);
  };
  const syncSheet = () => { ui.stockBox.hidden = ui.sheet.value !== 'custom'; ui.alignBox.hidden = ui.sheet.value === 'letter' || ui.sheet.value === 'a4'; };
  ui.sheet.addEventListener('change', syncSheet);
  syncSheet();
  ui.align.addEventListener('click', () => {
    const stock = stockNow();
    if (!stock) { env.toast('Those figures do not make a sheet: check each one against Word\'s details.'); return; }
    env.download(new Blob([stockSheetPDF([], { stock, title: 'Alignment page', contoursFor: textOutline, align: true }).bytes], { type: 'application/pdf' }), 'tessera-alignment-page.pdf');
  });
  const radio = (name) => document.querySelector(`input[name="${name}"]:checked`).value;
  let parsed = { rows: [], skipped: [] };
  let running = false, stopped = false, worker = null, seq = 0;
  const waiting = new Map();

  function recount() {
    parsed = parseRows(ui.rows.value);
    const n = parsed.rows.length, k = parsed.skipped.length;
    // the rows left out, each reason once with its lines (the first few of them)
    const why = new Map();
    for (const x of parsed.skipped) { if (!why.has(x.why)) why.set(x.why, []); why.get(x.why).push(x.line); }
    const lines = (l) => (l.length === 1 ? `line ${l[0]}` : `lines ${l.slice(0, 6).join(', ')}${l.length > 6 ? ` and ${l.length - 6} more` : ''}`);
    const out = [...why].map(([w, l]) => `${lines(l)}: ${w}`).join('; ');
    ui.count.textContent = !n && !k ? 'No rows yet.'
      : `${n} ${n === 1 ? 'code' : 'codes'}${k ? `; ${k} ${k === 1 ? 'row' : 'rows'} left out (${out})` : ''}.`;
    ui.make.disabled = running || !n;
  }
  let timer = 0;
  ui.rows.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(recount, 200); });
  ui.load.addEventListener('click', () => ui.file.click());
  ui.file.addEventListener('change', async () => {
    const f = ui.file.files[0];
    if (!f) return;
    ui.file.value = '';
    const bytes = new Uint8Array(await f.arrayBuffer());
    // a picture, a spreadsheet's own file or anything else that isn't text: control bytes give it away
    let odd = 0;
    for (let i = 0; i < Math.min(bytes.length, 20000); i++) { const b = bytes[i]; if (b === 0 || (b < 32 && b !== 9 && b !== 10 && b !== 13 && b !== 12)) odd++; }
    if (odd > 2) {
      ui.count.textContent = `${f.name} is not a text file. Save the sheet as CSV (or copy its rows) and try again.`;
      env.toast('That file is not text: choose a CSV or TSV.');
      return;
    }
    // UTF-8 if it is (a BOM or not); else Windows-1252, what Excel's plain "CSV (Comma delimited)" writes
    let text;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { text = new TextDecoder('windows-1252').decode(bytes); }
    ui.rows.value = text.replace(/^\uFEFF/, '');
    recount();
  });
  ui.stop.addEventListener('click', () => { stopped = true; ui.stop.disabled = true; });

  function workerNow() {
    if (!worker) {
      worker = env.newWorker();
      worker.onmessage = (e) => { const w = waiting.get(e.data.id); if (w) { waiting.delete(e.data.id); w(e.data); } };
    }
    return worker;
  }
  function rank(row, kind, s) {
    const id = ++seq;
    // the tag as words (no tag: a plain code), or the page's own picture for every row
    const picture = kind === 'page' ? env.pictureSpec() : { kind: 'words', text: row.tag || '', textColor: s.textColor, ink: s.ink };
    workerNow().postMessage({ type: 'rank', id, text: row.link, mode: s.mode, ecl: s.ecl, picture, pool: FIRST_POOL, engine: s.engine });
    return new Promise((res) => waiting.set(id, (m) => res({ ...m, kind: picture.kind })));
  }

  function rowEl(r, check) {
    const tr = document.createElement('tr');
    const tag = document.createElement('td'); tag.textContent = r.tag || '—';
    const link = document.createElement('td'); link.className = 'st-num'; link.textContent = r.link;
    const worst = check.issues.find((i) => i.level === 'bad') || check.issues.find((i) => i.level === 'warn');
    if (worst) {
      const note = document.createElement('span');
      note.className = 'st-chip st-chip--' + worst.level;
      note.textContent = worst.title;
      link.append(document.createElement('br'), note);
    }
    const code = document.createElement('td');
    const img = document.createElement('img'); img.className = 'qr-seen qr-seen--slot'; img.alt = ''; img.width = 64; img.height = 64; code.append(img);
    const res = document.createElement('td');
    const chip = document.createElement('span'); chip.className = 'st-chip'; chip.textContent = 'Waiting'; res.append(chip);
    tr.append(tag, link, code, res);
    ui.body.append(tr);
    return { img, chip };
  }
  const setChip = (chip, kind, words) => { chip.className = 'st-chip' + (kind ? ` st-chip--${kind}` : ''); chip.textContent = words; };
  function progress(done, total, words) {
    const pct = total ? Math.round((100 * done) / total) : 0;
    ui.bar.firstElementChild.style.setProperty('--value', `${pct}%`);
    ui.bar.setAttribute('aria-valuenow', String(pct));
    ui.state.textContent = words;
  }

  async function pngOf(svg, sc) {
    const px = Math.max(4, Math.ceil(1200 / sc.W));
    const canvas = await rasterize(svg, sc.W * px, (sc.H || sc.W) * px);
    const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
    const t = document.createElement('canvas');
    const k = 64 / Math.max(canvas.width, canvas.height);
    t.width = Math.round(canvas.width * k); t.height = Math.round(canvas.height * k);
    t.getContext('2d').drawImage(canvas, 0, 0, t.width, t.height);
    return { bytes: new Uint8Array(await blob.arrayBuffer()), thumb: t.toDataURL('image/png') };
  }

  async function run() {
    recount();
    const rows = parsed.rows;
    if (!rows.length || running) return;
    running = true; stopped = false;
    ui.make.disabled = true; ui.stop.hidden = false; ui.stop.disabled = false; ui.box.hidden = false;
    ui.body.textContent = '';
    const s = env.settings();
    const kind = radio('batchPic'), captionFrom = radio('batchCaption'), sheet = ui.sheet.value, stock = stockNow();
    if (kind === 'page') env.prime(workerNow());               // the page's photo or logo as it is now
    if (sheet === 'custom' && !stock) {
      env.toast('Those sheet figures do not make a sheet: check each one against Word\'s details.');
      running = false; ui.make.disabled = false; ui.stop.hidden = true; ui.box.hidden = true;
      return;
    }
    const want = new Set([...document.querySelectorAll('input[name="batchFiles"]:checked')].map((i) => i.value));
    const names = fileNames(rows);
    const checks = rows.map((r) => checkLink(r.link));
    const els = rows.map((r, i) => rowEl(r, checks[i]));
    const made = [];                              // { row, name, code, sc, svg, test }
    let next = rank(rows[0], kind, s);
    for (let i = 0; i < rows.length && !stopped; i++) {
      const r = rows[i], el = els[i];
      progress(i, rows.length, `Drawing ${i + 1} of ${rows.length}: ${r.tag || r.link}`);
      setChip(el.chip, 'info', 'Drawing');
      const res = await next;
      if (i + 1 < rows.length) next = rank(rows[i + 1], kind, s);   // the next row ranks while this one is tested
      if (res.none || res.error || !res.ranked) { setChip(el.chip, 'bad', res.none ? 'Too long' : 'Not drawn'); continue; }
      const look = env.styleLook(res.look);
      const solid = s.solid(res.kind) && !s.one;
      const caption = captionFrom === 'tag' && r.tag ? r.tag : s.caption;
      const drawn = (screen) => ({ look, opts: { border: SETTINGS.border, style: s.style, solid, screen }, frame: { band: s.frame === 'band', caption, ground: s.bg === 'midnight' ? NIGHT : null } });
      // a photo's flat areas have their dots where they need them, as on the page (core/grain.js can tell; the scan test has the last word)
      const may = s.dots && res.kind === 'photo' && !!look.light && SCREENED.includes(s.style);
      let screen = may && res.grain > GRAINY;
      setChip(el.chip, 'info', 'Scan testing');
      let best = null;
      // read in the scan worker, as the page's own code is (the same results as the SVG path, off the page)
      const tried = async (cand, screen) => {
        const d = drawn(screen), sc = await env.buildScene(cand, d.look, d.opts, d.frame);
        const test = await scanScene(sc, cand.text, { paper: sc.paper, invert: s.bg === 'inverted', stop: () => stopped });
        return test && { code: cand, sc, drawn: d, test };
      };
      for (const cand of res.ranked) {
        let t = await tried(cand, screen);
        if (t && t.test.passed < t.test.total && may && !screen) {
          const d = await tried(cand, true);
          if (d && d.test.passed > t.test.passed) { t = d; screen = true; }
        }
        if (!t) break;
        if (!best || t.test.passed > best.test.passed) best = t;
        if (t.test.passed === t.test.total) break;
      }
      if (best) best.svg = toSVG(best.sc, { px: 10, title: `QR code for ${r.link}` });
      if (!best) break;                                           // stopped mid-test
      const ok = best.test.passed === best.test.total;
      const core = best.test.results.close.ok && best.test.results.print.ok;
      const png = await pngOf(best.svg, best.sc);
      el.img.src = png.thumb; el.img.classList.remove('qr-seen--slot'); el.img.alt = `Code for ${r.tag || r.link}`;
      setChip(el.chip, ok ? 'ok' : core ? 'warn' : 'bad', `${best.test.passed} of ${best.test.total}`);
      made.push({ row: r, name: names[i], ...best, label: env.labelOfCode(best.code, best.drawn), png: png.bytes, check: checks[i].issues.filter((x) => x.level !== 'info').map((x) => x.title).join('; ') });
    }
    // every label at one width: the one chosen, or wider where a code needs it to read well
    const widthMm = Math.max(s.printMm === 'min' ? 0 : s.printMm, ...made.map((m) => (printCm(m.code) * 10 * m.sc.W) / (m.code.size + 2 * SETTINGS.border)));
    const files = {};
    for (const m of made) {
      if (want.has('svg')) files[`codes/${m.name}.svg`] = [new TextEncoder().encode(m.svg), { level: 6 }];
      if (want.has('png')) files[`codes/${m.name}.png`] = [m.png, { level: 0 }];
      if (want.has('pdf')) files[`codes/${m.name}.pdf`] = [(await env.makeFile('pdf', { ...m.label, widthMm, title: `QR code for ${m.row.link}` })).bytes, { level: 6 }];
      if (want.has('dxf')) files[`codes/${m.name}.dxf`] = [(await env.makeFile('dxf', { ...m.label, widthMm })).bytes, { level: 6 }];
    }
    let summary = '';
    if (made.length) {
      progress(rows.length, rows.length, 'Laying out the sheet of labels');
      const sh = await env.makeFile('sheet', { labels: made.map((m) => ({ ...m.label, tag: m.row.tag || m.row.link })), stock, sheet, widthMm, title: `Tessera codes (${made.length})` });
      files[`label-sheet-${sheet}.pdf`] = [sh.bytes, { level: 6 }];
      files['codes.csv'] = [new TextEncoder().encode(manifestCSV(made.map((m) => ({
        tag: m.row.tag, link: m.row.link, file: m.name, id: codeId(m.code), size: m.code.size, variant: m.code.variant,
        likeness: Math.round(m.code.likeness * 100), scan: `${m.test.passed} of ${m.test.total}`, check: m.check,
      })))), { level: 6 }];
      const zip = await new Promise((res) => {
        try { zipAsync(files, { mtime: new Date('2026-01-01T00:00:00Z') }, (err, out) => res(err ? zipSync(files, { mtime: new Date('2026-01-01T00:00:00Z') }) : out)); }
        catch { res(zipSync(files, { mtime: new Date('2026-01-01T00:00:00Z') })); }
      });
      env.download(new Blob([zip], { type: 'application/zip' }), `tessera-batch-${made.length}.zip`);
      const all = made.filter((m) => m.test.passed === m.test.total).length;
      const look = made.filter((m) => m.check).length;
      summary = `${stopped ? `Stopped. ` : ''}${made.length} of ${rows.length} codes in the ZIP; ${all === made.length ? 'every one' : `${all}`} scans 6 of 6. `
        + (look ? `${look} ${look === 1 ? 'link needs' : 'links need'} a look (see the table and codes.csv). ` : '')
        + (stock ? `On ${stock.name}: ${sh.pages}${NB}${sh.pages === 1 ? 'page' : 'pages'}.${sh.moduleMm < 0.4 ? ` Its codes have modules of ${Math.round(sh.moduleMm * 100) / 100}${NB}mm: they read from close up only.` : ''}`
          : `The sheet holds ${sh.perPage} labels a ${SHEETS[sheet].name} page at ${Math.round(widthMm * 10) / 10}${NB}mm, ${sh.pages}${NB}${sh.pages === 1 ? 'page' : 'pages'}.`);
      env.toast(`ZIP downloaded: ${made.length} codes and a sheet of labels.`);
    } else summary = stopped ? 'Stopped before any code was made.' : 'No code could be made from these rows.';
    progress(rows.length, rows.length, summary);
    running = false;
    ui.stop.hidden = true;
    ui.make.disabled = !parsed.rows.length;
  }
  ui.make.addEventListener('click', run);
  recount();
  return { recount, maxRows: MAX_ROWS };
}
