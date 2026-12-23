// The ripple: a code's shapes popping in from its centre outward, the way a slide deck might show
// its code. One engine for two things: the morph on the page (the code on screen shrinks away as the
// new one grows in behind the same wave) and the reveal video (a code growing out of blank paper).
//
// Each shape is scaled about its own centre, so a module stays a module while it grows; a finder's
// ring and centre share a centre and grow together. A frame's band and words come in as one piece,
// after the code. Frames are drawn from the scene, so what moves is exactly what is downloaded.

import { shapePath } from './paint.js';

const clamp = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const easeOutBack = (u) => { const c = 1.45; const v = u - 1; return 1 + (c + 1) * v * v * v + c * v * v; };
const easeIn = (u) => u * u;

function centre(s) {
  if (s.t === 'circle') return [s.cx, s.cy];
  if (s.t !== 'poly') return [s.x + s.w / 2, s.y + s.h / 2];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < s.pts.length; i += 2) {
    const x = s.pts[i], y = s.pts[i + 1];
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  return [(x0 + x1) / 2, (y0 + y1) / 2];
}

// Traced outlines (Molten) come as outer edges and the holes inside them: a hole must grow about its
// outline's centre, or it would wander out of it mid-way. Each polygon is anchored to the outermost
// polygon that holds it.
function inside(x, y, p) {
  let c = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    if ((p[i + 1] > y) !== (p[j + 1] > y) && x < ((p[j] - p[i]) * (y - p[i + 1])) / (p[j + 1] - p[i + 1]) + p[i]) c = !c;
  }
  return c;
}
function anchors(shapes) {
  const own = shapes.map(centre);
  if (!shapes.every((s) => s.t === 'poly')) return own;
  const box = shapes.map((s) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < s.pts.length; i += 2) { x0 = Math.min(x0, s.pts[i]); x1 = Math.max(x1, s.pts[i]); y0 = Math.min(y0, s.pts[i + 1]); y1 = Math.max(y1, s.pts[i + 1]); }
    return [x0, y0, x1, y1];
  });
  const parent = shapes.map((s, i) => {
    let best = -1, area = Infinity;
    shapes.forEach((o, j) => {
      const a = box[j], b = box[i];
      if (j === i || a[0] > b[0] || a[1] > b[1] || a[2] < b[2] || a[3] < b[3]) return;
      const ar = (a[2] - a[0]) * (a[3] - a[1]);
      if (ar < area && inside(s.pts[0], s.pts[1], o.pts)) { best = j; area = ar; }
    });
    return best;
  });
  return shapes.map((s, i) => { let r = i; for (let n = 0; parent[r] >= 0 && n < shapes.length; n++) r = parent[r]; return own[r]; });
}

// A scene made ready to animate: each shape's path, centre and place in the wave (0 at the code's
// centre, 1 at its corners; a frame's parts after the code, at 1.1).
export function prepare(sc) {
  const W = sc.W, H = sc.H || sc.W, cx = W / 2, cy = W / 2, far = Math.hypot(cx, cy);
  const band = [W / 2, W + (H - W) / 2];
  return {
    W, H, paper: sc.paper,
    layers: sc.layers.map((layer) => {
      const l = { ...layer, shapes: layer.shapes.filter((s) => !s.trap) };   // (what lies hidden under a neighbour, which may come later)
      const framePart = l.role === 'band' || l.role === 'knockout';
      const at = framePart ? null : l.rule === 'evenodd' ? anchors(l.shapes) : l.shapes.map(centre);
      return {
        fill: l.fill, rule: l.rule === 'evenodd' ? 'evenodd' : 'nonzero',
        shapes: l.shapes.map((s, i) => {
          const [ax, ay] = framePart ? band : at[i];
          return { path: shapePath(s), ax, ay, at: framePart ? 1.1 : Math.hypot(ax - cx, ay - cy) / far };
        }),
      };
    }),
  };
}

