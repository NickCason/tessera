// The drawing worker: what takes long to draw is made here, and the page stays free meanwhile. Molten scenes
// (every colour's outline traced), the PDF, the DXF and the batch's sheet of labels, each from files.js.
import { MAKE } from './files.js';

self.onmessage = (e) => {
  const m = e.data;
  try {
    const out = MAKE[m.type](m);
    self.postMessage({ ...out, id: m.id }, out.bytes ? [out.bytes.buffer] : []);
  } catch (err) {
    self.postMessage({ id: m.id, error: String((err && err.message) || err) });
  }
};
