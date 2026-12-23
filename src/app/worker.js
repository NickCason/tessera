// The solver, off the page's thread. For each request it sends, in order:
//   plan     the recommended density, the one used, the densities offered as tiles, the picture's look;
//   tile     a quick code (variant 0) for each tile;
//   variant  each code of the variant pool (the gallery), and, as the best so far improves, a code;
//   code     the code to show: the best-looking of the pool, or the variant asked for; for a photo, grain says
//            whether a grainy camera would read it (core/grain.js);
//   done     with the pool ranked by likeness, so the page can fall back to the next best if the best
//            fails a scan test.
// Keep looking and Shuffle (deep): more variants as well as the pool (the twelve best so far), with
// progress as it goes; done then carries the twelve best of all of them, for the gallery and the next
// search. The background search ('search') does the same quietly, for the request on screen.
// A living code ('live', core/live.js): the codes of its stops and the way every module travels between them,
// posted as 'lived'. It goes on while the background search waits.
// A newer request stops an older one between codes. Results are kept for the last few pictures, so a
// shuffle, a change of style or of density does not compute everything again.
import { encodeVariant, traceVariant, autoVersion, tileVersions, MARK, MARK_LOOK, ENGINE, SETTINGS } from '../core/code.js';
import { pictureFromPixels } from '../core/picture.js';
import { photoPicture } from '../core/photo.js';
import { composePicture } from '../core/compose.js';
import { grainRisk } from '../core/grain.js';
import { warp, warpBase, flowOf, drops } from '../core/live.js';

// An image of your own: its pixels, and the picture each engine makes of them (built when first asked).
let pixels = null, imageOpts = null, imageId = 0, latest = 0;
const images = new Map();
function imageFor(engine) {
  if (!pixels) return null;
  if (!images.has(engine)) images.set(engine, pictureFromPixels(pixels, { ...imageOpts, engine }));
  return images.get(engine);
}
const composites = new Map();
// A photo (the page crops it square): its pixels, and the picture each look makes of them, built when first asked.
let photo = { pixels: null, id: 0 };
const photos = new Map();
// The personal copy's stand-in when there is nothing to draw yet (no words typed): a plain code, never a mark.
const BLANK = { baseFor: (n) => ({ n, dark: new Uint8Array(n * n), cls: new Uint8Array(n * n), prio: new Float64Array(n * n) }) };
const plainLook = (ink) => ({ colors: [null], ink, ring: ink, pupils: [ink, ink, ink], paper: '#FFFFFF' });
const cache = new Map();                                          // picture key -> Map(`${v}|${k}` -> code)
// Between codes the worker yields; while the page is hidden (or ScanLab wants the processor) it waits there
// instead, so a search in a background tab costs nothing until the page is seen again.
let paused = false, resumeWaiters = [];
const tick = () => new Promise((r) => setTimeout(r, 0)).then(() => (paused ? new Promise((r) => resumeWaiters.push(r)) : undefined));
const post = (m) => self.postMessage(m);
const trim = (map, max) => { while (map.size > max) map.delete(map.keys().next().value); };
const summary = (c) => c && ({
  version: c.version, size: c.size, mask: c.mask, ecl: c.ecl, mode: c.mode, text: c.text, match: c.match,
  likeness: c.likeness, variant: c.variant, modules: c.modules, cls: c.cls, dark: c.dark,
});

function memo(key) {
  if (!cache.has(key)) { cache.set(key, new Map()); trim(cache, 8); }
  const m = cache.get(key);
  const encode = (text, v, k, opts) => {
    const id = `${v}|${k}`;
    if (!m.has(id)) m.set(id, encodeVariant(text, v, k, opts));
    return m.get(id);
  };
  encode.put = (v, c) => m.set(`${v}|${c.variant}`, c);            // a code made outside the cache
  return encode;
}
// How a photo's tints stand up to a grainy camera (0 for a picture that has none).
const grainOf = (c, look) => (look.light ? grainRisk(c, look) : 0);
// Better-looking first; ties to the lower variant number.
const better = (a, b) => a.likeness > b.likeness || (a.likeness === b.likeness && a.variant < b.variant);