// Draw one moment. ctx is set up by the caller for scene units (W across). The wave front reaches a
// shape at wave x its place; it then takes grow seconds to come in (or go out).
function drawScene(ctx, P, t, { wave, grow, out = false, lag = 0 }) {
  for (const l of P.layers) {
    const path = new Path2D();
    let any = false;
    for (const s of l.shapes) {
      const u = clamp((t - lag - s.at * wave) / grow);
      const f = out ? 1 - easeIn(u) : easeOutBack(u);
      if (f <= 0.001) continue;
      any = true;
      if (f === 1) path.addPath(s.path);
      else path.addPath(s.path, new DOMMatrix([f, 0, 0, f, s.ax * (1 - f), s.ay * (1 - f)]));
    }
    if (any) { ctx.fillStyle = l.fill; ctx.fill(path, l.rule); }
  }
}

// One frame of a ripple from `from` (or blank paper) to `to`, at t seconds, on a canvas whose whole
// area shows the label. Returns true while anything still moves.
export function drawRipple(ctx, from, to, t, { wave = 0.5, grow = 0.3 } = {}) {
  const cw = ctx.canvas.width, ch = ctx.canvas.height;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = (from || to).paper;
  ctx.fillRect(0, 0, cw, ch);
  // a new paper colour spreads with the wave front
  if (from && from.paper !== to.paper) {
    const k = cw / to.W, r = (clamp(t / (wave + grow)) * 1.5) * Math.hypot(to.W, to.H) * k;
    ctx.fillStyle = to.paper;
    ctx.beginPath(); ctx.arc((to.W / 2) * k, (to.W / 2) * k, r, 0, 2 * Math.PI); ctx.fill();
  }
  if (from) { ctx.setTransform(cw / from.W, 0, 0, cw / from.W, 0, 0); drawScene(ctx, from, t, { wave, grow, out: true }); }
  ctx.setTransform(cw / to.W, 0, 0, cw / to.W, 0, 0);
  drawScene(ctx, to, t, { wave, grow, lag: from ? grow * 0.35 : 0 });
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  return t < 1.1 * wave + grow * 1.35;
}
export const rippleLength = ({ wave = 0.5, grow = 0.3 } = {}, morph = true) => 1.1 * wave + grow * (morph ? 1.35 : 1);

// The reveal as a video: blank paper, the code rippling in, then held. MP4 where the browser can write
// it (Edge, Chrome), else WebM. Frames are drawn at a steady rate and handed to the recorder one by
// one, so the video is smooth even if the page is busy.
export function videoType() {
  if (typeof MediaRecorder === 'undefined') return null;
  // H.264 in MP4 (what PowerPoint plays) by name; a browser without it gets WebM, named so, rather than
  // another codec in an MP4 box
  for (const [type, ext] of [['video/mp4;codecs=avc1.42E01F', 'mp4'], ['video/mp4;codecs=avc1', 'mp4'], ['video/webm;codecs=vp9', 'webm'], ['video/webm', 'webm']]) {
    if (MediaRecorder.isTypeSupported(type)) return { type, ext };
  }
  return null;
}
export async function recordReveal(sc, { width = 1080, fps = 30, hold = 1.6, wave = 1.1, grow = 0.45, onProgress = () => {} } = {}) {
  const P = prepare(sc), canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = 2 * Math.round((width * P.H) / P.W / 2);            // even, as video encoders want
  const ctx = canvas.getContext('2d'), lead = 0.3, length = lead + 1.1 * wave + grow + hold;
  const v = await recordFrames(canvas, { frames: Math.round(length * fps), fps, draw: (i) => drawRipple(ctx, null, P, i / fps - lead, { wave, grow }), onProgress });
  return { ...v, width: canvas.width, height: canvas.height, seconds: length };
}
// A canvas's frames, drawn one by one (draw(i)) and recorded as they come, at their own pace: { blob, ext }.
export async function recordFrames(canvas, { frames, fps, draw, onProgress = () => {} }) {
  const kind = videoType();
  if (!kind) throw new Error('This browser cannot record video.');
  draw(0);
  const stream = canvas.captureStream(0), track = stream.getVideoTracks()[0];
  const rec = new MediaRecorder(stream, { mimeType: kind.type, videoBitsPerSecond: 8_000_000 });
  const chunks = [];
  rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
  const done = new Promise((res) => { rec.onstop = res; });
  rec.start();
  let t0 = performance.now();
  for (let i = 0; i <= frames; i++) {
    // a hidden tab's timers come once a second: the recording waits there, and goes on when the page is seen again
    if (document.hidden) {
      const since = performance.now();
      rec.pause();
      await new Promise((r) => document.addEventListener('visibilitychange', r, { once: true }));
      rec.resume();
      t0 += performance.now() - since;
    }
    const wait = t0 + (i * 1000) / fps - performance.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    draw(i);
    track.requestFrame();
    onProgress(i / frames);
  }
  await new Promise((r) => setTimeout(r, 1000 / fps));
  rec.stop();
  await done;
  track.stop();
  let blob = new Blob(chunks, { type: kind.type.split(';')[0] });
  if (kind.ext === 'webm') blob = new Blob([withDuration(new Uint8Array(await blob.arrayBuffer()), frames / fps)], { type: blob.type });
  return { blob, ext: kind.ext };
}

