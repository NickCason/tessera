// The living code on the page (core/live.js, living.js): it plays over the code on screen, is read frame by
// frame as a phone would read it, and saves as a video or a GIF. Every stop is a code of the same link. It starts
// with the first of them while the worker makes the rest, waiting at a stop if the next is not there yet. A stop
// that did not read is drawn again in another variant before anyone is told how well the loop reads.
import { GIFEncoder, quantize, applyPalette } from 'gifenc';
import { Muxer, ArrayBufferTarget } from 'mp4-muxer';
import { living, dresser, canLive } from './living.js';
import { readImage } from './scantest.js';
import { recordFrames, videoType } from './ripple.js';
import { shapePath } from './paint.js';
import { forMP4 } from './h264.js';
import { SETTINGS } from '../core/code.js';

const MOVE_MS = 500;                     // from one stop to the next
const stopsNow = () => globalThis.TESSERA_LIVE_STOPS || 12;     // tests shorten it; pages never set it
const LOOKS = 8;                         // frames read in each move
const FLOWS_ON = 0.5;                    // of the picture's own speed, kept through a stop
const GENTLY = 0.55;                     // words and logos move less than a photo, so they can be read as they go
const VIDEO = { width: 1080, fps: 30, rounds: 2 }, GIF = { width: 480, fps: 20 };
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
// A moment for the page between two pieces of work. Not a timer: in a hidden tab those come once a second.
const breath = new MessageChannel(), breathing = [];
breath.port1.onmessage = () => breathing.shift()();
const breathe = () => new Promise((r) => { breathing.push(r); breath.port2.postMessage(0); });

export { canLive };

