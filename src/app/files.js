// What takes long to draw, made from what a label is: its code, its look, its style and its frame. Pure: the
// drawing worker (scene-worker.js) runs these so the page stays free, the page runs the same ones if the
// worker cannot, and either gives the same bytes.
//
// A label: { code: { size, modules, dark, cls }, look, opts: { border, style, solid, draft },
//            frame: null | { band, caption, ground } }
import { scene } from '../core/render.js';
import { framed, surround } from '../core/frame.js';
import { toPDF, sheetPDF, stockSheetPDF } from '../core/pdf.js';
import { outlines, toDXF } from '../core/outline.js';
import { textOutline } from '../core/batch.js';

export function drawLabel({ code, look, opts, frame }) {
  const sc = scene(code, code.cls, look, opts);
  if (!frame) return sc;
  const label = frame.band ? framed(sc, { caption: frame.caption }) : sc;
  return frame.ground ? surround(label, { colour: frame.ground }) : label;
}

export const MAKE = {
  scene: (m) => ({ scene: drawLabel(m) }),
  // widthMm: the label's width in print
  pdf: (m) => ({ bytes: toPDF(drawLabel(m), { widthMm: m.widthMm, title: m.title }) }),
  // the code alone is cut, not On black's surround; kerf: the laser's, in mm (the dark parts drawn half of it
  // smaller all round)
  dxf: (m) => {
    const sc = drawLabel(m), cut = sc.inner || sc, cutMm = (m.widthMm * cut.W) / sc.W;
    return { bytes: new TextEncoder().encode(toDXF(outlines(cut, { shrink: (m.kerf || 0) / 2 / (cutMm / cut.W) }), { W: cut.W, H: cut.H, widthMm: cutMm })) };
  },
  // the batch's sheet: labels, each with its tag; stock: a label sheet's figures, else plain paper
  sheet: (m) => {
    const labels = m.labels.map((l) => ({ scene: drawLabel(l), tag: l.tag }));
    return m.stock ? stockSheetPDF(labels, { stock: m.stock, title: m.title, contoursFor: textOutline })
      : sheetPDF(labels, { sheet: m.sheet, widthMm: m.widthMm, title: m.title, contoursFor: textOutline });
  },
};
