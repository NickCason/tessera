// A scene as a one-page PDF whose page is exactly the label: print it at 100 % (actual size) and the
// code comes out at the width chosen. Vector paths only, no fonts (words are outlines), uncompressed,
// and no dates or IDs, so the same scene always gives the same bytes.
//
// Every shape is written clockwise on the page, as the scene draws them, so shapes that overlap
// within a layer (a liquid module's disc and its bridges) add up under the nonzero rule.

const KAPPA = 0.5522847498307936;              // a quarter circle as one cubic Bezier
const PT_PER_MM = 72 / 25.4;

const num = (v) => {
  const s = (Math.round(v * 1000) / 1000).toFixed(3).replace(/\.?0+$/, '');
  return s === '-0' ? '0' : s;
};
const rgb = (hex) => [1, 3, 5].map((i) => num(parseInt(hex.slice(i, i + 2), 16) / 255)).join(' ');

// PDF text string: plain ASCII escaped, anything else as UTF-16BE in hex.
function pdfString(s) {
  if (/^[\x20-\x7E]*$/.test(s)) return '(' + s.replace(/[\\()]/g, (c) => '\\' + c) + ')';
  let hex = 'FEFF';
  for (const ch of s) {
    const cp = ch.codePointAt(0);
    const units = cp > 0xFFFF ? [0xD800 + ((cp - 0x10000) >> 10), 0xDC00 + ((cp - 0x10000) & 0x3FF)] : [cp];
    for (const u of units) hex += u.toString(16).toUpperCase().padStart(4, '0');
  }
  return '<' + hex + '>';
}

// The drawing operators for one shape, with X and Y mapping scene units to page points.
function shapeOps(s, X, Y, out) {
  const P = (x, y) => `${X(x)} ${Y(y)}`;
  if (s.t === 'rect') {
    out.push(`${P(s.x, s.y)} m ${P(s.x + s.w, s.y)} l ${P(s.x + s.w, s.y + s.h)} l ${P(s.x, s.y + s.h)} l h`);
  } else if (s.t === 'circle') {
    const { cx, cy, r } = s, k = KAPPA * r;
    // right, bottom, left, top: clockwise on the page (y runs down)
    out.push(`${P(cx + r, cy)} m`
      + ` ${P(cx + r, cy + k)} ${P(cx + k, cy + r)} ${P(cx, cy + r)} c`
      + ` ${P(cx - k, cy + r)} ${P(cx - r, cy + k)} ${P(cx - r, cy)} c`
      + ` ${P(cx - r, cy - k)} ${P(cx - k, cy - r)} ${P(cx, cy - r)} c`
      + ` ${P(cx + k, cy - r)} ${P(cx + r, cy - k)} ${P(cx + r, cy)} c h`);
  } else if (s.t === 'rrect') {
    const { x, y, w, h, r } = s, k = KAPPA * r;
    out.push(`${P(x + r, y)} m ${P(x + w - r, y)} l`
      + ` ${P(x + w - r + k, y)} ${P(x + w, y + r - k)} ${P(x + w, y + r)} c ${P(x + w, y + h - r)} l`
      + ` ${P(x + w, y + h - r + k)} ${P(x + w - r + k, y + h)} ${P(x + w - r, y + h)} c ${P(x + r, y + h)} l`
      + ` ${P(x + r - k, y + h)} ${P(x, y + h - r + k)} ${P(x, y + h - r)} c ${P(x, y + r)} l`
      + ` ${P(x, y + r - k)} ${P(x + r - k, y)} ${P(x + r, y)} c h`);
  } else {
    const p = s.pts;
    let d = `${P(p[0], p[1])} m`;
    for (let i = 2; i < p.length; i += 2) d += ` ${P(p[i], p[i + 1])} l`;
    out.push(d + ' h');
  }
}

// A scene's drawing operators, placed on a page: (x0, y0) its top left in points from the page's top
// left, k points a module, pageH the page's height (PDF's y runs up).
function sceneOps(sc, { k, x0 = 0, y0 = 0, pageH }, ops) {
  const H = sc.H || sc.W;
  const X = (x) => num(x0 + x * k), Y = (y) => num(pageH - (y0 + y * k));
  ops.push(`${rgb(sc.paper)} rg`, `${X(0)} ${Y(0)} m ${X(sc.W)} ${Y(0)} l ${X(sc.W)} ${Y(H)} l ${X(0)} ${Y(H)} l h f`);
  for (const l of sc.layers) {
    ops.push(`${rgb(l.fill)} rg`);
    for (const s of l.shapes) shapeOps(s, X, Y, ops);
    ops.push(l.rule === 'evenodd' ? 'f*' : 'f');
  }
}