// spec: { kind: 'mark' | 'words' | 'markwords' | 'own' | 'cobrand', text, textColor }; engine: the
// engine the recipe asked for (the mark alone is the same in every engine).
function pictureFor(spec, engine = ENGINE) {
  const image = imageFor(engine);
  const ink = spec.ink || MARK_LOOK.ink;
  if (spec.kind === 'photo') {
    if (!photo.pixels) return null;
    const key = `photo${photo.id}|${spec.look}|${ink}`;
    if (!photos.has(key)) { photos.set(key, photoPicture(photo.pixels, { look: spec.look, ink })); trim(photos, 6); }
    const p = photos.get(key);
    return { pic: p, look: p.look, key };
  }
  if (spec.kind === 'own') return image ? { pic: image, look: image.look, key: `own${imageId}|${engine}` } : null;
  if (spec.kind === 'words' || spec.kind === 'markwords' || spec.kind === 'cobrand') {
    if (spec.kind === 'cobrand' && !image) return null;
    if ((spec.kind === 'words' || spec.kind === 'markwords') && !String(spec.text || '').trim()) return { pic: BLANK, look: plainLook(ink), key: `blank|${ink}`, standIn: true };
    const key = `${spec.kind}|${spec.text}|${spec.textColor}|${ink}|${spec.kind === 'cobrand' ? imageId : ''}|${engine}`;
    const markLook = { ...MARK_LOOK, ink, ring: ink };            // the rest of the code in the chosen ink
    if (!composites.has(key)) { composites.set(key, composePicture(spec.kind, { text: spec.text, textColor: spec.textColor, image, markLook, engine })); trim(composites, 8); }
    const p = composites.get(key);
    return { pic: p, look: p.look, key };
  }
  return { pic: BLANK, look: plainLook(ink), key: `blank|${ink}`, standIn: true };
}

self.onmessage = async (e) => {
  const m = e.data;
  if (m.type === 'pause') { paused = true; return; }
  if (m.type === 'resume') { paused = false; const w = resumeWaiters; resumeWaiters = []; for (const r of w) r(); return; }
  if (m.type === 'cancel') { latest = null; return; }        // no code on the page: any search stops
  if (m.type === 'photo') {
    photo = { pixels: m.pixels || null, id: photo.id + 1 };
    photos.clear();
    post({ type: 'photo', id: m.id });
    return;
  }
  if (m.type === 'picture') {
    try {
      pixels = m.pixels || null; imageOpts = { ink: m.ink, paper: m.paper }; images.clear(); imageId++;
      const image = imageFor(ENGINE);
      post({ type: 'picture', id: m.id, look: image && image.look, info: image && image.info });
    } catch (err) {
      pixels = null; images.clear();
      post({ type: 'picture', id: m.id, error: String((err && err.message) || err) });
    }
    return;
  }
  if (m.type === 'rank') { rank(m); return; }
  if (m.type === 'live') { await live(m); return; }
  if (m.type === 'live-stop') { living = null; return; }
  if (m.type === 'trace') {
    // Watch it solve: the order the shown code's modules were decided in
    try {
      const P = pictureFor(m.picture, m.engine || ENGINE) || { pic: BLANK };
      const t = traceVariant(m.text, m.version, m.variant, { mode: m.mode, picture: P.pic, ecl: m.ecl === 'M' ? 'M' : 'L' });
      post({ type: 'traced', id: m.id, trace: t });
    } catch (err) { post({ type: 'traced', id: m.id, error: String((err && err.message) || err) }); }
    return;
  }
  if (m.type === 'search') {
    // the background search for the request on screen (same id): no plan, no tiles, nothing sent twice
    if (latest !== m.id) return;
    const ecl = m.ecl === 'M' ? 'M' : 'L';
    const P = pictureFor(m.picture, m.engine || ENGINE);
    if (!P) return;
    const opts = { mode: m.mode, picture: P.pic, ecl };
    await deep(m, m.version, opts, memo(`${m.text}\u0000${m.mode}\u0000${ecl}\u0000${P.key}`), P.look);
    return;
  }
  if (m.type !== 'make') return;
  const { id, text, mode, density, variant, pool } = m;
  const ecl = m.ecl === 'M' ? 'M' : 'L';
  latest = id;
  const P = pictureFor(m.picture, m.engine || ENGINE) || { pic: BLANK, look: plainLook((m.picture && m.picture.ink) || MARK_LOOK.ink), key: 'blank', standIn: true };
  const opts = { mode, picture: P.pic, ecl };
  const encode = memo(`${text}\u0000${mode}\u0000${ecl}\u0000${P.key}`);
  try {
    const auto = autoVersion(text, { ...opts, encode });
    if (!auto) { post({ type: 'none', id }); return; }
    const ver = density === 'auto' ? auto.version : Number(density);
    if (!encode(text, ver, 0, opts)) { post({ type: 'none', id, version: ver }); return; }
    const tiles = tileVersions(auto.version, (v) => !!encode(text, v, 0, opts), { photo: !!(m.picture && m.picture.kind === 'photo') });
    post({ type: 'plan', id, recommended: auto.version, version: ver, longLink: auto.longLink && density === 'auto', small: !!auto.small && density === 'auto', tiles, look: P.look, standIn: !!P.standIn });
    for (const v of tiles) {
      post({ type: 'tile', id, v, code: summary(encode(text, v, 0, opts)) });
      await tick();
      if (latest !== id) return;
    }
    if (m.deep) { await deep(m, ver, opts, encode, P.look); return; }
    // The pool: the gallery's variants. In "best" mode the best so far is shown as it improves.
    const codes = [];
    let best = null;
    for (const k of pool) {
      const c = encode(text, ver, k, opts);
      codes.push(c);
      post({ type: 'variant', id, code: summary(c) });
      if (variant === 'best' && (!best || c.likeness > best.likeness)) { best = c; post({ type: 'code', id, code: summary(c), grain: grainOf(c, P.look), tried: codes.length, of: pool.length }); }
      await tick();
      if (latest !== id) return;
    }
    if (variant !== 'best') { const c = encode(text, ver, Number(variant), opts); post({ type: 'code', id, code: summary(c), grain: grainOf(c, P.look), tried: 1, of: 1 }); }
    const ranked = variant === 'best' ? codes.slice().sort((a, b) => b.likeness - a.likeness || pool.indexOf(a.variant) - pool.indexOf(b.variant)).map(summary) : null;
    post({ type: 'done', id, ranked });
  } catch (err) {
    post({ type: 'error', id, error: String((err && err.message) || err) });
  }
};

