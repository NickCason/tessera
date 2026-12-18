// Frames and finishes. A frame puts a band under the code, in the code's ink, carrying the mark
// and a caption (a call to action: "Scan me", "Manual for this panel") set in Montserrat ExtraBold.
// Both are outlines, knocked out of the band in the paper's colour: no font file, so the label is the
// same in SVG, PDF and DXF on every computer. The code itself, quiet zone included, is untouched above
// the band, so the band never stands where a reader needs white.
import { setText } from './compose.js';
import { FONT } from './glyphs.js';
import { SHAPES, markBox } from './mark.js';

export const BAND = 0.2;                       // the band's height, as a share of the code's width
export const CAPTION_MAX = 40;                 // characters

// The scene with a band under it: W x (W + B), B at least 6 modules.
export function framed(sc, { caption = '', mark = false } = {}) {
  const W = sc.W, B = Math.max(6, Math.round(W * BAND)), H = W + B;
  const text = String(caption).replace(/\s+/g, ' ').trim().slice(0, CAPTION_MAX);
  // sizes in modules: the mark, the caption's capital height, the gap between them
  // the band carries the caption alone, unless `mark` asks for the Tessera mark beside it
  let side = mark ? 0.58 * B : 0, cap = 0.36 * B, gap = mark ? 0.3 * B : 0;
  const set = text ? setText([text]) : null;
  const k = () => cap / FONT.meta.cap;                       // font units to modules
  let width = side + (set ? gap + set.width * k() : 0);
  const room = W - 2 * Math.max(2, 0.08 * W);
  if (width > room) { const f = room / width; side *= f; cap *= f; gap *= f; width = room; }
  const x0 = (W - width) / 2, yc = W + B / 2;
  const layers = [{ fill: sc.ink, rule: 'nonzero', shapes: [{ t: 'rect', x: 0, y: W, w: W, h: B }], role: 'band' }];
  // the mark, one layer a shape (its paths are filled nonzero, as the file draws them)
  const box = markBox(SHAPES), m = side / box.side;
  for (const s of mark ? SHAPES : []) {
    layers.push({ fill: sc.paper, rule: 'nonzero', role: 'knockout',
      shapes: s.polys.map((p) => ({ t: 'poly', pts: p.flatMap(([x, y]) => [x0 + (x - box.x) * m, yc - side / 2 + (y - box.y) * m]) })) });
  }
  if (set) {
    const s = k(), tx = x0 + side + gap, ty = yc - cap / 2;
    layers.push({ fill: sc.paper, rule: 'nonzero', role: 'knockout',
      shapes: set.contours.map((c) => ({ t: 'poly', pts: c.flatMap(([x, y]) => [tx + x * s, ty + y * s]) })) });
  }
  return { ...sc, H, layers: [...sc.layers, ...layers], frame: { band: B, caption: text } };
}

// One colour: every module, finder and word in a single ink, for label printers and engraving. Black,
// so a one-bit printer neither dithers nor drops it; on black, the ink (white) stays.
export const BLACK = '#000000';
export function oneColour(look) {
  const ink = look.inverted ? look.ink : BLACK;
  return { ...look, colors: look.colors.map((c) => (c ? ink : c)), tintBase: undefined, light: undefined, ink, ring: ink, pupils: look.pupils.map(() => ink) };
}

// On black: the label on a dark ground. The code keeps its own white tile (its quiet zone, rounded) inside a dark
// surround, so it reads as any code does; only the surroundings are dark. A frame's band, dark already,
// runs into the surround with its words in white. inner: the label without the surround (for the DXF,
// which engraves the code, not the surround).
export const SURROUND = 2.5;                   // modules of dark ground round the tile
export function surround(sc, { colour, margin = SURROUND } = {}) {
  const M = margin, H = sc.H || sc.W, W2 = sc.W + 2 * M, H2 = H + 2 * M;
  const shift = (s) => {
    if (s.t === 'circle') return { ...s, cx: s.cx + M, cy: s.cy + M };
    if (s.t === 'poly') return { ...s, pts: s.pts.map((v) => v + M) };
    return { ...s, x: s.x + M, y: s.y + M };
  };
  const tile = { fill: sc.paper, rule: 'nonzero', role: 'tile', shapes: [{ t: 'rrect', x: M, y: M, w: sc.W, h: sc.W, r: 1.5 }] };
  // with a band, the tile's lower corners are square where the band meets it
  if (H > sc.W) tile.shapes = [{ t: 'rrect', x: M, y: M, w: sc.W, h: sc.W, r: 1.5 }, { t: 'rect', x: M, y: M + sc.W - 2, w: sc.W, h: 2 }];
  return {
    ...sc, W: W2, H: H2, paper: colour, offset: M, inner: sc,
    layers: [tile, ...sc.layers.map((l) => ({ ...l, shapes: l.shapes.map(shift) }))],
  };
}
