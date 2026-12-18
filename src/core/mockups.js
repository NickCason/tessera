// Mockups: the code where it will live, to judge it at a glance before it goes out. A nameplate on a
// panel, a business card, a slide and a sticker, each drawn as one SVG: the code exactly as downloaded,
// and words as Montserrat ExtraBold outlines (no font file, so the picture is the same everywhere and exports
// sharp). Flat, like the page: no glow, no fake depth. The personal copy: no company logo, the press palette.
import { textOutline } from './batch.js';

const INK = '#000000', MAGENTA = '#D10070', GREY = '#3D4247', PAPER = '#FFFFFF';

const r2 = (v) => Math.round(v * 100) / 100;
const esc = (s) => String(s).replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));

// Words as one path: capitals cap high, their top at y; anchored at x (start, middle or end); shrunk to
// fit maxWidth. Returns { svg, width }.
function words(text, { x, y, cap, fill, anchor = 'start', maxWidth = Infinity }) {
  const t = String(text || '').trim();
  if (!t) return { svg: '', width: 0 };
  const o = textOutline(t);
  let k = cap / o.cap;
  if (o.width * k > maxWidth) k = maxWidth / o.width;
  const w = o.width * k, x0 = anchor === 'middle' ? x - w / 2 : anchor === 'end' ? x - w : x;
  let d = '';
  for (const c of o.contours) {
    d += `M${r2(x0 + c[0][0] * k)} ${r2(y + c[0][1] * k)}`;
    for (let i = 1; i < c.length; i++) d += `L${r2(x0 + c[i][0] * k)} ${r2(y + c[i][1] * k)}`;
    d += 'Z';
  }
  return { svg: `<path fill="${fill}" d="${d}"/>`, width: w };
}
// An SVG file placed inside another at (x, y), w wide (its own shape kept).
function place(svg, x, y, w) {
  const vb = svg.match(/viewBox="([^"]+)"/)[1].split(/\s+/).map(Number);
  const h = (w * vb[3]) / vb[2];
  return { svg: svg.replace(/<svg\b[^>]*>/, (tag) => `<svg x="${r2(x)}" y="${r2(y)}" width="${r2(w)}" height="${r2(h)}" viewBox="${vb.join(' ')}"${/xmlns=/.test(tag) ? ' xmlns="http://www.w3.org/2000/svg"' : ''}>`), h };
}
const doc = (w, h, title, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w * 8}" height="${h * 8}"><title>${esc(title)}</title>${body}</svg>`;

export const MOCKUPS = [
  { key: 'nameplate', name: 'Plaque', note: 'On a wall by the door, 120 by 60 mm' },
  { key: 'card', name: 'Business card', note: '3.5 by 2 inches' },
  { key: 'slide', name: 'Slide', note: '16 by 9' },
  { key: 'sticker', name: 'Sticker', note: 'Die-cut, on a laptop lid' },
];