// env: { post(message): to the solver worker; code(): what is on screen, for the worker, or null; drawn(): { look,
//   scene, invert, solid }; art: the stage; seen(): whether it is in sight; changed(quiet): the living code went on, off or
//   another way (quiet: in nothing the recipe says); say(words, { told, trouble }): its state in words, told when a
//   screen reader should hear it, trouble for a passing notice }
export function liveCodes(env) {
  let on = false, token = 0, reading = 0, motion = 'sway', flowsOn = false;
  let asked = null, tries = [];          // what the worker was asked for, and how often each stop was drawn again
  let made = null, coming = null;        // the loop that plays; the one on its way in its place
  let view = null, raf = 0, at = -1, last = 0, report = null;
  const pace = () => (flowsOn ? FLOWS_ON : 0);

  // again: the same loop, some of its stops in other variants; it takes the place of the one playing when it is whole
  function ask(again = false) {
    const c = env.code();
    if (!c) { stop(); return; }
    const L = stopsNow(), others = c.ranked.filter((v) => v !== c.variant);
    // each stop draws the picture as it stands there; the picture still, they are the best-looking variants, the one
    // on screen first
    const variants = Array.from({ length: L }, (_, k) => (motion !== 'still' ? 0 : k === 0 ? c.variant : others[k - 1] ?? 1000 + k) + (tries[k] || 0) * 101);
    reading++;                                                    // what is being read is about to change
    asked = { id: ++token, text: c.ask.text, again };
    coming = null; report = null;
    env.say(again ? 'Drawing the stops that did not read again' : `Drawing its ${L} codes`, { told: !again });
    env.changed(true);
    env.post({ type: 'live', id: token, ...c.ask, variants, rest: c.variant, motion, strength: c.ask.picture.kind === 'photo' ? 1 : GENTLY, stops: L });
  }
  // from the worker, a stop at a time
  function onLived(m) {
    if (!on || m.id !== token) return;
    if (m.error) { stop(); env.say('', { trouble: `It could not be brought to life: ${m.error}` }); return; }
    if (m.rest) {
      const { look, scene: sc, invert, solid } = env.drawn(), o = SETTINGS.border + (sc.offset || 0), dress = dresser({ n: m.n, look, fixed: m.fixed, solid });
      coming = { dress, W: sc.W, H: sc.H, invert, text: asked.text, loop: { n: m.n, label: [sc.W, sc.H, o, o], under: painter(sc, false), over: painter(sc, true), of: m.of,
        rest: dress.stop(m.rest), intro: dress.move(m.move, null, m.next), stops: [dress.stop(m.stop)], moves: [] } };
      if (!asked.again) play(coming, -1);
      return;
    }
    const { dress, loop } = coming, part = { stop: m.stop && dress.stop(m.stop), move: dress.move(m.move, m.move.flow, m.next) };
    if (part.stop) loop.stops.push(part.stop);
    loop.moves.push(part.move);
    if (!asked.again && view) view.add(part);
    if (!m.done) { env.say(`${asked.again ? 'Drawing the stops that did not read again' : 'Drawing its codes'}: ${m.k + 1} of ${loop.of}`); return; }
    if (asked.again) play(coming, at);
    if (on) measure();
  }
  // what stands still: under the drops, the paper, a band and its words; over them, the finders
  const painter = (sc, over) => (canvas) => {
    const ctx = canvas.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (over) ctx.clearRect(0, 0, canvas.width, canvas.height); else { ctx.fillStyle = sc.paper; ctx.fillRect(0, 0, canvas.width, canvas.height); }
    ctx.setTransform(canvas.width / sc.W, 0, 0, canvas.height / sc.H, 0, 0);
    for (const l of sc.layers) {
      if (l.role === 'tint' || l.role === 'module' || l.role === 'screen' || (l.role === 'finder') !== over) continue;
      const path = new Path2D();
      for (const s of l.shapes) path.addPath(shapePath(s));
      ctx.fillStyle = l.fill;
      ctx.fill(path, l.rule === 'evenodd' ? 'evenodd' : 'nonzero');
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  };

  // A loop put on the stage, over the code on screen (which flows into it: from -1) or over the one playing.
  function play(loop, from) {
    const canvas = document.createElement('canvas'), old = view;
    canvas.className = 'qr-live is-in';
    canvas.setAttribute('aria-hidden', 'true');
    let next;
    try { next = living(canvas, loop.loop); } catch (err) { console.warn('Tessera: a living code could not be drawn:', err); stop(); env.say('', { trouble: 'This browser could not draw it.' }); return; }
    // the graphics chip taken away (a phone short of memory, or long in a pocket): the code at rest again
    canvas.addEventListener('webglcontextlost', () => { if (view && view.canvas === canvas) { stop(); env.say('', { trouble: 'The graphics chip was taken away: the code is at rest again.' }); } });
    const fit = () => { const w = Math.max(64, Math.min(1400, Math.round(env.art.clientWidth * Math.min(2, window.devicePixelRatio || 1)))); next.size(w, Math.round((w * loop.H) / loop.W)); };
    made = loop; view = Object.assign(next, { fit }); at = from; last = 0;
    next.pace(pace());
    fit();
    next.draw(at);
    env.art.append(canvas);
    canvas.getBoundingClientRect();
    canvas.classList.remove('is-in');
    if (old) setTimeout(() => leave(old), 700);
    cancelAnimationFrame(raf);
    const step = (now) => {
      if (!view) return;
      // a long gap (another tab) is no time at all; a stop not made yet is waited for
      const gone = last ? now - last : 0;
      at += (gone > 250 ? 16 : gone) / MOVE_MS;
      last = now;
      if (view.length < view.of) at = Math.min(at, view.length);
      if (env.seen()) { view.fit(); view.draw(at); }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
  }
  const leave = (v) => { v.free(); v.canvas.remove(); };

  // read, a few frames of every move, as they are on a clear screen; a stop that does not read is drawn again in
  // another variant
  async function measure() {
    const mine = ++reading, { loop, W, H, text, invert } = made, L = loop.of, F = L * LOOKS;
    const w = Math.max(480, Math.min(760, Math.round(W * 5.5))), h = Math.round((w * H) / W), ok = [];
    report = null;
    env.changed(true);
    let small = null;
    try {
      small = living(document.createElement('canvas'), loop);
      small.pace(pace());
      small.size(w, h);
      for (let i = 0; i < F; i++) {
        small.draw(i / LOOKS);
        ok.push(await readImage(small.pixels().buffer, w, h, { invert }) === text);
        if (mine !== reading || !on) return;
        if (i % 6 === 5) env.say(`Reading its frames: ${Math.round((100 * (i + 1)) / F)} %`);
      }
    } catch (err) {
      // the reader would not start here: said plainly, the loop still yours to use
      console.warn('Tessera: a living code could not be read:', err);
      if (mine === reading && on) { report = { untested: true }; env.say(words(), { told: true }); env.changed(true); }
      return;
    } finally { if (small) small.free(); }
    const missed = [];
    for (let k = 0; k < L; k++) if (!ok[k * LOOKS]) missed.push(k);
    if (missed.length && Math.max(0, ...missed.map((k) => tries[k] || 0)) < 3) { for (const k of missed) tries[k] = (tries[k] || 0) + 1; ask(true); return; }
    let gap = 0, longest = 0;
    for (let i = 0; i < 2 * F; i++) { if (ok[i % F]) gap = 0; else longest = Math.max(longest, ++gap); }
    report = { share: ok.filter(Boolean).length / F, wait: ((longest + 1) * MOVE_MS) / LOOKS / 1000 };
    env.say(words(), { told: true });
    env.changed(true);
  }
  const words = () => (report.untested ? 'It could not be scan-tested in this browser: try it with a phone.' : report.share === 0 ? 'It does not read: try another motion, or a coarser density.'
    : `It reads in ${Math.round(100 * report.share)} % of its frames, at most ${Math.max(0.1, Math.round(10 * report.wait) / 10)} seconds apart.`);

  function start() { if (on || !env.code()) return; on = true; tries = []; env.changed(); ask(); }
  // quiet: the code itself is changing, so its recipe is written anyway
  function stop({ quiet = false } = {}) {
    if (!on) return;
    on = false; token++; reading++; report = null; coming = null;
    env.post({ type: 'live-stop' });
    cancelAnimationFrame(raf);
    const old = view;
    view = null; made = null;
    if (old) { old.canvas.classList.add('is-in'); setTimeout(() => leave(old), 500); }
    env.say('');
    env.changed(quiet);
  }
  // another motion begins again from the code at rest; whether it slows at a stop only changes how it is drawn
  function set(m, f) {
    const moved = m !== motion, paced = f !== flowsOn;
    motion = m; flowsOn = f;
    if (on && moved) { tries = []; ask(); } else if (on && paced && view) { view.pace(pace()); if (view.length === view.of) measure(); }
    if (moved || paced) env.changed();
  }

  // ---- files: drawn frame by frame at their own size, so they are smooth whatever the page is doing. The loop is the
  // one playing when it was asked for, whatever is done to the page meanwhile.
  async function frames(width, fps, rounds, each) {
    const { loop, W, H } = made, v = living(document.createElement('canvas'), loop);
    try {
      const h = 2 * Math.round((width * H) / W / 2), F = Math.round((loop.of * rounds * MOVE_MS * fps) / 1000);
      v.pace(pace());
      v.size(width, h);
      // a chip taken away in the middle (a phone put in a pocket) would leave the rest of the file blank
      const draw = (at) => { v.draw(at); if (v.lost()) throw new Error('the graphics chip was taken away'); return v.canvas; };
      return await each({ draw, pixels: v.pixels, canvas: v.canvas, w: width, h, frames: F, moves: loop.of, at: (i) => (i * 1000) / fps / MOVE_MS });
    } finally { v.free(); }
  }
  const told = (what) => { let last = 0; return (part) => { if (on && report && performance.now() - last > 200) { last = performance.now(); env.say(`Making the ${what}: ${Math.round(100 * part)} %`); } }; };
  const back = () => { if (on && report) env.say(words()); };

  // MP4 (H.264), frame by frame, where the browser has an encoder; else as the browser records it, in its own time
  async function video() {
    const { width, fps, rounds } = VIDEO, tell = told('video');
    try {
      return await frames(width, fps, rounds, async ({ draw, canvas, w, h, frames: F, at }) => {
        const seconds = F / fps;
        // the plain stream first (h264.js), its frames in order (an encoder in no hurry may send some ahead of others
        // they lean on); one that drops frames to keep up is asked again without the hurry
        for (const [format, latencyMode] of [['annexb', 'realtime'], ['annexb', 'quality'], ['avc', 'quality']]) {
          const config = await h264(w, h, fps, format);
          if (!config) continue;
          try {
            const got = await encoded({ ...config, latencyMode }, F, fps, (i) => draw(at(i)), tell);
            if (got.chunks.length === F) return { blob: mp4Of(got, w, h, fps), ext: 'mp4', w, h, seconds };
            console.warn(`Tessera: the encoder sent ${got.chunks.length} of ${F} frames`);
          } catch (err) { if (/taken away/.test(err.message)) throw err; console.warn('Tessera: the video encoder:', err); }
        }
        if (!videoType()) throw new Error('no video encoder');
        return { ...(await recordFrames(canvas, { frames: F, fps, draw: (i) => draw(at(i)), onProgress: tell })), w, h, seconds };
      });
    } finally { back(); }
  }

  // one set of colours for the whole loop, taken from frames across it, so nothing flickers; in each frame after the
  // first, what has not changed is left out
  async function gif() {
    const { width, fps } = GIF, tell = told('GIF');
    try {
      return await frames(width, fps, 1, async ({ draw, pixels, w, h, frames: F, moves, at }) => {
        const few = 6, step = 5, sample = new Uint8Array(4 * Math.ceil((w * h) / step) * few);
        for (let k = 0, o = 0; k < few; k++) { draw(((k + 0.4) / few) * moves); const px = pixels(); for (let i = 0; i < w * h; i += step, o += 4) sample.set(px.subarray(4 * i, 4 * i + 4), o); }
        const palette = quantize(sample, 255), clear = palette.length, enc = GIFEncoder();
        palette.push([0, 0, 0]);
        let before = null;
        for (let i = 0; i < F; i++) {
          draw(at(i));
          const now = applyPalette(pixels(), palette.slice(0, clear)), out = before ? now.slice() : now;
          if (before) for (let j = 0; j < out.length; j++) if (now[j] === before[j]) out[j] = clear;
          enc.writeFrame(out, w, h, { palette: before ? null : palette, delay: 1000 / fps, repeat: 0, transparent: !!before, transparentIndex: clear, dispose: 1 });
          before = now;
          tell(i / F); await breathe();
        }
        enc.finish();
        return { blob: new Blob([enc.bytes()], { type: 'image/gif' }), ext: 'gif', w, h, seconds: F / fps };
      });
    } finally { back(); }
  }

  return {
    start, stop, set, onLived, video, gif,
    get on() { return on; }, get motion() { return motion; }, get flowsOn() { return flowsOn; }, get ready() { return on && !!report; },
  };
}

// An H.264 set-up this browser can encode at this size, best first; null if none (or no encoder at all).
async function h264(width, height, framerate, format) {
  if (typeof VideoEncoder === 'undefined') return null;
  for (const codec of ['avc1.640028', 'avc1.4D4028', 'avc1.42E028', 'avc1.42001F']) {
    const config = { codec, width, height, bitrate: 12_000_000, framerate, avc: { format } };
    try { if ((await VideoEncoder.isConfigSupported(config)).supported) return config; } catch { /* the next */ }
  }
  return null;
}
// F frames through the encoder: { chunks: [{ data, type, timestamp }], config: what it said of them }, in the order it
// sends them.
async function encoded(config, F, fps, frame, tell) {
  const chunks = [];
  let failed = null, said = null;
  const enc = new VideoEncoder({ error: (e) => { failed = e; }, output: (chunk, meta) => {
    const data = new Uint8Array(chunk.byteLength);
    chunk.copyTo(data);
    chunks.push({ data, type: chunk.type, timestamp: chunk.timestamp });
    if (!said && meta && meta.decoderConfig) said = meta.decoderConfig;
  } });
  try {
    enc.configure(config);
    for (let i = 0; i < F && !failed; i++) {
      const f = new VideoFrame(frame(i), { timestamp: Math.round((i * 1e6) / fps), duration: Math.round(1e6 / fps) });
      try { enc.encode(f, { keyFrame: i % (2 * fps) === 0 }); } finally { f.close(); }
      while (enc.encodeQueueSize > 6 && !failed) await Promise.race([pause(20), new Promise((r) => enc.addEventListener('dequeue', r, { once: true }))]);
      if (i % 5 === 0) { tell(i / F); await breathe(); }
    }
    if (!failed) await enc.flush();
    if (failed) throw failed;
    return { chunks, config: said };
  } finally { if (enc.state !== 'closed') enc.close(); }
}
// The chunks as an MP4. Each is decoded in the order it came and shown at its own time; where one comes before
// others it leans on, the whole is shown as many frames later as any of them comes early.
function mp4Of({ chunks, config }, width, height, fps) {
  const { description, frames } = forMP4(chunks, config && config.description), about = { codec: 'avc1.640028', codedWidth: width, codedHeight: height, ...config, description };
  const muxer = new Muxer({ target: new ArrayBufferTarget(), video: { codec: 'avc', width, height, frameRate: fps }, fastStart: 'in-memory' });
  const turn = (i) => Math.round((i * 1e6) / fps), late = Math.max(0, ...chunks.map((c, i) => turn(i) - c.timestamp));
  chunks.forEach((c, i) => muxer.addVideoChunkRaw(frames[i], c.type, c.timestamp + late, turn(1), i ? undefined : { decoderConfig: about }, c.timestamp + late - turn(i)));
  muxer.finalize();
  return new Blob([muxer.target.buffer], { type: 'video/mp4' });
}
export const canVideo = () => typeof VideoEncoder !== 'undefined' || !!videoType();
