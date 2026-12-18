// Batch: many codes at once, from rows of a tag and a link. Rows come pasted from a spreadsheet (tab
// separated), as CSV, or one link a line; the tag (an asset number, a room, a panel) names the files
// and can be drawn into the code or set on its band.
import { normaliseLink, fileStem } from './code.js';
import { setText } from './compose.js';
import { FONT } from './glyphs.js';

export const MAX_ROWS = 200;

// A web address, with or without its scheme: https://..., www..., or name.tld/...
export function looksLikeLink(s) {
  if (!s || /\s/.test(s)) return false;
  return /^[a-z][a-z0-9+.-]*:\/\/\S/i.test(s) || /^www\.\S/i.test(s) || /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}([/?#:]|$)/i.test(s);
}

// One CSV line into cells (double quotes, "" for a quote inside).
function csvCells(line) {
  const cells = [];
  let cell = '', quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && !cell.trim()) { quoted = true; cell = ''; }
    else if (ch === ',' || ch === ';') { cells.push(cell); cell = ''; }
    else cell += ch;
  }
  cells.push(cell);
  return cells;
}

// rows: [{ line, tag, link }]; skipped: [{ line, text, why }] (a header row is skipped quietly).
export function parseRows(text) {
  const rows = [], skipped = [];
  const lines = String(text).split(/\r?\n/);
  lines.forEach((raw, i) => {
    const line = i + 1;
    if (!raw.trim()) return;
    const cells = (raw.includes('\t') ? raw.split('\t') : csvCells(raw)).map((c) => c.trim()).filter((c, k, all) => c || all.slice(k).some(Boolean));
    const at = cells.findIndex(looksLikeLink);
    if (at < 0) {
      const header = !rows.length && !skipped.length && cells.some((c) => /^(tag|name|asset|label|link|url|address|web)/i.test(c));
      if (!header) skipped.push({ line, text: raw.trim(), why: 'no link in this row' });
      return;
    }
    if (rows.length >= MAX_ROWS) { skipped.push({ line, text: raw.trim(), why: `over the limit of ${MAX_ROWS} rows` }); return; }
    const tag = cells.find((c, k) => k !== at && c) || '';
    rows.push({ line, tag: tag.replace(/\s+/g, ' ').slice(0, 40), link: normaliseLink(cells[at]) });
  });
  return { rows, skipped };
}

// File names from the tags (or the links), safe on every system, never two alike.
export function fileNames(rows) {
  const seen = new Map();
  return rows.map((r) => {
    let base = r.tag.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9._ -]+/g, ' ')
      .replace(/\s+/g, ' ').replace(/-{2,}/g, '-').replace(/^[-. ]+|[-. ]+$/g, '').slice(0, 60).trim();
    if (!base) base = fileStem(r.link);
    const key = base.toLowerCase();
    const n = (seen.get(key) || 0) + 1;
    seen.set(key, n);
    return n === 1 ? base : `${base}-${n}`;
  });
}

const csv = (v) => (/[",\n\r]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
// The ZIP's index: one row a code, as a spreadsheet opens it.
export function manifestCSV(results) {
  const head = ['tag', 'link', 'file', 'code id', 'modules', 'variant', 'likeness', 'scan test', 'link check'];
  const lines = [head.join(',')];
  for (const r of results) lines.push([r.tag, r.link, r.file, r.id, r.size, r.variant, r.likeness, r.scan, r.check || ''].map(csv).join(','));
  return lines.join('\r\n') + '\r\n';
}

// Words as outlines for the label sheet: { contours, width, cap } in font units.
export function textOutline(text) {
  const s = setText([String(text)]);
  return { contours: s.contours, width: s.width, cap: FONT.meta.cap };
}