// code: the code's SVG as downloaded (its label: framed or not) and its shape (W x H modules).
// tag: the words on the code or the label's caption (or ''); link: what the code opens; line: what to
// print about it instead of the link (a Wi-Fi network's name, never its password); person: { name,
// title } for the business card, from a contact card.
export function mockup(key, { codeSVG, W, H, tag = '', link = '', line = '', person = null }) {
  const ink = INK, accent = MAGENTA, paper = PAPER;
  const host = line || (() => { try { const u = new URL(link); return (u.hostname.replace(/^www\./, '') + u.pathname).replace(/\/$/, ''); } catch { return ''; } })();
  if (key === 'nameplate') {
    const w = 120, h = 60, codeW = 40 * Math.min(1, W / H);
    const code = place(codeSVG, w - 8 - codeW, (h - (codeW * H) / W) / 2, codeW);
    const title = words(tag || 'Welcome', { x: 9, y: 16, cap: 7, fill: ink, maxWidth: w - codeW - 26 });
    const sub = words('Point your phone camera at the code', { x: 9, y: 30, cap: 2.4, fill: ink, maxWidth: w - codeW - 26 });
    const line = words(host, { x: 9, y: 36, cap: 2.1, fill: GREY, maxWidth: w - codeW - 26 });
    const screws = [[4.5, 4.5], [w - 4.5, 4.5], [4.5, h - 4.5], [w - 4.5, h - 4.5]].map(([x, y]) =>
      `<circle cx="${x}" cy="${y}" r="2" fill="#9AA2AC"/><path d="M${x - 1.2} ${y}h2.4" stroke="#6B7480" stroke-width="0.5"/>`).join('');
    return doc(w, h, `Plaque with the code for ${link}`,
      `<rect width="${w}" height="${h}" rx="2" fill="#D6DBE0"/><rect x="0.6" y="0.6" width="${w - 1.2}" height="${h - 1.2}" rx="1.6" fill="none" stroke="#A7AFB8" stroke-width="0.6"/>`
      + screws + title.svg + sub.svg + line.svg
      + `<rect x="${r2(w - 9 - codeW)}" y="${r2((h - (codeW * H) / W) / 2 - 1)}" width="${r2(codeW + 2)}" height="${r2((codeW * H) / W + 2)}" rx="0.6" fill="${paper}"/>` + code.svg);
  }
  if (key === 'card') {
    const w = 89, h = 51, codeW = 30 * Math.min(1, (W / H) * 1.1);
    const code = place(codeSVG, w - 6 - codeW, (h - (codeW * H) / W) / 2, codeW);
    const name = words((person && person.name) || 'Your name', { x: 7, y: 9, cap: 4.2, fill: ink, maxWidth: w - codeW - 18 });
    const role = words((person && person.title) || (person ? '' : 'Maker of things'), { x: 7, y: 16, cap: 2.4, fill: GREY, maxWidth: w - codeW - 18 });
    const site = words(host.split('/')[0], { x: 7, y: h - 9.5, cap: 2.2, fill: ink, maxWidth: w - codeW - 18 });
    return doc(w, h, `Business card with the code for ${link}`,
      `<rect width="${w}" height="${h}" fill="${paper}"/><rect width="${w}" height="${h}" fill="none" stroke="#C9CED6" stroke-width="0.4"/>`
      + `<rect x="0" y="${h - 3}" width="${w}" height="3" fill="${ink}"/><rect x="0" y="${h - 3}" width="22" height="3" fill="${accent}"/>`
      + name.svg + role.svg + site.svg + code.svg);
  }
  if (key === 'slide') {
    const w = 160, h = 90, codeH = 62, codeW = (codeH * W) / H;
    const code = place(codeSVG, w - 12 - codeW, (h - codeH) / 2 - 2, codeW);
    const left = w - codeW - 34;
    const head = words(tag || 'Scan to open it on your phone', { x: 12, y: 26, cap: 7, fill: ink, maxWidth: left });
    const sub = words(host, { x: 12, y: 40, cap: 3, fill: GREY, maxWidth: left });
    return doc(w, h, `Slide with the code for ${link}`,
      `<rect width="${w}" height="${h}" fill="${paper}"/><rect width="${w}" height="${h}" fill="none" stroke="#C9CED6" stroke-width="0.4"/>`
      + head.svg + `<rect x="12" y="${26 + 10}" width="18" height="1" fill="${accent}"/>` + sub.svg + code.svg);
  }
  // sticker: the label on a die-cut white backing, on a dark laptop lid
  const w = 100, h = 100, codeW = 64 * Math.min(1, (W / H) * 1.05), codeH = (codeW * H) / W;
  const pad = 5, sx = (w - codeW) / 2, sy = (h - codeH) / 2;
  const code = place(codeSVG, sx, sy, codeW);
  return doc(w, h, `Sticker with the code for ${link}`,
    `<rect width="${w}" height="${h}" fill="#2B3038"/><circle cx="${w / 2}" cy="${h / 2}" r="${w * 0.62}" fill="#343A43"/>`
    + `<rect x="${r2(sx - pad)}" y="${r2(sy - pad)}" width="${r2(codeW + 2 * pad)}" height="${r2(codeH + 2 * pad)}" rx="5" fill="${paper}"/>`
    + `<rect x="${r2(sx - pad + 0.8)}" y="${r2(sy - pad + 0.8)}" width="${r2(codeW + 2 * pad - 1.6)}" height="${r2(codeH + 2 * pad - 1.6)}" rx="4.3" fill="none" stroke="#D5DAE0" stroke-width="0.3" stroke-dasharray="1 1"/>`
    + code.svg);
}