// The file: pages of { w, h, content } in points.
function pdfFile(pages, title) {
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', null];
  const kids = [];
  for (const p of pages) {
    const page = objects.length + 1;
    kids.push(`${page} 0 R`);
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(p.w)} ${num(p.h)}] /Contents ${page + 1} 0 R /Resources << >> >>`);
    objects.push(`<< /Length ${p.content.length} >>\nstream\n${p.content}endstream`);
  }
  objects[1] = `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${pages.length} >>`;
  objects.push(`<< /Title ${pdfString(title)} /Producer (Tessera) >>`);
  let out = '%PDF-1.4\n%\u00E2\u00E3\u00CF\u00D3\n';
  const offsets = [];
  objects.forEach((body, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${body}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const o of offsets) out += `${String(o).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info ${objects.length} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  // one byte a character: the only characters above 127 are the four in the binary comment
  return Uint8Array.from(out, (ch) => ch.charCodeAt(0));
}

// widthMm: the label's width on paper. Returns the file as bytes.
export function toPDF(sc, { widthMm, title = '' }) {
  const H = sc.H || sc.W;
  const k = (widthMm * PT_PER_MM) / sc.W;                       // points per module
  const ops = [];
  sceneOps(sc, { k, pageH: H * k }, ops);
  return pdfFile([{ w: sc.W * k, h: H * k, content: ops.join('\n') + '\n' }], title);
}

// Words as filled outlines: cap height capPt, centred on cx, the capitals' top at top (points from the
// page's top). fit: the widest they may be.
function textOps(contoursFor, text, { cx, top, capPt, fit, pageH, colour }, ops) {
  const set = contoursFor(text);
  if (!set || !set.contours.length) return;
  let k = capPt / set.cap;
  if (set.width * k > fit) k = fit / set.width;
  const x0 = cx - (set.width * k) / 2;
  ops.push(`${rgb(colour)} rg`);
  for (const c of set.contours) {
    let d = `${num(x0 + c[0][0] * k)} ${num(pageH - (top + c[0][1] * k))} m`;
    for (let i = 1; i < c.length; i++) d += ` ${num(x0 + c[i][0] * k)} ${num(pageH - (top + c[i][1] * k))} l`;
    ops.push(d + ' h');
  }
  ops.push('f');
}

export const SHEETS = { letter: { w: 215.9, h: 279.4, name: 'Letter' }, a4: { w: 210, h: 297, name: 'A4' } };