// A search past the pool: the pool (the twelve best so far, from the cache) and then more variants, the
// twelve best of all kept (a code outside them is dropped at once, so a long search holds twelve codes).
//   deep.from..deep.to   the next variants in order (Keep looking, and the background search)
//   deep.more            a list of variant numbers (Shuffle: twelve drawn at random)
//   deep.seen            how many variants were tried before this search, for the counts
//   deep.quiet           the background search: the pool is not sent again, a better code comes as
//                        'better' (the page reads it before showing it) and the end as 'searched'
// A newer request stops a search between codes.
async function deep(m, ver, opts, encode, look) {
  const { id, text, pool } = m, d = m.deep, inPool = new Set(pool), top = [];
  const list = d.more ? d.more.filter((k) => !inPool.has(k)) : null;
  const order = list || [];
  if (!list) for (let k = d.from; k < d.to; k++) if (!inPool.has(k)) order.push(k);
  const seen = d.seen ?? pool.length, of = seen + order.length;
  const keep = (c) => {
    let i = top.findIndex((t) => better(c, t));
    if (i < 0) i = top.length;
    if (i >= SETTINGS.variants) return;
    top.splice(i, 0, c);
    if (top.length > SETTINGS.variants) top.pop();
  };
  for (const k of pool) { const c = encode(text, ver, k, opts); keep(c); if (!d.quiet) post({ type: 'variant', id, code: summary(c) }); }
  let shown = top[0];
  if (!d.quiet) post({ type: 'code', id, code: summary(shown), grain: grainOf(shown, look), tried: seen, of });
  for (let n = 0; n < order.length; n++) {
    const c = encodeVariant(text, ver, order[n], opts);
    keep(c);
    const tried = seen + n + 1;
    if (top[0] !== shown) { shown = top[0]; post({ type: d.quiet ? 'better' : 'code', id, code: summary(shown), grain: grainOf(shown, look), tried, of }); }
    else if (tried % 10 === 0) post({ type: 'progress', id, tried, of, quiet: !!d.quiet });
    await tick();
    if (latest !== id) return;
  }
  for (const c of top) encode.put(ver, c);
  post({ type: d.quiet ? 'searched' : 'done', id, ranked: top.map(summary),
    deep: { top: top.map((c) => c.variant), searched: of, next: list ? (d.next ?? SETTINGS.variants) : d.to } });
}

