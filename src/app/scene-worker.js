// Scenes drawn off the page. Molten traces the outline of every colour's metaball field, which at a fine
// density is the longest drawing of all; the page asks this worker for it and stays free meanwhile. A scene is
// plain data, so the same request gives the same scene here as on the page.
import { scene } from '../core/render.js';
import { framed, surround } from '../core/frame.js';

self.onmessage = (e) => {
  const { id, code, look, opts, frame } = e.data;
  try {
    let sc = scene(code, code.cls, look, opts);
    if (frame) {
      if (frame.band) sc = framed(sc, { caption: frame.caption });
      if (frame.ground) sc = surround(sc, { colour: frame.ground });
    }
    self.postMessage({ id, scene: sc });
  } catch (err) {
    self.postMessage({ id, error: String((err && err.message) || err) });
  }
};