// A recorder's WebM says nothing of its length (it was written live), so players show none and some
// will not seek. This writes the length into the file's Info element (EBML), as a finished file has.
// Anything it does not recognise, it leaves as it was.
function withDuration(b, seconds) {
  const vint = (at) => {                                     // a size: [value, bytes used]
    const first = b[at];
    let len = 1;
    while (len <= 8 && !(first & (0x80 >> (len - 1)))) len++;
    if (len > 8) return null;
    let v = first & (0xFF >> len);
    for (let i = 1; i < len; i++) v = v * 256 + b[at + i];
    return [v, len, v === 2 ** (7 * len) - 1];               // all ones: size unknown
  };
  const idAt = (at) => { let len = 1; while (len <= 4 && !(b[at] & (0x80 >> (len - 1)))) len++; let v = 0; for (let i = 0; i < len; i++) v = v * 256 + b[at + i]; return [v, len]; };
  const size = (n) => { let len = 1; while (n >= 2 ** (7 * len) - 1) len++; const out = []; for (let i = len - 1; i >= 0; i--) out.push(Math.floor(n / 2 ** (8 * i)) & 0xFF); out[0] |= 0x80 >> (len - 1); return out; };
  try {
    let at = 0;
    const [ebml, el] = idAt(at); if (ebml !== 0x1A45DFA3) return b;
    const [hs, hl] = vint(at + el); at += el + hl + hs;      // past the EBML header
    const [seg, sl] = idAt(at); if (seg !== 0x18538067) return b;
    const [, szl] = vint(at + sl); at += sl + szl;             // into the Segment
    while (at < b.length) {
      const [id, il] = idAt(at);
      const [n, nl, unknown] = vint(at + il);
      if (unknown) return b;
      if (id === 0x1549A966) {                                 // Info
        const body = b.subarray(at + il + nl, at + il + nl + n);
        let scale = 1e6;                                       // TimecodeScale's default: milliseconds
        for (let p = at + il + nl, end = p + n; p < end;) {
          const [cid, cl] = idAt(p);
          const [cn, cnl] = vint(p + cl);
          if (cid === 0x4489) return b;                        // already has one
          if (cid === 0x2AD7B1) { let v = 0; for (let i = 0; i < cn; i++) v = v * 256 + b[p + cl + cnl + i]; scale = v; }
          p += cl + cnl + cn;
        }
        const dur = new Uint8Array(11);
        dur.set([0x44, 0x89, 0x88]);
        new DataView(dur.buffer).setFloat64(3, (seconds * 1e9) / scale);
        const head = [...b.subarray(at, at + il), ...size(n + dur.length)];
        const out = new Uint8Array(b.length + head.length - (il + nl) + dur.length);
        out.set(b.subarray(0, at));
        out.set(head, at);
        out.set(body, at + head.length);
        out.set(dur, at + head.length + n);
        out.set(b.subarray(at + il + nl + n), at + head.length + n + dur.length);
        return out;
      }
      at += il + nl + n;
    }
  } catch { /* leave the file as it was */ }
  return b;
}