// A living code's loop, sent as it is made so that it can start at once. m.stops: how many; m.variants: which variant
// draws each (another is asked for where one did not read); m.rest: the variant on the page, whose code flows into
// the loop as it begins. First the first stop and the way into it (intro), then each stop with the move that leads to
// it, and last the move back to the first (done). next: the flow of the move after, whose speed the drops land with.
let living = null;
const stopCache = new Map();                                      // picture, motion, stop and variant -> code
async function live(m) {
  const { id, text, mode, version, motion, strength, stops: L, variants } = m, ecl = m.ecl === 'M' ? 'M' : 'L';
  living = id;
  try {
    const P = pictureFor(m.picture, m.engine || ENGINE) || { pic: BLANK, key: 'blank' };
    const photoLook = m.picture && m.picture.kind === 'photo' && P.pic.palette !== undefined ? m.picture : null;
    const pictureAt = (k) => (k === null || motion === 'still' ? P.pic
      : photoLook ? photoPicture(warp(photo.pixels, motion, k / L, strength), { look: photoLook.look, ink: photoLook.ink || MARK_LOOK.ink, palette: P.pic.palette })
        : { baseFor: (n) => warpBase(P.pic.baseFor(n), motion, k / L, strength) });
    // the code at stop k (null: at rest)
    const codeAt = (k) => {
      const v = k === null ? m.rest : variants[k], key = [text, mode, ecl, version, P.key, k === null || motion === 'still' ? '' : `${motion}|${strength}|${L}|${k}`, v].join('\u0000');
      if (!stopCache.has(key)) { stopCache.set(key, encodeVariant(text, version, v, { mode, ecl, picture: pictureAt(k) })); trim(stopCache, 96); }
      return stopCache.get(key);
    };
    const rest = codeAt(null), first = codeAt(0), n = first.size, fixed = first.isFn;
    const skip = Uint8Array.from({ length: n * n }, (_, p) => { const c = p % n, r = (p - c) / n; return (r < 7 && c < 7) || (r < 7 && c >= n - 7) || (r >= n - 7 && c < 7) ? 1 : 0; });
    const flowAt = (k) => flowOf(motion, n, k === null ? null : (k % L) / L, k === null ? 0 : (k % L + 1) / L, strength);
    const stopOf = (c) => (photoLook ? { cls: c.cls } : { cls: c.cls, dark: c.dark });
    const between = (A, B, flow) => ({ drops: drops(A, B, flow, { n, fixed, skip }), flow });
    let flow = flowAt(0), before = first;
    post({ type: 'lived', id, n, fixed, of: L, rest: stopOf(rest), stop: stopOf(first), move: between(rest, first, flowAt(null)), next: flow });
    for (let k = 1; k <= L; k++) {
      await new Promise((r) => setTimeout(r, 0));
      if (living !== id) return;
      const code = k < L ? codeAt(k) : first, next = flowAt(k);
      post({ type: 'lived', id, k, stop: k < L ? stopOf(code) : null, move: between(before, code, flow), next, done: k === L });
      before = code; flow = next;
    }
  } catch (err) {
    post({ type: 'lived', id, error: String((err && err.message) || err) });
  }
}

// Batch: one row's twelve variants at the automatic density, best-looking first (ties to the lower
// number, as the page's own pool). The page draws each and keeps the first that passes every scan test.
function rank(m) {
  const { id, text, mode } = m;
  const ecl = m.ecl === 'M' ? 'M' : 'L';
  try {
    const P = pictureFor(m.picture, m.engine || ENGINE) || { pic: BLANK, look: plainLook((m.picture && m.picture.ink) || MARK_LOOK.ink), key: 'blank' };
    const opts = { mode, picture: P.pic, ecl };
    const auto = autoVersion(text, opts);
    if (!auto) { post({ type: 'ranked', id, none: true }); return; }
    const codes = m.pool.map((k) => encodeVariant(text, auto.version, k, opts));
    const ranked = codes.slice().sort((a, b) => b.likeness - a.likeness || m.pool.indexOf(a.variant) - m.pool.indexOf(b.variant)).map(summary);
    post({ type: 'ranked', id, look: P.look, ranked, grain: grainOf(ranked[0], P.look), longLink: auto.longLink });
  } catch (err) {
    post({ type: 'ranked', id, error: String((err && err.message) || err) });
  }
}
