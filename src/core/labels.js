// Label printers (Brady, Zebra, Dymo and the like): they print dots, black or not, at their own resolution.
// A code for one is a picture at exactly that resolution with a whole number of dots to each module, so no
// module is split between dots, nothing is dithered and nothing blurs; as a one-bit PNG that carries its
// resolution (label software prints it at size), or as ZPL, which a Zebra prints without any software.
import { zlibSync } from 'fflate';
import { dotsOf } from './outline.js';

export const RESOLUTIONS = [203, 300, 600];    // dots an inch: the common thermal and transfer heads
export const LABEL_SIZES = [
  { key: '1x1', name: '1 × 1 in', file: '1x1in', w: 25.4, h: 25.4 },
  { key: '1.5x1.5', name: '1.5 × 1.5 in', file: '1.5x1.5in', w: 38.1, h: 38.1 },
  { key: '2x1', name: '2 × 1 in', file: '2x1in', w: 50.8, h: 25.4 },
  { key: '2x2', name: '2 × 2 in', file: '2x2in', w: 50.8, h: 50.8 },
  { key: '25x25', name: '25 × 25 mm', file: '25x25mm', w: 25, h: 25 },
  { key: '50x25', name: '50 × 25 mm', file: '50x25mm', w: 50, h: 25 },
  { key: '4x6', name: '4 × 6 in', file: '4x6in', w: 101.6, h: 152.4 },
];

// The label in dots, and the code's place on it: k dots a module (the most that fit), centred.
// W x H: the code's label in modules. ok: k is at least 2 (a module of one dot does not survive printing).
export function fitDots(W, H, labelMm, dpi) {
  const Wd = Math.round((labelMm.w / 25.4) * dpi), Hd = Math.round((labelMm.h / 25.4) * dpi);
  const k = Math.floor(Math.min(Wd / W, Hd / H));
  return { Wd, Hd, k, x: Math.floor((Wd - W * k) / 2), y: Math.floor((Hd - H * k) / 2), ok: k >= 2, moduleMm: (k * 25.4) / dpi };
}

// The whole label as bits (1 = a dot printed), from the code's bits (w x h) placed at (x, y).
export function onLabel(bits, w, h, fit) {
  const out = new Uint8Array(fit.Wd * fit.Hd);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (bits[y * w + x]) out[(fit.y + y) * fit.Wd + fit.x + x] = 1;
  return out;
}

// CRC-32 (as PNG chunks use).
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(bytes) { let c = 0xFFFFFFFF; for (const b of bytes) c = CRC[(c ^ b) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }

// A one-bit greyscale PNG of bits (1 = black) w x h, telling label software its resolution.
export function pngOneBit(bits, w, h, dpi) {
  const rowBytes = Math.ceil(w / 8), raw = new Uint8Array((rowBytes + 1) * h);
  for (let y = 0; y < h; y++) {
    const o = y * (rowBytes + 1);                       // filter byte 0, then the row: 1 = white in greyscale
    for (let x = 0; x < w; x++) if (!bits[y * w + x]) raw[o + 1 + (x >> 3)] |= 0x80 >> (x & 7);
    for (let x = w; x < rowBytes * 8; x++) raw[o + 1 + (x >> 3)] |= 0x80 >> (x & 7);
  }
  const chunk = (type, data) => {
    const out = new Uint8Array(12 + data.length), dv = new DataView(out.buffer);
    dv.setUint32(0, data.length);
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    out.set(data, 8);
    dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
    return out;
  };
  const ihdr = new Uint8Array(13), hv = new DataView(ihdr.buffer);
  hv.setUint32(0, w); hv.setUint32(4, h); ihdr[8] = 1; ihdr[9] = 0; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const phys = new Uint8Array(9), pv = new DataView(phys.buffer), ppm = Math.round(dpi / 0.0254);
  pv.setUint32(0, ppm); pv.setUint32(4, ppm); phys[8] = 1;   // pixels a metre, both ways
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('pHYs', phys), chunk('IDAT', zlibSync(raw, { level: 9 })), chunk('IEND', new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

// ZPL for a Zebra: the label's width and length in dots, and the code as one graphic field (^GF, hex),
// placed where fitDots put it. bits: the code's bits, w x h.
export function zplOf(bits, w, h, fit) {
  const rowBytes = Math.ceil(w / 8), hex = [];
  for (let y = 0; y < h; y++) {
    let row = '';
    for (let b = 0; b < rowBytes; b++) {
      let v = 0;
      for (let i = 0; i < 8; i++) { const x = b * 8 + i; if (x < w && bits[y * w + x]) v |= 0x80 >> i; }
      row += v.toString(16).toUpperCase().padStart(2, '0');
    }
    hex.push(row);
  }
  const total = rowBytes * h;
  // the image's hex on one line: plain hex, uncompressed, the form every Zebra has always read
  return `^XA\n^PW${fit.Wd}\n^LL${fit.Hd}\n^LH0,0\n^FO${fit.x},${fit.y}^GFA,${total},${total},${rowBytes},${hex.join('')}^FS\n^XZ\n`;
}

// A label's files from the code's scene (without a Midnight surround: a label printer has one ink).
// size: one of LABEL_SIZES; dpi: the printer's. { fit, png, zpl }, or { fit } alone when too small.
export function labelFiles(sc, size, dpi) {
  const fit = fitDots(sc.W, sc.H || sc.W, size, dpi);
  if (!fit.ok) return { fit };
  const d = dotsOf(sc, fit.k);
  return { fit, png: pngOneBit(onLabel(d.bits, d.w, d.h, fit), fit.Wd, fit.Hd, dpi), zpl: zplOf(d.bits, d.w, d.h, fit) };
}