// A sheet of labels for a print shop or an office printer: every label at widthMm, in a grid with
// crop marks, its tag set under it; as many pages as it takes. labels: [{ scene, tag }].
// contoursFor(text) gives { contours, width, cap } (compose.js's setText, so this file needs no font).
export function sheetPDF(labels, { sheet = 'letter', widthMm, title = '', contoursFor, ink = '#14233A' }) {
  const P = SHEETS[sheet] || SHEETS.letter;
  const pt = (mm) => mm * PT_PER_MM;
  const pageW = pt(P.w), pageH = pt(P.h), margin = pt(12), gap = pt(7), tagCap = pt(2.2), tagGap = pt(1.6);
  const w = pt(widthMm);
  const tall = Math.max(...labels.map((l) => (w * (l.scene.H || l.scene.W)) / l.scene.W));
  const hasTags = labels.some((l) => l.tag);
  const cellH = tall + (hasTags ? tagGap + tagCap * 1.4 : 0);
  const cols = Math.max(1, Math.floor((pageW - 2 * margin + gap) / (w + gap)));
  const rows = Math.max(1, Math.floor((pageH - 2 * margin - pt(6) + gap) / (cellH + gap)));
  const per = cols * rows, pages = [];
  const total = Math.ceil(labels.length / per);
  for (let p = 0; p < total; p++) {
    const ops = [];
    const here = labels.slice(p * per, (p + 1) * per);
    const gridW = cols * w + (cols - 1) * gap, gridH = rows * cellH + (rows - 1) * gap;
    const left = (pageW - gridW) / 2, top = (pageH - pt(6) - gridH) / 2;
    here.forEach((l, i) => {
      const x = left + (i % cols) * (w + gap), y = top + Math.floor(i / cols) * (cellH + gap);
      const k = w / l.scene.W, h = (l.scene.H || l.scene.W) * k;
      sceneOps(l.scene, { k, x0: x, y0: y, pageH }, ops);
      // crop marks: hairlines just outside each corner
      const o = pt(1), len = pt(3);
      ops.push('0.3 w 0 0 0 RG');
      for (const [cx, cy, sx, sy] of [[x, y, -1, -1], [x + w, y, 1, -1], [x, y + h, -1, 1], [x + w, y + h, 1, 1]]) {
        ops.push(`${num(cx + sx * o)} ${num(pageH - cy)} m ${num(cx + sx * (o + len))} ${num(pageH - cy)} l S`);
        ops.push(`${num(cx)} ${num(pageH - (cy + sy * o))} m ${num(cx)} ${num(pageH - (cy + sy * (o + len)))} l S`);
      }
      if (l.tag) textOps(contoursFor, l.tag, { cx: x + w / 2, top: y + h + tagGap, capPt: tagCap, fit: w, pageH, colour: ink }, ops);
    });
    const foot = `Tessera codes, ${labels.length} labels at ${Math.round(widthMm * 10) / 10} mm. Print at actual size (100 %). Page ${p + 1} of ${total}`;
    textOps(contoursFor, foot, { cx: pageW / 2, top: pageH - margin / 2 - pt(2), capPt: pt(1.6), fit: pageW - 2 * margin, pageH, colour: ink }, ops);
    pages.push({ w: pageW, h: pageH, content: ops.join('\n') + '\n' });
  }
  return { bytes: pdfFile(pages, title), pages: total, perPage: per, cols, rows };
}

// Label stock: where each label sits on its sheet, in millimetres. Avery 5160 is built in (several sources
// agree, and its figures add up exactly to a Letter sheet); any other sheet comes from the figures Word
// shows for it (Mailings, Labels, Options, the product, Details), which are Avery's own.
export const STOCK = {
  avery5160: { name: 'Avery 5160 (1 × 2⅝ in, 30 a sheet)', page: { w: 215.9, h: 279.4 }, label: { w: 66.675, h: 25.4 }, cols: 3, rows: 10, top: 12.7, left: 4.7625, pitchX: 69.85, pitchY: 25.4, round: false },
};
const IN = 25.4;
// A sheet from Word's label details (inches or millimetres): page Letter or A4.
export function stockFrom({ unit = 'in', page = 'letter', labelW, labelH, cols, rows, top, side, pitchX, pitchY, round = false }) {
  const k = unit === 'mm' ? 1 : IN, n = (v) => Number(String(v).replace(',', '.')) * k;
  const s = { name: `your sheet (${Math.round(Number(cols)) * Math.round(Number(rows))} a sheet)`, page: page === 'a4' ? { w: 210, h: 297 } : { w: 215.9, h: 279.4 }, label: { w: n(labelW), h: n(labelH) },
    cols: Math.round(Number(cols)), rows: Math.round(Number(rows)), top: n(top), left: n(side), pitchX: n(pitchX), pitchY: n(pitchY), round: !!round };
  const bad = [s.label.w, s.label.h, s.top, s.left, s.pitchX, s.pitchY].some((v) => !(v >= 0)) || !(s.cols >= 1 && s.rows >= 1)
    || s.left + (s.cols - 1) * s.pitchX + s.label.w > s.page.w + 0.5 || s.top + (s.rows - 1) * s.pitchY + s.label.h > s.page.h + 0.5
    || s.pitchX < s.label.w - 0.01 || s.pitchY < s.label.h - 0.01;
  return bad ? null : s;
}

// Labels on real stock: each label's code fitted to its label (inside a 1.5 mm margin; inside the circle
// on round labels), its tag beside it on a wide label or under it on a tall one; as many sheets as it
// takes. align: the alignment page only (each label's outline and number), to print on plain paper and
// hold against a sheet. Returns { bytes, pages, perPage, moduleMm } (the smallest module, for a warning).
export function stockSheetPDF(labels, { stock, title = '', contoursFor, ink = '#14233A', align = false }) {
  const pt = (mm) => mm * PT_PER_MM, S = stock, pageW = pt(S.page.w), pageH = pt(S.page.h), per = S.cols * S.rows;
  const total = align ? 1 : Math.max(1, Math.ceil(labels.length / per)), pages = [];
  let moduleMm = Infinity;
  for (let p = 0; p < total; p++) {
    const ops = [];
    for (let i = 0; i < per; i++) {
      const at = p * per + i, col = i % S.cols, row = Math.floor(i / S.cols);
      const x = pt(S.left + col * S.pitchX), y = pt(S.top + row * S.pitchY), w = pt(S.label.w), h = pt(S.label.h);
      if (align) {
        ops.push('0.4 w 0.5 0.5 0.5 RG');
        if (S.round) {
          const r = w / 2, cx = x + r, cy = pageH - (y + r), k = KAPPA * r;
          ops.push(`${num(cx + r)} ${num(cy)} m ${num(cx + r)} ${num(cy + k)} ${num(cx + k)} ${num(cy + r)} ${num(cx)} ${num(cy + r)} c ${num(cx - k)} ${num(cy + r)} ${num(cx - r)} ${num(cy + k)} ${num(cx - r)} ${num(cy)} c ${num(cx - r)} ${num(cy - k)} ${num(cx - k)} ${num(cy - r)} ${num(cx)} ${num(cy - r)} c ${num(cx + k)} ${num(cy - r)} ${num(cx + r)} ${num(cy - k)} ${num(cx + r)} ${num(cy)} c h S`);
        } else ops.push(`${num(x)} ${num(pageH - y)} m ${num(x + w)} ${num(pageH - y)} l ${num(x + w)} ${num(pageH - y - h)} l ${num(x)} ${num(pageH - y - h)} l h S`);
        textOps(contoursFor, String(i + 1), { cx: x + w / 2, top: y + h / 2 - pt(1.5), capPt: pt(3), fit: w, pageH, colour: ink }, ops);
        continue;
      }
      if (at >= labels.length) continue;
      const l = labels[at], sc = l.scene, H = sc.H || sc.W, m = pt(1.5);
      const wide = S.label.w >= 1.6 * S.label.h && !S.round;
      // the room for the code: the label less its margin; on a round label, the biggest box of the
      // label's own shape inside the circle (its diagonal the circle's diameter)
      let boxW = w - 2 * m, boxH = h - 2 * m, bx = x + m, by = y + m;
      if (S.round) {
        const D = Math.min(w, h) - 2 * m, a = H / sc.W;
        boxW = D / Math.sqrt(1 + a * a); boxH = boxW * a; bx = x + (w - boxW) / 2; by = y + (h - boxH) / 2;
      }
      if (wide) boxW = Math.min(boxW, (boxH * sc.W) / H);                       // the code at the left, as tall as fits
      const tagRoom = !wide && !S.round && l.tag && boxH - (boxW * H) / sc.W > pt(4);
      const k = Math.min(boxW / sc.W, (tagRoom ? boxH - pt(4) : boxH) / H);
      const cw = sc.W * k, ch = H * k;
      const cx0 = wide ? bx : bx + (boxW - cw) / 2, cy0 = wide ? by + (boxH - ch) / 2 : by + ((tagRoom ? boxH - pt(4) : boxH) - ch) / 2;
      sceneOps(sc, { k, x0: cx0, y0: cy0, pageH }, ops);
      moduleMm = Math.min(moduleMm, k / PT_PER_MM);
      if (l.tag && wide) {
        const tx = cx0 + cw + pt(2.5), room = x + w - m - tx;
        textOps(contoursFor, l.tag, { cx: tx + room / 2, top: y + h / 2 - pt(1.6), capPt: pt(3.2), fit: room, pageH, colour: ink }, ops);
      } else if (tagRoom) textOps(contoursFor, l.tag, { cx: x + w / 2, top: cy0 + ch + pt(1.2), capPt: pt(2.2), fit: boxW, pageH, colour: ink }, ops);
    }
    pages.push({ w: pageW, h: pageH, content: ops.join('\n') + '\n' });
  }
  return { bytes: pdfFile(pages, title), pages: total, perPage: per, moduleMm: Number.isFinite(moduleMm) ? moduleMm : 0 };
}
