// Tessera, the page. A link in; out comes a code that draws a photo, words or a logo with its own
// modules: the best-looking of a pool of twelve variants that passes every scan test, in the look you choose.
// Densities and variants are tiles, each drawn and read back as it appears.
import { icon, mount, toast, uploadFiles, countTo, openDialog, closeDialog, busy } from '../ui/kit.js';
import SAMPLE_PHOTO from './sample-photo.js';
import { toSVG, SCREENED } from '../core/render.js';
import { oneColour } from '../core/frame.js';
import { MAKE, drawLabel } from './files.js';
import { prepare, drawRipple, videoType, recordReveal } from './ripple.js';
import { liveCodes, canLive, canVideo } from './live.js';
import { MOTIONS } from '../core/live.js';
import { initBatch } from './batch.js';
import { checkLink } from '../core/linkcheck.js';
import { KINDS, buildPayload, readPayload, payloadName, holdsSecret, fieldProblems } from '../core/payload.js';
import { playSolve } from './inside.js';
import { reportHTML, printReport } from './report.js';
import { LABEL_SIZES, fitDots, labelFiles } from '../core/labels.js';
import { mockup, MOCKUPS } from '../core/mockups.js';
import { layout, ECL } from '../core/qart.js';
import { normaliseLink, codeId, printCm, fileStem, SETTINGS, MARK_LOOK, NIGHT, midnight, ENGINE } from '../core/code.js';
import { MARK_SVG, SHAPES, markBox } from '../core/mark.js';
import { GRAINY } from '../core/grain.js';
import { PLAIN, ZOOM_MAX, fitFraming, squareOf, adjust, isPlain, framingText, framingFrom } from '../core/framing.js';
import { rasterize, decode, readerBytes } from './check.js';
import { CONDITIONS, LEVELS, scanScene, readScene, startScanWorker } from './scantest.js';
import { cameraAvailable, cameraScan } from './camera.js';
import WORKER_SOURCE from 'virtual:worker';
import SCANLAB_SOURCE from 'virtual:scanlab';
import SCAN_SOURCE from 'virtual:scan';
import SCENE_SOURCE from 'virtual:scene';
import { DAMAGE, TRIALS, seedOf } from '../core/scanlab.js';

const $ = (id) => document.getElementById(id);
for (const el of document.querySelectorAll('[data-i]')) el.insertAdjacentHTML('afterbegin', icon(el.dataset.i, { size: 18 }));
mount();

const ui = {
  link: $('link'), art: $('art'), chip: $('stateChip'), meta: $('codeMeta'), variantLine: $('variantLine'),
  shuffle: $('shuffle'), best: $('best'), more: $('more'), overlay: $('overlay'), solid: $('solid'), banner: $('banner'),
  reads: $('fReads'), size: $('fSize'), like: $('fLike'), print: $('fPrint'), id: $('fId'),
  png: $('dlPng'), svg: $('dlSvg'), copy: $('copyPng'), scanThis: $('scanThis'), scanCam: $('scanCam'),
  scanRows: $('scanRows'), scanMeta: $('scanMeta'), tiles: $('tiles'), gallery: $('gallery'), galleryMeta: $('galleryMeta'),
  sizeSel: $('size'), variantNo: $('variantNo'), words: $('words'), wordsBox: $('wordsBox'), uploadBox: $('uploadBox'),
  photoBox: $('photoBox'), photoNote: $('photoNote'), upLeadText: $('upLeadText'), strip: $('strip'), slugId: $('slugId'),
  upload: $('upload'), camDialog: $('camDialog'), camVideo: $('camVideo'), camMarks: $('camMarks'), camChip: $('camChip'), camRead: $('camRead'),
  styleNote: $('styleNote'), oneColour: $('oneColour'), caption: $('caption'), captionBox: $('captionBox'),
  printWidth: $('printWidth'), printHint: $('printHint'), pdf: $('dlPdf'), dxf: $('dlDxf'), video: $('dlVideo'),
  linkCheck: $('linkCheck'), copyRecipe: $('copyRecipe'), kind: $('kind'),
  kerf: $('kerf'), lpDpi: $('lpDpi'), lpSize: $('lpSize'), lpHint: $('lpHint'), labelPng: $('dlLabelPng'), zpl: $('dlZpl'),
  labRun: $('labRun'), labReport: $('labReport'), labMeta: $('labMeta'), labProgress: $('labProgress'), labTable: $('labTable'), labRows: $('labRows'), recentBox: $('recentBox'), recent: $('recent'), recentClear: $('recentClear'),
  watch: $('watch'), mockups: $('mockups'), live: $('live'),
  useNote: $('useNote'), useGo: $('useGo'), peek: $('peek'), peekArt: $('peekArt'), betterReady: $('betterReady'),
};
const BORDER = SETTINGS.border;
const FIRST_POOL = Array.from({ length: SETTINGS.variants }, (_, k) => k);
// Keep looking: each search draws this many more variants, in order, so a link always finds the same ones.
const DEEP = 300;
const BACKGROUND_TO = 1000;           // the background search goes on to this many variants
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.motion === 'off';
const WORKER_URL = URL.createObjectURL(new Blob([WORKER_SOURCE], { type: 'text/javascript' }));
const worker = new Worker(WORKER_URL);
// the scan test runs in a worker of its own, so a code of any size is read without holding up the page
startScanWorker(URL.createObjectURL(new Blob([SCAN_SOURCE], { type: 'text/javascript' })));
const gen = document.querySelector('meta[name="generator"]');
if (gen) $('build').textContent = `Build ${gen.content.replace(/^tessera /, '')}.`;

// What the page asks for. solid is kept per kind of picture: off for the mark (its accepted look keeps
// white holes), on for the others.
const state = {
  density: 'auto', variant: 'best', pool: FIRST_POOL, style: 'liquid', bg: 'white', one: false,
  solid: { mark: false, words: true, markwords: true, own: true, cobrand: true, photo: false, blank: false },
  frame: 'none', printMm: 'min',
  engine: ENGINE,                // the engine a recipe asked for; this page's own otherwise
  deep: null,                    // after Keep looking: { searched, key }; the pool is then the twelve best
  dots: true,                    // a photo's flat areas may have a screen of small dots, where they need it to read
  // How a photo's tints were settled, once one way did not read: null, not yet; as 'dots', kept by the dots;
  // 'off', dropped (nothing read with them); 'on', kept although a test failed, as asked. Settled for one link,
  // picture and style (key), so every variant of them is drawn alike, and the recipe says which.
  tints: null,
  // what a recipe says beyond the code, for the one request it makes (cur has it from then on):
  live: null,                    // it is a living code: { motion, flowsOn }
  asMade: false,                 // it says nothing of its tints: drawn as it was, without dots
};
let seq = 0;
let cur = null;               // the request on screen
// The background search waits while the page is hidden (a tab in the background costs nothing) and while
// ScanLab runs (it has the processor to itself); the worker holds between two codes.
let labBusy = false, searchPaused = false;
function syncSearchPause() {
  const want = document.hidden || labBusy || live.on;
  if (want === searchPaused) return;
  searchPaused = want;
  worker.postMessage({ type: want ? 'pause' : 'resume' });
}
document.addEventListener('visibilitychange', syncSearchPause);

const radio = (name) => document.querySelector(`input[name="${name}"]:checked`).value;
const mode = () => radio('mode');
const ecl = () => radio('ecl');
const picKind = () => radio('pic');
const needsImage = () => picKind() === 'own' || picKind() === 'cobrand';
// The inks: every one dark enough (luma under 100) for a phone to read as a dark module.
const INKS = { key: '#000000', prussian: '#133B5C', forest: '#1F4D2B', oxblood: '#6A1B1B' };
const WORD_COLOURS = { key: '#000000', magenta: '#A3005A', prussian: '#133B5C', forest: '#1F4D2B', oxblood: '#6A1B1B' };
const photoLook = () => radio('photoLook');
const pictureSpec = () => ({ kind: picKind(), text: ui.words.value, textColor: WORD_COLOURS[radio('wordColour')], ink: inkColour(), look: photoLook() });
const solidOn = () => state.solid[cur ? cur.kind : picKind()];
// The ink for the rest of the code (and a Graphic photo): one of the press's inks.
const inkColour = () => INKS[radio('ink')] || INKS.key;
// Background: White; On black (value midnight: the label on black, the code on its own white tile); Reversed
// (value inverted: the code itself turned over, light on black: a reader has to try it inverted).
const inverted = () => state.bg === 'inverted';
// A photo none of whose variants reads every way with its pale tints is drawn safe: no tints, darker darks.
const lookNow = () => {
  const base = cur.safe && cur.look.safe ? cur.look.safe : cur.look;
  const l = inverted() ? midnight(base) : base;
  return state.one ? oneColour(l) : l;
};
// The screen of dots (core/render.js): for a photo drawn with its tints. Plain ink on paper reads without it.
const canScreen = () => cur.kind === 'photo' && !!cur.look.light && !cur.safe && !state.one && !inverted() && SCREENED.includes(state.style);
const screened = () => !!cur.dots && canScreen();
const mayScreen = () => state.dots && !cur.asMade && !cur.tintsAnyway && !cur.dots && canScreen();
const settleTints = (as) => { state.tints = { key: cur.tintsKey, as }; cur.dots = as === 'dots'; cur.safe = as === 'off'; cur.tintsAnyway = as === 'on'; };
const GROUND = NIGHT;                                   // On black's ground
const modulesOf = (v) => 4 * v + 17;
// A code as the page draws it: the style, the colours, and (frame: true, for the code itself, not the
// thumbnails) the label's band.
// The same code drawn the same way is the same scene, so each is kept with its code (for as long as the code
// is), by everything the drawing depends on: a code read and then shown, or shown and then read, is drawn once.
const sceneMemo = new WeakMap();
const memoOf = (code) => { let m = sceneMemo.get(code); if (!m) { m = new Map(); sceneMemo.set(code, m); } return m; };
const keep = (memo, key, sc) => { memo.delete(key); if (memo.size >= 6) memo.delete(memo.keys().next().value); memo.set(key, sc); };
// everything a scene depends on, as the page is now
function sceneSpec(code, { border = BORDER, draft = false, frame = false } = {}) {
  const look = lookNow(), solid = solidOn() && !state.one, screen = screened();
  const band = frame && state.frame === 'band', ground = frame && state.bg === 'midnight';
  const key = JSON.stringify([state.style, solid, draft, border, screen, frame ? [state.frame, band ? ui.caption.value : '', ground] : 0, look]);
  return { key, look, opts: { border, style: state.style, solid, draft, screen }, frame: frame ? { band, caption: ui.caption.value, ground: ground ? GROUND : null } : null };
}
const sceneFromSpec = (code, spec) => drawLabel({ code, look: spec.look, opts: spec.opts, frame: spec.frame });
function sceneOf(code, opts = {}) {
  const spec = sceneSpec(code, opts), memo = memoOf(code), had = memo.get(spec.key);
  if (had && !(had instanceof Promise)) return had;
  const out = sceneFromSpec(code, spec);
  if (!(had instanceof Promise)) keep(memo, spec.key, out);
  return out;
}
// The same, waited for: a molten scene is drawn in the scene worker (the page stays free while it traces);
// any other style is quick enough to draw here. Asked twice, the second asking waits for the first.
const OFF_PAGE = new Set(['molten']);
const sceneWorker = new Worker(URL.createObjectURL(new Blob([SCENE_SOURCE], { type: 'text/javascript' })));
const sceneWaits = new Map();
let sceneSeq = 0, drawerDown = false;
sceneWorker.onmessage = (e) => { const w = sceneWaits.get(e.data.id); if (w) { sceneWaits.delete(e.data.id); w(e.data); } };
// a worker that cannot run at all answers nobody: whoever waits is told, and the page draws for itself
sceneWorker.onerror = () => { drawerDown = true; for (const w of sceneWaits.values()) w({ error: 'the drawing worker stopped' }); sceneWaits.clear(); };
const askDrawer = (type, m) => (drawerDown ? Promise.resolve({ error: 'no drawing worker' }) : new Promise((res) => {
  const id = ++sceneSeq;
  sceneWaits.set(id, res);
  sceneWorker.postMessage({ ...m, type, id });
}));
// a label as the worker takes it (files.js): only what is drawn of the code
const labelOfCode = (code, { look, opts, frame }) => ({ code: { size: code.size, modules: code.modules, dark: code.dark, cls: code.cls }, look, opts, frame });
// a scene from the worker (null if it failed there)
const offPage = async (code, look, opts, frame) => (await askDrawer('scene', labelOfCode(code, { look, opts, frame }))).scene || null;
// a file made in the worker, or here if it cannot: the same bytes either way (files.js)
async function makeFile(type, m) { const r = await askDrawer(type, m); return r.error ? MAKE[type](m) : r; }
function sceneFor(code, opts = {}) {
  if (!OFF_PAGE.has(state.style)) return Promise.resolve(sceneOf(code, opts));
  const spec = sceneSpec(code, opts), memo = memoOf(code), had = memo.get(spec.key);
  if (had) return had instanceof Promise ? had : Promise.resolve(had);
  const asked = offPage(code, spec.look, spec.opts, spec.frame).then((sc) => {
    if (memo.get(spec.key) === asked) { if (sc) keep(memo, spec.key, sc); else memo.delete(spec.key); }
    return sc || sceneFromSpec(code, spec);                         // a failure in the worker: drawn here, as asked
  });
  memo.set(spec.key, asked);
  return asked;
}

const draw = (code, { px = 10, title = '', ...opts } = {}) => toSVG(sceneOf(code, opts), { px, title });

// ---------------------------------------------------------------------------------------------
// Small views

function setChip(kind, words, busy = false) {
  ui.chip.className = 'st-chip' + (kind ? ` st-chip--${kind}` : '');
  ui.chip.textContent = words;
  ui.peek.setAttribute('aria-label', `Back to the code: ${words}`);
  ui.variantLine.classList.toggle('st-busy', busy);
}
// A note that stands while its cause does (an image and what was done to it); a new request shows it again.
let standing = null;
// action: { label, run } for a button in the banner.
function setBanner(kind, title, body = '', action = null) {
  if (!kind) { ui.banner.hidden = true; ui.banner.innerHTML = ''; return; }
  // the proof is scrolled away (a phone, low on the page): the news comes to where you are too
  if ((kind === 'bad' || kind === 'warn') && !artSeen && ui.banner.dataset.said !== title) toast(`${title}.`);
  ui.banner.dataset.said = title;
  ui.banner.hidden = false;
  ui.banner.className = `st-banner st-banner--${kind}`;
  ui.banner.innerHTML = '';
  const t = document.createElement('p'); t.className = 'st-banner__title'; t.textContent = title;
  ui.banner.append(t);
  if (body) { const b = document.createElement('p'); b.className = 'st-banner__body'; b.textContent = body; ui.banner.append(b); }
  if (action) {
    const row = document.createElement('div'); row.className = 'st-banner__actions';
    const btn = document.createElement('button'); btn.className = 'st-btn st-btn--small'; btn.type = 'button'; btn.textContent = action.label;
    btn.addEventListener('click', action.run);
    row.append(btn); ui.banner.append(row);
  }
}
// A field's own error: a sentence under it, the field marked invalid for a screen reader and outlined.
function fieldError(input, msg) {
  if (!input.id) input.id = `f-${input.closest('[data-kind]') ? input.closest('[data-kind]').dataset.kind : 'x'}-${input.dataset.f || 'field'}`;
  const id = `${input.id}-error`;
  let el = document.getElementById(id);
  const ids = new Set((input.getAttribute('aria-describedby') || '').split(' ').filter(Boolean));
  if (!msg) {
    if (el) el.remove();
    input.removeAttribute('aria-invalid');
    ids.delete(id);
    if (ids.size) input.setAttribute('aria-describedby', [...ids].join(' ')); else input.removeAttribute('aria-describedby');
    return;
  }
  if (!el) { el = document.createElement('span'); el.id = id; el.className = 'st-field__error'; input.insertAdjacentElement('afterend', el); }
  el.textContent = msg;
  input.setAttribute('aria-invalid', 'true');
  ids.add(id);
  input.setAttribute('aria-describedby', [...ids].join(' '));
}
const canCopy = () => !!(navigator.clipboard && window.ClipboardItem && window.isSecureContext);
let downloadsOn = false;
function setDownloads(on) {
  downloadsOn = on;
  ui.png.disabled = ui.svg.disabled = ui.pdf.disabled = ui.dxf.disabled = ui.copyRecipe.disabled = ui.labelPng.disabled = ui.zpl.disabled = !on;
  ui.copy.disabled = !on || !canCopy();
  ui.video.disabled = !on || !videoType();
}
function setControls(on) { ui.live.disabled = !on || !canLive(); ui.shuffle.disabled = ui.best.disabled = ui.more.disabled = ui.scanThis.disabled = ui.watch.disabled = ui.labRun.disabled = !on; }

// A link, cut into pieces that never break inside: after :// and - or _, before / . ? # & =, and every
// 16 characters of a long run (an ID). It wraps at its punctuation, never mid-word.
function showBreakable(el, text) {
  el.textContent = '';
  const parts = text.split(/(?<=:\/\/)|(?<![:/])(?=\/)|(?=[.?#&=])|(?<=[-_])/).flatMap((p) => p.match(/.{1,16}/gsu) || ['']);
  parts.forEach((part, i) => {
    if (i) el.append(document.createElement('wbr'));
    const piece = document.createElement('span');
    piece.className = 'qr-piece';
    piece.textContent = part;
    el.append(piece);
  });
}

// The scan-test table: what each simulated camera saw, the condition, the result.
const rows = {};
for (const c of CONDITIONS) {
  const tr = document.createElement('tr');
  const seen = document.createElement('td');
  const img = document.createElement('img'); img.className = 'qr-seen'; img.alt = ''; img.hidden = true;
  seen.append(img);
  const name = document.createElement('td');
  name.innerHTML = '<span></span><br><span class="st-sub"></span>';
  name.firstChild.textContent = c.name; name.lastChild.textContent = c.how;
  const res = document.createElement('td');
  const chip = document.createElement('span'); chip.className = 'st-chip'; chip.textContent = 'Not run';
  res.append(chip);
  tr.append(seen, name, res);
  ui.scanRows.append(tr);
  // its patch on the proof's control strip: yellow while it is read, cyan when it reads, magenta when not
  const patch = document.createElement('span');
  patch.className = 'ts-patch'; patch.title = c.name;
  patch.innerHTML = icon('check', { size: 16 }).replace('class="st-i"', 'class="st-i is-ok"') + icon('cross', { size: 16 }).replace('class="st-i"', 'class="st-i is-bad"');
  ui.strip.append(patch);
  rows[c.key] = { chip, img, patch };
}
const stripLabel = document.createElement('span'); stripLabel.className = 'ts-strip__label'; ui.strip.append(stripLabel);
function setStrip() {
  const ok = CONDITIONS.filter((c) => rows[c.key].patch.classList.contains('is-ok')).length;
  const done = CONDITIONS.filter((c) => /is-(ok|bad)/.test(rows[c.key].patch.className)).length;
  stripLabel.textContent = done ? `${ok} of ${CONDITIONS.length} read` : '';
}
function setRow(key, kind, words, thumb) {
  const r = rows[key];
  r.chip.className = 'st-chip' + (kind ? ` st-chip--${kind}` : '');
  r.patch.className = 'ts-patch' + (kind === 'ok' ? ' is-ok' : kind === 'bad' || kind === 'warn' ? ' is-bad' : kind === 'info' ? ' is-run' : '');
  setStrip();
  r.chip.textContent = words;
  if (thumb) { r.img.src = thumb; r.img.hidden = false; r.img.alt = `What the camera saw: ${CONDITIONS.find((c) => c.key === key).name}`; }
}
function resetRows(words = 'Not run') { for (const c of CONDITIONS) setRow(c.key, '', words); }

// ---------------------------------------------------------------------------------------------
// The picture: the mark, words, or an image of your own (drawn onto a 256 x 256 square, centred, its
// transparency kept), whose pixels go to the worker with the ink.

let own = { file: null, ready: false, failed: false, pending: 0, url: '', pixels: null, info: null };
// The file chosen for a photo and the one for a logo, apart: switching between them never hands one the other's.
const chosen = { photo: null, own: null };
const slot = () => (picKind() === 'photo' ? 'photo' : 'own');
const dropNote = () => ui.upload.querySelector('.st-drop__files');
function showChosen() { const f = chosen[slot()]; dropNote().textContent = f ? f.name : ''; dropNote().classList.remove('is-error'); }
const HEIC = (f) => !!f && (/hei[cf]/i.test(f.type) || /\.hei[cf]$/i.test(f.name));
// a file that cannot be read: the note under the drop zone, a toast, and the banner on the proof
function unreadable(file, kind) {
  chosen[kind === 'photo' ? 'photo' : 'own'] = null;
  const why = HEIC(file) ? 'An iPhone photo in HEIC: this browser cannot open it. Share it as a JPEG (or set the camera to Most Compatible) and choose it again.'
    : `${file ? file.name : 'That file'} is not an image this browser can open. Choose a PNG, JPEG, WebP or SVG file.`;
  dropNote().textContent = why;
  dropNote().classList.add('is-error');
  toast(HEIC(file) ? 'HEIC photos cannot be read here: choose a JPEG.' : 'That file is not an image this browser can open.');
  return why;
}
let photoStanding = null;                          // the photo's own note (a file that could not be read)
async function loadOwn(file) {
  state.engine = ENGINE;                                           // a new image: this page's engine
  const id = own.pending + 1;
  own = { file, ready: false, failed: false, pending: id, url: '', pixels: null, info: null };
  if (!file) { worker.postMessage({ type: 'picture', id, pixels: null }); return; }
  const img = new Image();
  img.src = URL.createObjectURL(file);
  try { await img.decode(); } catch {
    if (id !== own.pending) return;
    own.failed = true;
    standing = ['bad', 'This image could not be read', `${unreadable(file, 'own')} The code shows the mark until then.`];
    request();
    return;
  } finally { URL.revokeObjectURL(img.src); }
  const S = 256, canvas = document.createElement('canvas');
  canvas.width = canvas.height = S;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const w = img.naturalWidth || S, h = img.naturalHeight || S, k = Math.min(S / w, S / h);
  const dw = Math.round(w * k), dh = Math.round(h * k);
  ctx.drawImage(img, Math.floor((S - dw) / 2), Math.floor((S - dh) / 2), dw, dh);
  const px = ctx.getImageData(0, 0, S, S);
  if (id !== own.pending) return;
  own.url = canvas.toDataURL('image/png');
  own.pixels = { data: px.data, width: S, height: S };
  sendOwn();
}
function sendOwn() {
  if (!own.pixels) return;
  own.ready = false;
  const id = ++own.pending;
  worker.postMessage({ type: 'picture', id, pixels: { ...own.pixels, data: own.pixels.data.slice() }, ink: inkColour(), paper: MARK_LOOK.paper });
}
// A photo: cut to its middle square and drawn at 384 x 384; until one is chosen, the sample. Its pixels go
// to the worker, which makes each look from them.
let photo = { file: undefined, pending: 0, ready: false, url: '', sample: true };
async function loadPhoto(file) {
  state.engine = ENGINE;
  const id = photo.pending + 1;
  photo = { file, pending: id, ready: false, url: '', sample: !file };
  const img = new Image();
  const src = file ? URL.createObjectURL(file) : SAMPLE_PHOTO;
  img.src = src;
  try { await img.decode(); } catch {
    if (id !== photo.pending) return;
    if (file) photoStanding = ['bad', 'This photo could not be read', `${unreadable(file, 'photo')} The sample stays until then.`];
    loadPhoto(null);
    return;
  } finally { if (file) URL.revokeObjectURL(src); }
  if (file) photoStanding = null;
  const w = img.naturalWidth || 384, h = img.naturalHeight || 384;
  let from = { image: img, w, h };
  // A big photo (a phone's 12 or 48 megapixels) is shrunk off the page first: drawn straight from the decoded
  // image, the page would stop for as long as the shrinking takes. What is kept is fine enough to zoom into.
  if (file && w * h > 4e6 && await turnsPhotos()) {
    try {
      const k = 1600 / Math.max(w, h);
      const bmp = await createImageBitmap(file, { resizeWidth: Math.round(w * k), resizeHeight: Math.round(h * k), resizeQuality: 'high' });
      if (id !== photo.pending) { bmp.close(); return; }
      if ((bmp.width >= bmp.height) === (w >= h)) from = { image: bmp, w: bmp.width, h: bmp.height }; else bmp.close();   // turned: the plain way
    } catch { /* this browser cannot: drawn from the image as before */ }
  }
  if (id !== photo.pending) return;
  photo.from = from;
  framePhoto();
}
// Whether this browser turns a photo as its camera asks (EXIF) when it shrinks it off the page. Some Safaris do not:
// there a photo taken upright would come out on its side. Asked once, of a photo 2 x 1 that says it is 1 x 2.
const TURNED = '/9j/4AAQSkZJRgABAQAAAQABAAD/4QAiRXhpZgAATU0AKgAAAAgAAQESAAMAAAABAAYAAAAAAAD/2wBDACgcHiMeGSgjISMtKygwPGRBPDc3PHtYXUlkkYCZlo+AjIqgtObDoKrarYqMyP/L2u71////m8H////6/+b9//j/2wBDASstLTw1PHZBQXb4pYyl+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj/wAARCAABAAIDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAX/xAAaEAEAAQUAAAAAAAAAAAAAAAAAAgMENHOx/8QAFAEBAAAAAAAAAAAAAAAAAAAAAP/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AJl7m19kugA//9k=';
let turns = null;
function turnsPhotos() {
  if (!turns) turns = (async () => {
    try {
      const bmp = await createImageBitmap(new Blob([Uint8Array.from(atob(TURNED), (c) => c.charCodeAt(0))], { type: 'image/jpeg' })), yes = bmp.width === 1 && bmp.height === 2;
      bmp.close();
      return yes;
    } catch { return false; }
  })();
  return turns;
}
// The photo as it is framed (core/framing.js), at 384 x 384: the pixels the worker draws from.
let framing = { ...PLAIN };
function framePhoto() {
  clearTimeout(frameTimer);
  if (!photo.from) return;
  const { image, w, h } = photo.from, S = 384;
  framing = fitFraming(framing, w, h);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = S;
  const ctx = canvas.getContext('2d', { willReadFrequently: true }), q = squareOf(framing, w, h);
  ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, S, S);
  ctx.drawImage(image, q.sx, q.sy, q.side, q.side, 0, 0, S, S);
  const px = ctx.getImageData(0, 0, S, S);
  if (!isPlain(framing)) { adjust(px.data, framing); ctx.putImageData(px, 0, 0); }
  photo.framed = framingText(framing);
  photo.ready = false;
  photo.url = canvas.toDataURL('image/jpeg', 0.85);
  photo.pixels = { data: px.data, width: S, height: S };
  worker.postMessage({ type: 'photo', id: ++photo.pending, pixels: photo.pixels });
  showFraming();
}

// The framing control: the photo's square as the code will take it, the code's three corners drawn on it at
// their size, so what they will cover is seen. It follows the hand at once; the code is drawn again when the
// hand rests.
const crop = $('crop'), FRAME = { z: $('frZoom'), light: $('frLight'), contrast: $('frContrast'), colour: $('frColour') };
let frameTimer = 0, cropFrame = 0;
const signed = (v) => (v > 0 ? `+${v}` : v < 0 ? `\u2212${-v}` : '0');
function showFraming() {
  for (const [k, el] of Object.entries(FRAME)) {
    if (Number(el.value) !== framing[k]) el.value = String(framing[k]);
    const words = k === 'z' ? `${Math.round(framing.z * 100) / 100}×` : signed(framing[k]);
    $(`${el.id}Out`).textContent = words;
    el.setAttribute('aria-valuetext', words);
  }
  $('frameReset').disabled = isPlain(framing);
  if (!cropFrame) cropFrame = requestAnimationFrame(() => { cropFrame = 0; drawCrop(); });
}
function drawCrop() {
  if (!photo.from || !crop.clientWidth) return;
  const { image, w, h } = photo.from, S = Math.round(crop.clientWidth * Math.min(2, window.devicePixelRatio || 1));
  if (crop.width !== S) crop.width = crop.height = S;
  const ctx = crop.getContext('2d', { willReadFrequently: true }), q = squareOf(framing, w, h);
  ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, S, S);
  ctx.drawImage(image, q.sx, q.sy, q.side, q.side, 0, 0, S, S);
  if (framing.light || framing.contrast || framing.colour) { const px = ctx.getImageData(0, 0, S, S); adjust(px.data, framing); ctx.putImageData(px, 0, 0); }
  const n = cur && cur.code ? cur.code.size : 81, m = S / n;       // one module of the code, here
  for (const [r, c] of [[0, 0], [0, n - 7], [n - 7, 0]]) {
    ctx.fillStyle = '#FFFFFF'; ctx.fillRect((c ? c - 1 : 0) * m, (r ? r - 1 : 0) * m, 8 * m, 8 * m);
    ctx.fillStyle = '#000000'; ctx.fillRect(c * m, r * m, 7 * m, 7 * m);
    ctx.fillStyle = '#FFFFFF'; ctx.fillRect((c + 1) * m, (r + 1) * m, 5 * m, 5 * m);
    ctx.fillStyle = '#000000'; ctx.fillRect((c + 2) * m, (r + 2) * m, 3 * m, 3 * m);
  }
}
function setFraming(change) {
  if (!photo.from) return;
  framing = fitFraming({ ...framing, ...change }, photo.from.w, photo.from.h);
  showFraming();
  clearTimeout(frameTimer);
  frameTimer = setTimeout(() => {
    if (photo.framed === framingText(framing)) return;           // back where it was: nothing to draw
    state.engine = ENGINE; state.variant = 'best'; state.pool = FIRST_POOL; ui.variantNo.value = '';
    framePhoto();
  }, 260);
}
// moved by (dx, dy) of the crop's own width: the picture goes with the hand
const moveFraming = (dx, dy) => { const { w, h } = photo.from, side = Math.min(w, h) / framing.z; setFraming({ x: framing.x - (dx * side) / w, y: framing.y - (dy * side) / h }); };
// zoomed by k about a point of the crop (0..1 each way), which stays under the finger
function zoomFraming(k, px = 0.5, py = 0.5) {
  const { w, h } = photo.from, z = Math.min(ZOOM_MAX, Math.max(1, framing.z * k)), a = Math.min(w, h) / framing.z, b = Math.min(w, h) / z;
  setFraming({ z, x: framing.x + ((px - 0.5) * (a - b)) / w, y: framing.y + ((py - 0.5) * (a - b)) / h });
}
const held = new Map();                                            // the pointers down on it: one drags, two pinch
const cropAt = (e) => { const r = crop.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }; };
crop.addEventListener('pointerdown', (e) => {
  if (!photo.from || (e.pointerType === 'mouse' && e.button !== 0)) return;
  crop.setPointerCapture(e.pointerId);
  held.set(e.pointerId, cropAt(e));
  crop.classList.add('is-held');
});
crop.addEventListener('pointermove', (e) => {
  const was = held.get(e.pointerId);
  if (!was) return;
  const now = cropAt(e), other = [...held].find(([id]) => id !== e.pointerId);
  if (other) {
    const o = other[1], d0 = Math.hypot(was.x - o.x, was.y - o.y), d1 = Math.hypot(now.x - o.x, now.y - o.y);
    if (d0 > 0.02) zoomFraming(d1 / d0, (now.x + o.x) / 2, (now.y + o.y) / 2);
    moveFraming((now.x - was.x) / 2, (now.y - was.y) / 2);
  } else moveFraming(now.x - was.x, now.y - was.y);
  held.set(e.pointerId, now);
});
for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) crop.addEventListener(t, (e) => { held.delete(e.pointerId); if (!held.size) crop.classList.remove('is-held'); });
// a trackpad's pinch, or the wheel with Ctrl; a plain wheel goes on scrolling the page
crop.addEventListener('wheel', (e) => { if (!e.ctrlKey || !photo.from) return; e.preventDefault(); const at = cropAt(e); zoomFraming(Math.min(1.25, Math.max(0.8, 1 - e.deltaY / 120)), at.x, at.y); }, { passive: false });
crop.addEventListener('keydown', (e) => {
  if (!photo.from || e.altKey || e.ctrlKey || e.metaKey) return;
  const step = e.shiftKey ? 0.1 : 0.02, go = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[e.key];
  if (go) moveFraming(...go); else if (e.key === '+' || e.key === '=') zoomFraming(1.1); else if (e.key === '-' || e.key === '_') zoomFraming(1 / 1.1); else return;
  // said, for whoever cannot see the picture move
  $('frameSaid').textContent = `Centre ${Math.round(100 * framing.x)} % across and ${Math.round(100 * framing.y)} % down, zoom ${Math.round(100 * framing.z) / 100}.`;
  e.preventDefault();
});
for (const [k, el] of Object.entries(FRAME)) el.addEventListener('input', () => setFraming({ [k]: Number(el.value) }));
$('frameReset').addEventListener('click', () => { setFraming(PLAIN); crop.focus({ preventScroll: true }); });
function onPhoto(m) {
  if (m.id !== photo.pending) return;
  photo.ready = true;
  syncPhotoNote();
  if (picKind() === 'photo') request();
}
function onPicture(m) {
  if (m.id !== own.pending) return;
  own.ready = !m.error && !!m.look;
  own.info = m.info || null;
  standing = null;
  if (m.error) standing = ['bad', 'This image could not be used', m.error];
  else if (own.ready) {
    const i = m.info;
    if (i.share < 0.02 || i.share > 0.97) standing = ['warn', 'This image is nearly all one tone', 'The code will show little of it. A logo with clear dark and light parts works best.'];
    else if (i.inverted) standing = ['info', 'Your image has a dark background', 'Its light parts are drawn dark, so the code reads; the background stays white.'];
    else if (i.darkenedBy > 70) standing = ['info', 'Light colours were deepened', 'A phone needs dark modules, so the logo\'s lighter colours are drawn deeper; Solid shapes keeps their own tint around them.'];
  }
  request();
}
const syncPhotoNote = () => { ui.photoNote.textContent = PHOTO_NOTES[photoLook()] + (photo.sample ? ' Until you choose a photo, the sample is a bunch of grapes (Show the picture lays it over the code).' : ''); };
const PHOTO_NOTES = {
  graphic: 'Graphic: a bold stencil in one ink.',
  portrait: 'Portrait: light and shade as the photo has them, dithered around the modules the code must keep, outlines first, in the photo\'s own colours.',
  poster: 'Poster: flat shapes in the photo\'s own colours.',
};
function syncPicture() {
  const k = picKind();
  ui.wordsBox.hidden = !(k === 'words' || k === 'markwords');
  ui.uploadBox.hidden = !(needsImage() || k === 'photo');
  ui.photoBox.hidden = k !== 'photo';
  const touch = matchMedia('(hover: none)').matches;            // nothing is dropped on a phone
  ui.upLeadText.textContent = k === 'photo' ? (touch ? 'Choose a photo' : 'Drop a photo here, or choose one') : (touch ? 'Choose a logo' : 'Drop a logo here, or choose one');
  showChosen();
  syncPhotoNote();
  if (k === 'photo') {
    const file = chosen.photo;
    if (file !== photo.file) { loadPhoto(file); return; }
    // a recipe (or Back) that frames it another way: its pixels are made again first
    if (photo.from && framingText(fitFraming(framing, photo.from.w, photo.from.h)) !== photo.framed) { framePhoto(); return; }
    showFraming();
    if (!photo.ready) return;                                  // the photo is on its way; it asks again
  }
  if (needsImage()) {
    const file = chosen.own;
    if (file !== own.file) { loadOwn(file); return; }
  }
  request();
}

// ---------------------------------------------------------------------------------------------
// Asking for a code

// The link doctor's findings under the link: each a banner, with the mended link and a button to use it.
function showLinkCheck() {
  const { issues } = kindNow() === 'link' ? checkLink(ui.link.value) : { issues: [] };
  ui.linkCheck.textContent = '';
  ui.linkCheck.hidden = !issues.length;
  for (const i of issues) {
    const b = document.createElement('div');
    b.className = `st-banner st-banner--${i.level}`;
    b.dataset.check = i.id;
    const t = document.createElement('p'); t.className = 'st-banner__title'; t.textContent = i.title;
    const body = document.createElement('p'); body.className = 'st-banner__body'; body.textContent = i.body;
    b.append(t, body);
    if (i.fix) {
      const fix = document.createElement('p'); fix.className = 'st-banner__body qr-fix';
      showBreakable(fix, i.fix);
      const row = document.createElement('div'); row.className = 'st-banner__actions';
      const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'st-btn st-btn--small'; btn.textContent = 'Use this';
      btn.addEventListener('click', () => { ui.link.value = i.fix; state.engine = ENGINE; request(); ui.link.focus(); });
      row.append(btn);
      b.append(fix, row);
    }
    ui.linkCheck.append(b);
  }
}

// What it opens: a web address, or a kind from payload.js built from its form.
const kindNow = () => ui.kind.value;
const boxOf = (kind) => document.querySelector(`[data-kind="${kind}"]`);
function fieldsOf(kind) {
  const f = {};
  for (const el of boxOf(kind).querySelectorAll('[data-f]')) f[el.dataset.f] = el.type === 'checkbox' ? el.checked : el.value;
  return f;
}
function fillFields(kind, fields) {
  for (const el of boxOf(kind).querySelectorAll('[data-f]')) {
    const v = fields[el.dataset.f];
    if (v === undefined) continue;
    if (el.type === 'checkbox') el.checked = !!v; else el.value = v;
  }
}
const payloadNow = () => (kindNow() === 'link' ? normaliseLink(ui.link.value) : buildPayload(kindNow(), fieldsOf(kindNow())));
function syncKind() { for (const k of KINDS) boxOf(k).hidden = k !== kindNow(); }
// What was typed wrong in the form, under each field (a needed field left empty is only waited for).
function showFieldProblems() {
  const kind = kindNow();
  if (kind === 'link') return;
  const probs = fieldProblems(kind, fieldsOf(kind));
  for (const el of boxOf(kind).querySelectorAll('[data-f]')) if (el.type !== 'checkbox' && el.tagName !== 'SELECT') fieldError(el, probs[el.dataset.f] || null);
}

function request({ deep = null, keep = null } = {}) {
  showLinkCheck();
  showFieldProblems();
  if (kindNow() === 'link') fieldError(ui.link, null);
  if (!ui.variantNo.value.trim() || /^\d{1,9}$/.test(ui.variantNo.value.trim())) fieldError(ui.variantNo, null);   // (9) emptied or mended
  syncUse();
  const text = payloadNow();
  const id = ++seq;
  setDownloads(false);
  setControls(false);
  live.stop({ quiet: true });
  hideBetter();
  if (labBusy) { resetLab(); labBusy = false; syncSearchPause(); }     // a new request: ScanLab's run was another code's
  if (!text) {
    cur = null;
    worker.postMessage({ type: 'cancel' });
    state.asMade = false; state.live = null;
    clearCode(kindNow() === 'link' ? 'Paste a link to draw its code.' : 'Fill in the form to draw its code.');
    setChip('', kindNow() === 'link' ? 'Waiting for a link' : 'Waiting for the form');
    setBanner(null);
    clearGallery();
    return;
  }
  if (mode() === 'strict' && text.includes('#')) {
    cur = null;
    worker.postMessage({ type: 'cancel' });
    clearCode('');
    setChip('warn', 'Not drawn');
    state.asMade = false; state.live = null;
    setBanner('warn', 'This link already has a # part', 'A number tail would change where the link goes. Choose "Exact link" under More options.');
    clearGallery();
    return;
  }
  if (needsImage() && own.file && !own.ready && !own.failed) return;  // the picture is on its way; it asks again
  const spec = pictureSpec();
  // the twelve best of a search belong to the link and picture searched: anything else starts again
  const key = JSON.stringify([text, mode(), ecl(), state.density, spec, state.engine, needsImage() ? own.pending : picKind() === 'photo' ? photo.pending : 0]);
  if (state.deep && state.deep.key !== key) { state.deep = null; state.pool = FIRST_POOL; }
  const tintsKey = JSON.stringify([key, state.style, state.solid[spec.kind], state.bg, state.one]);
  if (state.tints && state.tints.key && state.tints.key !== tintsKey) state.tints = null;
  if (state.tints) state.tints.key = tintsKey;                     // (a recipe's has none yet: it is this one's)
  const as = state.tints && state.tints.as;
  const before = cur && cur.code ? cur.code.variant : null;
  cur = { id, deepKey: key, text, kind: spec.kind, mode: mode(), ecl: ecl(), plan: null, code: null, look: MARK_LOOK, svg: '', scene: null, W: 0, H: 0, ranked: null, fallback: false, gallery: new Map(), busy: true,
    shuffled: !!(deep && deep.more), before,
    tintsKey, dots: as === 'dots', safe: as === 'off', tintsAnyway: as === 'on', asMade: state.asMade, live: state.live };
  state.asMade = false; state.live = null;
  if (keep) { cur.engaged = true; cur.kept = true; cur.keepBetter = keep.better; }
  const note = picKind() === 'photo' ? photoStanding : needsImage() ? standing : null;
  if (note) setBanner(...note); else setBanner(null);
  if (needsImage() && !own.file) setBanner('info', 'Choose an image', 'Until then the code draws the mark.');
  syncToggles();
  setChip('info', 'Drawing', true);
  ui.meta.textContent = 'Drawing the picture into the code.';
  worker.postMessage({ type: 'make', id, text, mode: cur.mode, ecl: cur.ecl, density: state.density, variant: keep ? keep.variant : state.variant, pool: state.pool, picture: spec, engine: state.engine, deep });
}

function clearCode(meta) {
  stopRipple();
  stopSolve();
  onScreen = null;
  ui.art.querySelectorAll(':scope > .qr-faces, :scope > .qr-layer').forEach((n) => n.remove());
  shownKey = 0;
  ui.art.setAttribute('aria-label', 'No code yet');
  ui.meta.textContent = meta;
  ui.variantLine.textContent = '—';
  for (const el of [ui.reads, ui.size, ui.like, ui.print, ui.id]) el.textContent = '—';
  resetRows();
}

worker.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'lived') { live.onLived(m); return; }
  if (m.type === 'picture') { onPicture(m); return; }
  if (m.type === 'photo') { onPhoto(m); return; }
  if (m.type === 'traced') { onTraced(m); return; }
  if (!cur || m.id !== cur.id) return;                             // a newer request is on its way
  if (m.type === 'none') {
    clearGallery();
    clearCode('');
    setChip('bad', 'Not drawn');
    setBanner('bad', m.version ? `Too long for ${modulesOf(m.version)} modules` : 'Too long for a QR code',
      m.version ? 'Choose a finer density, or a shorter link.' : 'A QR code holds up to about 2,900 characters. Use a shorter link.');
    if (!m.version && kindNow() === 'link') fieldError(ui.link, `Too long for a QR code: it holds up to about 2,900 characters, and this is ${ui.link.value.trim().length.toLocaleString('en-US')}.`);
  } else if (m.type === 'error') {
    clearGallery();
    setChip('bad', 'Not drawn');
    setBanner('bad', 'The code could not be drawn', m.error);
  } else if (m.type === 'plan') onPlan(m);
  else if (m.type === 'tile') onTile(m);
  else if (m.type === 'variant') onVariant(m);
  else if (m.type === 'progress') onProgress(m);
  else if (m.type === 'code') onCode(m);
  else if (m.type === 'done') onDone(m);
  else if (m.type === 'better') onBetter(m);
  else if (m.type === 'searched') onSearched(m);
};

// ---------------------------------------------------------------------------------------------
// Density tiles: coarse, auto (chosen for this link), fine, finer. Each draws its code and reads it back.

// A tile's name: coarser than Auto, Auto, then finer and finer.
const tileName = (v, rec, tiles) => (v < rec ? 'Coarse' : v === rec ? 'Auto'
  : ['Fine', 'Finer', 'Finest'][tiles.filter((t) => t > rec).indexOf(v)] || 'Finer');
let tileEls = new Map();
function onPlan(m) {
  cur.plan = m;
  cur.look = m.look;
  if (m.longLink) setBanner('warn', 'Long link: the picture is faint', 'Each character of the link uses bits the picture needs. A shorter link draws a cleaner picture.');
  if (m.standIn && !needsImage()) setBanner('info', 'Type the words', 'Until then the code draws the mark.');
  else if (m.small) setBanner('warn', 'The picture is small even at 81 modules', picKind() === 'own' || picKind() === 'cobrand'
    ? 'Its lines or its height are too fine to read in a code. A bolder or squarer version of the logo works better.'
    : 'Fewer or shorter words read better; type " / " where a new line should start.');
  const same = [...tileEls.keys()].join() === m.tiles.join() && ui.tiles.dataset.rec === String(m.recommended);
  if (!same) {
    ui.tiles.querySelectorAll('.st-tile').forEach((t) => t.remove());
    tileEls = new Map();
    for (const v of m.tiles) {
      const label = document.createElement('label');
      label.className = 'st-tile';
      label.innerHTML = '<input type="radio" name="density"><span class="st-tile__state" aria-hidden="true">Selected</span>'
        + '<span class="st-tile__title"></span><span class="qr-thumb" aria-hidden="true"></span>'
        + '<span class="st-tile__value st-num"></span><span class="st-tile__label"></span><span class="st-chip">Drawing</span>';
      const input = label.querySelector('input');
      input.value = String(v);
      input.addEventListener('change', () => {
        if (!input.checked) return;
        state.density = v === Number(ui.tiles.dataset.rec) ? 'auto' : v;
        state.variant = 'best'; state.pool = FIRST_POOL; ui.variantNo.value = '';
        request();
      });
      label.querySelector('.st-tile__title').textContent = tileName(v, m.recommended, m.tiles);
      label.querySelector('.st-tile__value').textContent = String(modulesOf(v));
      label.querySelector('.st-tile__label').textContent = 'modules a side';
      ui.tiles.append(label);
      tileEls.set(v, label);
    }
    ui.tiles.dataset.rec = String(m.recommended);
  }
  for (const [v, label] of tileEls) {
    label.classList.remove('is-stale');
    label.querySelector('input').checked = state.density === 'auto' ? v === m.recommended : v === state.density;
    const chip = label.querySelector('.st-chip');
    chip.className = 'st-chip st-chip--info';
    chip.textContent = 'Drawing';
  }
  ui.sizeSel.value = state.density === 'auto' ? 'auto' : String(state.density);
  staleGallery();
  if (picKind() === 'photo') showFraming();                      // the corners at this density's size
  ui.galleryMeta.textContent = galleryWords();
}
// The gallery's tiles stay where they are, dimmed, until a new tile takes each one's place: the panel
// never empties and refills (which made everything below it jump).
const staleGallery = () => ui.gallery.querySelectorAll('.st-tile').forEach((t) => t.classList.add('is-stale'));
const dropStale = () => ui.gallery.querySelectorAll('.st-tile.is-stale').forEach((t) => t.remove());
// No code (no link yet, too long, not drawn): the panel keeps its twelve places, empty, and says so; the
// density tiles dim. The first codes fill the places where they are, so nothing below moves.
function clearGallery({ quiet = false } = {}) {
  if (cur) cur.gallery = new Map();
  ui.gallery.querySelectorAll('.st-tile').forEach((t) => t.remove());
  for (let k = 0; k < SETTINGS.variants; k++) ui.gallery.append(variantTile());
  if (!quiet) ui.galleryMeta.textContent = 'No code yet: the variants come once there is something to draw.';
  for (const label of tileEls.values()) label.classList.add('is-stale');
}
function galleryWords() {
  if (state.deep) return `The twelve best-looking of ${state.deep.searched.toLocaleString('en-US')} variants for this link, each with its likeness to the picture (out of 100). Choose one, shuffle, or keep looking; Best goes back to the best-looking.`;
  return state.pool === FIRST_POOL
    ? 'Twelve codes for this link, each with its likeness to the picture (out of 100). Choose one, shuffle for twelve more, or keep looking for better ones.'
    : 'The twelve best-looking codes drawn so far, each with its likeness to the picture (out of 100). Choose one, shuffle again, or keep looking.';
}

async function onTile(m) {
  const label = tileEls.get(m.v);
  if (!label || !m.code) return;
  const id = cur.id;
  (cur.tileCodes = cur.tileCodes || new Map()).set(m.v, m.code);
  label.querySelector('.qr-thumb').replaceChildren(thumbOf(m.code));
  label.querySelector('.st-tile__label').textContent = `modules a side, ${Math.floor(m.code.match * 100)} % match`;
  const chip = label.querySelector('.st-chip');
  chip.textContent = 'Reading';
  const side = Math.round((m.code.size + 2 * BORDER) * LEVELS.closePx);
  const sc = await sceneFor(m.code, { draft: true });
  if (!cur || cur.id !== id) return;
  const text = await readScene(sc, side, side, { invert: inverted() });
  if (!cur || cur.id !== id) return;
  const ok = text === m.code.text;
  chip.className = 'st-chip ' + (ok ? 'st-chip--ok' : 'st-chip--bad');
  chip.textContent = ok ? 'Reads' : 'Does not read';
}

// ---------------------------------------------------------------------------------------------
// The variant gallery: every code of the pool as a tile, with its likeness.

function onVariant(m) {
  const c = m.code;
  cur.gallery.set(c.variant, c);
  // a tile waiting for its new code takes it in place (the same element: nothing moves); else a new tile
  let label = ui.gallery.querySelector('.st-tile.is-stale');
  if (!label) { label = variantTile(); ui.gallery.append(label); }
  label.querySelector('input').disabled = false;
  const input = label.querySelector('input');
  input.value = String(c.variant);
  input.setAttribute('aria-label', `Variant ${c.variant}, likeness ${Math.round(c.likeness * 100)}`);
  label.querySelector('.qr-thumb').replaceChildren(thumbOf(c));
  label.querySelector('.st-tile__title').textContent = `Variant ${c.variant}`;
  label.querySelector('.st-tile__value').textContent = String(Math.round(c.likeness * 100));
  label.title = `Variant ${c.variant}: likeness ${Math.round(c.likeness * 100)} out of 100`;
  label.classList.remove('is-stale');
  markGallery();
}
// A variant's tile; until a code takes it, a dimmed place keeping the panel's shape.
function variantTile() {
  const label = document.createElement('label');
  label.className = 'st-tile is-stale';
  label.innerHTML = '<input type="radio" name="variantPick" disabled><span class="st-tile__state" aria-hidden="true">Shown</span>'
    + '<span class="st-tile__title">Variant</span><span class="qr-thumb" aria-hidden="true"></span>'
    + '<span class="st-tile__value st-num">–</span><span class="st-tile__label">likeness</span>';
  const input = label.querySelector('input');
  input.addEventListener('change', () => {
    if (!input.checked || input.disabled) return;
    state.variant = Number(input.value);
    ui.variantNo.value = input.value;
    delete ui.variantNo.dataset.typed;
    request();
  });
  return label;
}
function markGallery() {
  const shown = cur && cur.code ? cur.code.variant : null;
  for (const input of ui.gallery.querySelectorAll('input')) input.checked = Number(input.value) === shown;
}

// ---------------------------------------------------------------------------------------------
// The code

// What the code on screen draws: the picture asked for, or the mark standing in until it is ready.
const shownKind = () => (cur.plan && cur.plan.standIn ? 'blank' : cur.kind);
function overlayEl(code) {
  // the label: band and Midnight's surround included (the code sits offset modules in from its corner)
  const W = cur.W || code.size + 2 * BORDER, H = cur.H || W, at = BORDER + ((cur.scene && cur.scene.offset) || 0);
  const pos = `inset:auto;left:${(100 * at) / W}%;top:${(100 * at) / H}%;width:${(100 * code.size) / W}%;height:${(100 * code.size) / H}%`;
  const kind = shownKind();
  if (kind === 'own' && own.url) return `<img class="qr-overlay qr-layer" alt="" src="${own.url}" style="${pos}">`;
  if (kind === 'photo' && photo.url) return `<img class="qr-overlay qr-layer" alt="" src="${photo.url}" style="${pos}">`;
  if (kind === 'blank') return '';
  if (kind === 'mark') {
    const b = markBox(SHAPES);
    return MARK_SVG.replace('<svg ', `<svg class="qr-overlay qr-layer" aria-hidden="true" preserveAspectRatio="none" style="${pos}" `)
      .replace(/viewBox="[^"]*"/, `viewBox="${b.x} ${b.y} ${b.side} ${b.side}"`);
  }
  // words and compositions: the picture as the code was asked to draw it, one square a module
  const n = code.size, look = cur.look;
  let d = '';
  const byColour = new Map();
  for (let p = 0; p < n * n; p++) if (code.dark[p]) {
    const f = code.cls[p] ? look.colors[code.cls[p]] : look.ink;
    byColour.set(f, (byColour.get(f) || '') + `M${p % n} ${Math.floor(p / n)}h1v1h-1z`);
  }
  for (const [f, path] of byColour) d += `<path fill="${f}" d="${path}"/>`;
  return `<svg class="qr-overlay qr-layer" aria-hidden="true" viewBox="0 0 ${n} ${n}" style="${pos}">${d}</svg>`;
}

// The ripple on the page: the code on screen shrinks away as the new one grows in behind the same wave,
// from the centre out. A newer code arriving mid-way (the best so far improving) takes the place of the
// one growing in. A frame put on or taken off changes the label's shape: that is a cut, not a ripple.
let onScreen = null;                     // the scene on screen, for the next ripple to start from
let rip = null;
function ripple(from, to) {
  const shape = (sc) => sc.H / sc.W;
  if (rip && shape(rip.to) === shape(to)) { rip.to = prepare(to); return; }
  stopRipple();
  const canvas = document.createElement('canvas');
  canvas.className = 'qr-morph';
  canvas.setAttribute('aria-hidden', 'true');
  ui.art.prepend(canvas);
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(ui.art.clientWidth * dpr);
  canvas.height = Math.round(ui.art.clientHeight * dpr);
  rip = { canvas, ctx: canvas.getContext('2d'), from: from && shape(from) === shape(to) ? prepare(from) : null, to: prepare(to), t0: performance.now() };
  const step = (now) => {
    if (!rip) return;
    if (drawRipple(rip.ctx, rip.from, rip.to, (now - rip.t0) / 1000)) rip.raf = requestAnimationFrame(step);
    else stopRipple();
  };
  rip.raf = requestAnimationFrame(step);
}
function stopRipple() {
  if (!rip) return;
  cancelAnimationFrame(rip.raf);
  rip.canvas.remove();
  rip = null;
}

// Every new code melts in over the one on screen: it comes in blurred and faint and clears, never a cut.
// The browser's compositor runs it, so it stays smooth while the page works. A newer code arriving
// mid-way melts in over the one still melting; each, once clear, takes the older ones away.
const MELT_MS = 900;
let faceZ = 0;
function meltIn(svg) {
  let faces = ui.art.querySelector(':scope > .qr-faces');
  if (!faces) { faces = document.createElement('div'); faces.className = 'qr-faces'; ui.art.prepend(faces); }
  const face = document.createElement('div'), z = ++faceZ;
  face.className = 'qr-face';
  face.style.zIndex = String(z);
  face.innerHTML = svg;
  const clearOlder = () => { for (const f of faces.querySelectorAll(':scope > .qr-face')) if (Number(f.style.zIndex) < z) f.remove(); };
  const first = !faces.firstElementChild;
  faces.prepend(face);                                   // newest first, so "#art svg" is the code on screen
  if (first || reducedMotion()) { clearOlder(); return; }
  face.classList.add('is-in');
  face.getBoundingClientRect();                          // the faint, blurred start is laid out first
  face.classList.remove('is-in');
  face.addEventListener('transitionend', (e) => { if (e.propertyName === 'opacity') clearOlder(); });
  setTimeout(clearOlder, MELT_MS + 400);                 // a hidden tab may never end the transition
  [...faces.children].slice(3).forEach((f) => f.remove());
}
let shownKey = 0;                                         // the label on screen (a hash of its SVG)
function showCode(base) {
  const code = base;
  const sc = sceneOf(code, { frame: true });
  const svg = toSVG(sc, { px: 10, title: `QR code for ${code.text}` });
  cur.base = base; cur.code = code; cur.svg = svg; cur.scene = sc; cur.W = sc.W; cur.H = sc.H;
  cur.label = labelOfCode(code, sceneSpec(code, { frame: true }));   // for the files made in the worker
  const key = seedOf(svg);
  if (labFor !== key) resetLab();                                // a new label: ScanLab's results were another's
  if (key === shownKey) { markGallery(); return; }               // the same label: nothing to draw, nothing moves
  live.stop({ quiet: true });
  shownKey = key;
  if (!lastScan || lastScan.key !== key) resetRows('Waiting');  // what was seen belonged to another label
  const before = onScreen;
  onScreen = sc;
  ui.art.style.setProperty('--qr-aspect', `${sc.W} / ${sc.H}`);
  ui.art.querySelectorAll(':scope > .qr-layer').forEach((n) => n.remove());
  meltIn(svg);
  placePeek();
  ui.art.insertAdjacentHTML('beforeend', overlayEl(code));
  stopRipple();
  stopSolve();
  const what = { words: 'words', own: 'your logo', photo: 'a photo', blank: 'nothing yet' }[shownKind()] || 'a picture';
  ui.art.setAttribute('aria-label', `QR code for ${code.text}, drawn as ${what}`);
  ui.meta.textContent = `${code.size} modules a side, ${code.ecl === 'M' ? 'sturdy' : 'standard'} error correction, ${state.style}${screened() ? ', small dots in its flat areas' : ''}${state.bg === 'white' ? '' : state.bg === 'midnight' ? ', on black' : ', reversed'}.`;
  ui.meta.title = `Version ${code.version}, mask ${code.mask}, error correction level ${code.ecl}`;
  showBreakable(ui.reads, code.text);
  ui.size.textContent = `${code.size} × ${code.size} modules`;
  if (!$('likeNum')) ui.like.innerHTML = '<span class="st-num" id="likeNum">0</span>, and <span class="st-num"></span> of modules on the picture';
  ui.like.lastElementChild.textContent = `${Math.floor(code.match * 100)} %`;
  const like = Math.round(code.likeness * 100);
  if ($('likeNum').textContent !== String(like)) countTo($('likeNum'), like, { ms: 400 });
  ui.print.textContent = `${printCm(code)} cm wide in print, ${Math.round(sc.W * LEVELS.closePx)} px on screen`;
  ui.id.textContent = codeId(code);
  markGallery();
}

function variantWords(code, { searching = null } = {}) {
  const pool = state.deep ? `${state.deep.searched.toLocaleString('en-US')} variants` : state.pool === FIRST_POOL ? 'the first twelve' : 'twelve shuffled';
  if (cur && cur.kept && !searching) return `Variant ${code.variant}, kept as you used it`;
  if (cur && cur.adopted && !searching) return `Variant ${code.variant}, found in the background: it looks more like the picture and passes every scan test`;
  if (cur && cur.stayed && !searching) return `Variant ${code.variant}, still the best-looking of ${pool}`;
  if (searching) return `Variant ${code.variant}, the best so far: ${searching.tried.toLocaleString('en-US')} of ${searching.of.toLocaleString('en-US')} drawn`;
  if (state.variant !== 'best') return `Variant ${code.variant}, ${ui.variantNo.dataset.typed === String(state.variant) ? 'as asked' : 'chosen'}`;
  return `Variant ${code.variant}, the best-looking of ${pool}${cur.fallback ? ' that passes every scan test' : ''}`;
}

// The best so far, as it improves. While a search runs, better codes can come faster than a melt: the
// latest is shown, at most every 350 ms, so each melts in rather than piling up.
let heldCode = null, codeShownAt = 0, codeTimer = 0;
function onCode(m) {
  heldCode = m;
  clearTimeout(codeTimer);
  codeTimer = setTimeout(showHeldCode, Math.max(0, 350 - (performance.now() - codeShownAt)));
}
// Its scene is got ready first (a molten one in the scene worker); only the latest code asked for is shown.
let heldToken = 0, heldShowing = Promise.resolve();
function showHeldCode() {
  clearTimeout(codeTimer);
  const m = heldCode;
  heldCode = null;
  if (!m || !cur || m.id !== cur.id) return heldShowing;
  codeShownAt = performance.now();
  if (m.grain > GRAINY && mayScreen()) settleTints('dots');       // too flat for a grainy camera: its dots from the start
  const token = ++heldToken;
  heldShowing = sceneFor(m.code, { frame: true }).then(() => {
    if (token !== heldToken || !cur || m.id !== cur.id) return;
    showCode(m.code);
    const searching = m.of > 1 ? { tried: m.tried, of: m.of } : null;
    ui.variantLine.textContent = variantWords(m.code, { searching });
    setChip('info', searching ? 'Searching variants' : 'Drawing', true);
  });
  return heldShowing;
}
function onProgress(m) {
  if (m.quiet) {                                                 // the background search, in the gallery's note
    if (cur && cur.betterReady) return;                           // the offer stays in the note
    ui.galleryMeta.textContent = `Looking further in the background: ${m.tried.toLocaleString('en-US')} of ${m.of.toLocaleString('en-US')} variants drawn. `
      + (cur && cur.engaged ? 'One that looks more like the picture and passes every scan test is offered; the code on screen stays.' : 'One that looks more like the picture melts in once it passes every scan test.');
    return;
  }
  if (cur.code) ui.variantLine.textContent = variantWords(cur.code, { searching: m });
}
async function onDone(m) {
  await showHeldCode();
  if (!cur || m.id !== cur.id || !cur.code) return;
  cur.ranked = m.ranked;
  if (m.deep) {
    // the search is done: its twelve best are the pool from now on (the worker keeps them), and the gallery
    const was = state.pool;
    if (cur.shuffled && was && was.length) {
      const joined = m.deep.top.filter((v) => !was.includes(v)).length;
      if (joined) toast(`Shuffle drew twelve more: ${joined} of them ${joined === 1 ? 'is' : 'are'} now among the twelve best.`);
    }
    state.pool = m.deep.top;
    state.deep = { searched: m.deep.searched, next: m.deep.next, key: cur.deepKey };
    cur.gallery = new Map();
    staleGallery();
    for (const code of m.ranked) onVariant({ code });
    ui.galleryMeta.textContent = galleryWords();
  }
  dropStale();
  verify({ allowFallback: state.variant === 'best' });
}

// The scan test on the code shown; in "best" mode a code that fails any condition gives way to the
// next best-looking variant that passes all six (or, if none does, the one that passes most).
// The background search: once a code is settled (best-looking mode), the worker goes on through the
// variants, quietly, to BACKGROUND_TO. A better-looking one is read off-screen first and melts in only if
// it passes all six; one that fails is passed over. Any change of the user's stops it.
function startBackground() {
  if (!cur || !cur.code || cur.background || state.variant !== 'best' || globalThis.TESSERA_NO_BACKGROUND) return;
  const next = state.deep ? state.deep.next : SETTINGS.variants, seen = state.deep ? state.deep.searched : state.pool.length;
  const to = globalThis.TESSERA_BACKGROUND_TO || BACKGROUND_TO;  // tests shorten it; pages never set it
  if (next >= to) return;
  cur.background = true;
  worker.postMessage({ type: 'search', id: cur.id, text: cur.text, mode: cur.mode, ecl: cur.ecl, version: cur.code.version, pool: state.pool,
    picture: pictureSpec(), engine: state.engine, deep: { from: next, to, seen, quiet: true } });
}
let betterNext = null, betterBusy = false;
async function onBetter(m) {
  betterNext = m;
  if (betterBusy) return;
  betterBusy = true;
  while (betterNext) {
    const b = betterNext;
    betterNext = null;
    if (!cur || b.id !== cur.id || !cur.code || cur.busy) break;
    const bar = cur.betterReady ? cur.betterReady.code.likeness : cur.code.likeness;
    if (b.code.likeness <= bar) continue;                        // not better than the code on screen (or offered)
    const id = cur.id, check = cur.check;
    const same = () => !!cur && cur.id === id && cur.check === check;   // the same code and the same label
    const sc = await sceneFor(b.code, { frame: true });
    if (!same()) break;
    const r = await scanScene(sc, b.code.text, { paper: lookNow().paper, invert: inverted(), thumbs: true, stop: () => !same() });
    if (!r || r.error || !same()) break;
    if (r.passed === r.total) {
      // downloaded, copied, scanned or put through ScanLab: that code stays, and the better one waits to be asked for
      if (cur.engaged) { offerBetter(b.code, r); continue; }
      cur.check = (cur.check || 0) + 1;                          // a scan still running for the code it replaces is stale
      cur.adopted = true;
      cur.kept = false;
      cur.fallback = false;
      showCode(b.code);                                          // it melts in
      showRows(r);
      finish(r);
    }
  }
  betterBusy = false;
}
function hideBetter() { ui.betterReady.hidden = true; if (cur) cur.betterReady = null; }
function offerBetter(code, res) {
  cur.betterReady = { code, res, spec: sceneSpec(code, { frame: true }).key };
  const words = `Variant ${code.variant} looks more like the picture and passes every scan test`;
  ui.betterReady.hidden = false;
  ui.betterReady.title = `${words}. The code on screen stays until you choose this one.`;
  ui.betterReady.setAttribute('aria-label', `Show the better variant: variant ${code.variant}, which looks more like the picture and passes every scan test`);
  ui.galleryMeta.textContent = `${words}. It waits for you (Show the better variant), so the code you have used stays as it is.`;
}
ui.betterReady.addEventListener('click', async () => {
  if (!cur || !cur.betterReady) return;
  const { code, res, spec } = cur.betterReady, id = cur.id;
  hideBetter();
  await sceneFor(code, { frame: true });                         // a molten one drawn off the page
  if (!cur || cur.id !== id) return;
  cur.check = (cur.check || 0) + 1;
  cur.adopted = true;
  cur.kept = false;
  cur.fallback = false;
  showCode(code);                                                // it melts in
  if (spec === sceneSpec(code, { frame: true }).key) { showRows(res); finish(res); }
  else verify({ allowFallback: false });                         // the label changed since it was read: read it again
});
function onSearched(m) {
  state.pool = m.deep.top;
  state.deep = { searched: m.deep.searched, next: m.deep.next, key: cur.deepKey };
  cur.ranked = m.ranked;
  cur.gallery = new Map();
  staleGallery();
  for (const code of m.ranked) onVariant({ code });
  dropStale();
  ui.galleryMeta.textContent = galleryWords();
  ui.variantLine.textContent = variantWords(cur.code);
  keepRecipe();
}

// What the scan test last saw, and of which label: a label read already is never read again.
let lastScan = null;
// The six rows as a finished run saw them (with what each camera saw).
function showRows(r) { for (const c of CONDITIONS) { const x = r.results[c.key]; if (x) setRow(c.key, x.ok ? 'ok' : 'bad', x.ok ? 'Read' : 'Failed', x.thumb); } }
async function verify({ allowFallback = false } = {}) {
  if (!cur || !cur.code) return;
  const known = lastScan && lastScan.key === seedOf(cur.svg) && lastScan.invert === inverted() ? lastScan.res : null;
  if (known && (known.passed === known.total || !allowFallback || !cur.ranked)) {
    cur.fallback = !!(cur.ranked && cur.ranked[0] && cur.ranked[0].variant !== cur.code.variant && state.variant === 'best');
    showRows(known);
    finish(known);
    return;
  }
  // a newer request, or a newer check of this one (a caption typed while it ran), stops this one
  const id = cur.id, check = (cur.check = (cur.check || 0) + 1);
  const stop = () => !cur || cur.id !== id || cur.check !== check;
  setChip('info', 'Scan testing', true);
  setControls(false);
  setDownloads(false);
  resetRows('Waiting');
  ui.scanRows.dataset.runs = String(Number(ui.scanRows.dataset.runs || 0) + 1);
  ui.art.dataset.scanning = '';
  const invert = inverted();
  // each run in the scan worker; the shown code's rows fill in as each condition is read
  const run = (code, sc, live, only = null) => scanScene(sc, code.text, {
    paper: lookNow().paper, stop, invert, thumbs: true, only,
    onEach: live ? (key, ok, text, thumb) => setRow(key, ok ? 'ok' : 'bad', ok ? 'Read' : 'Failed', thumb) : undefined,
  });
  let res = known || await run(cur.code, cur.scene, true);
  if (known) showRows(known);
  if (!res) return;
  if (res.error) { scanFailed(res); return; }
  const failedOf = (r) => CONDITIONS.map((c) => c.key).filter((k) => r.results[k] && !r.results[k].ok);
  // a photo's flat areas may only want their dots (the code itself is the same with them)
  if (res.passed < res.total && mayScreen()) {
    cur.dots = true;
    const sc = await sceneFor(cur.code, { frame: true });
    if (stop()) return;
    const r = await run(cur.code, sc, false);
    if (!r) return;
    if (r.passed > res.passed) { settleTints('dots'); showCode(cur.code); showRows(r); res = r; } else cur.dots = false;
  }
  // the next best-looking variants in turn, until one passes all six; null if a newer request stopped it.
  // Each is first put to what the best-looking failed: one that fails all of that too is passed over
  const others = async (res) => {
    const hard = failedOf(res);
    let keep = { code: cur.base, res };
    for (const cand of cur.ranked) {
      if (cand.variant === cur.base.variant) continue;
      ui.variantLine.textContent = `Variant ${cur.code.variant} failed a scan test; trying variant ${cand.variant}`;
      const sc = await sceneFor(cand, { frame: true });
      if (stop()) return null;
      const quick = await run(cand, sc, false, hard);
      if (!quick) return null;
      if (!quick.passed) continue;
      const r = await run(cand, sc, false);
      if (!r) return null;
      if (r.passed > keep.res.passed) keep = { code: cand, res: r };
      if (r.passed === r.total) break;
    }
    if (keep.code === cur.base) return res;
    cur.fallback = true;
    showCode(keep.code);
    showRows(keep.res);
    return keep.res;
  };
  if (allowFallback && res.passed < res.total && cur.ranked) {
    res = await others(res);
    if (!res) return;
    // a photo with pale tints that no variant reads every way: drawn safe, from the best-looking again
    if (res.passed < res.total && cur.look && cur.look.safe && !cur.safe && !cur.tintsAnyway && !state.one && !inverted()) {
      settleTints('off'); cur.fallback = false;
      ui.variantLine.textContent = 'No variant read every way with pale tints; drawing them without';
      await sceneFor(cur.ranked[0] || cur.base, { frame: true });
      if (stop()) return;
      showCode(cur.ranked[0] || cur.base);
      redrawThumbs();
      res = await run(cur.code, cur.scene, true);
      if (!res) return;
      if (res.passed < res.total) { res = await others(res); if (!res) return; }
    }
  }
  delete ui.art.dataset.scanning;
  finish(res);
}
// The gallery's and the density tiles' pictures drawn again in the look now on screen.
function redrawThumbs() {
  for (const label of ui.gallery.querySelectorAll('.st-tile')) {
    const c = cur.gallery.get(Number(label.querySelector('input').value));
    if (c) label.querySelector('.qr-thumb').replaceChildren(thumbOf(c));
  }
  for (const [v, c] of cur.tileCodes || []) {
    const label = tileEls.get(v);
    if (label) label.querySelector('.qr-thumb').replaceChildren(thumbOf(c));
  }
}
// A variant's or a tile's picture: one pixel a module, in the colours on screen. Cheap at any size (a
// thumbnail is too small to show a style anyway).
const rgbOf = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
function thumbOf(code) {
  const n = code.size, b = 2, N = n + 2 * b, look = lookNow();
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const ctx = c.getContext('2d'), img = ctx.createImageData(N, N), d = img.data;
  const cache = new Map(), col = (h) => cache.get(h) || (cache.set(h, rgbOf(h)), cache.get(h));
  const paper = col(look.paper);
  for (let i = 0; i < N * N; i++) { d[4 * i] = paper[0]; d[4 * i + 1] = paper[1]; d[4 * i + 2] = paper[2]; d[4 * i + 3] = 255; }
  for (let r = 0; r < n; r++) for (let q = 0; q < n; q++) {
    const p = r * n + q, k = code.cls ? code.cls[p] : 0;
    const finder = (r < 8 && q < 8) || (r < 8 && q >= n - 8) || (r >= n - 8 && q < 8);
    const h = code.modules[p] ? (finder ? look.ink : (look.colors && look.colors[k]) || look.ink)
      : (!finder && look.light && look.light[k]) || null;
    if (!h) continue;
    const [R, G, B] = col(h), o = 4 * ((r + b) * N + q + b);
    d[o] = R; d[o + 1] = G; d[o + 2] = B;
  }
  ctx.putImageData(img, 0, 0);
  c.style.imageRendering = N <= 70 ? 'pixelated' : 'auto';
  return c;
}

// The scan test could not run at all (its reader would not start): said plainly, the code still yours to use.
function scanFailed(res) {
  delete ui.art.dataset.scanning;
  cur.busy = false;
  cur.scan = null;
  setChip('warn', 'Not scan-tested');
  if (res.error) console.warn('Tessera: the scan test could not run:', res.error);
  setBanner('warn', 'The scan test could not run', 'Its reader did not start in this browser. The code itself is complete: reload the page to test it, or check it with a phone.');
  setControls(true);
  setDownloads(true);
  keepRecipe();
}
function finish(res) {
  if (!res.results.close || !res.results.print) { scanFailed(res); return; }
  cur.scan = res;
  lastScan = { key: seedOf(cur.svg), res, invert: inverted() };
  if (cur.shuffled && cur.before === cur.code.variant) cur.stayed = true;
  const core = res.results.close.ok && res.results.print.ok;
  ui.variantLine.textContent = variantWords(cur.code);
  ui.scanMeta.textContent = `${res.passed} of ${res.total} read as the link. Six ways a phone's camera sees a code, each read by ZXing${inverted() ? ', which also tries it turned over' : ''}.`;
  const failed = CONDITIONS.filter((c) => res.results[c.key] && !res.results[c.key].ok).map((c) => c.name.toLowerCase());
  const list = failed.length > 1 ? `${failed.slice(0, -1).join(', ')} and ${failed[failed.length - 1]}` : failed[0] || '';
  const tries = [cur.code.version > (cur.plan ? cur.plan.recommended : 99) ? 'a coarser density' : null, state.style !== 'squares' && state.style !== 'liquid' ? 'the Squares or Liquid style' : null,
    ecl() === 'L' ? 'Sturdy error correction (More options)' : null, 'Shuffle for other variants'].filter(Boolean);
  const tryWords = tries.length > 1 ? `${tries.slice(0, -1).join(', ')} or ${tries[tries.length - 1]}` : tries[0];
  if (res.passed === res.total) setChip('ok', `Scans, ${res.passed} of ${res.total}`);
  else if (core) {
    setChip('warn', `Scans, ${res.passed} of ${res.total}`);
    setBanner('warn', `Scans, but not every way: ${list} failed`, `A phone close up reads it; in those conditions it may not. Try ${tryWords}.`);
  } else {
    setChip('bad', 'Did not scan');
    setBanner('bad', `This code did not read back as the link: ${list} failed`, `Try ${tryWords}, or a shorter link.`);
  }
  // the notes below are for a code that reads every way: a failure's own banner comes first
  const all = res.passed === res.total;
  if (cur.safe && all) setBanner('info', 'Drawn without its pale tints', 'With them, no variant read every way: a big pale area of mixed tints looks like noise to a grainy camera. The colours are on the dark modules only.',
    { label: 'Use the tints anyway', run: () => { settleTints('on'); setBanner(null); redrawThumbs(); restyle(); } });
  if (inverted() && all) setBanner('info', 'Reversed: test it on a phone', 'ZXing reads a code turned over, and so do most phone cameras; some older reader apps do not. On black gives the same dark look with a code every reader scans.');
  if (recipeNote) { if (all) setBanner(...recipeNote); recipeNote = null; }
  cur.busy = false;
  syncPrint();
  setControls(true);
  setDownloads(core);
  keepRecipe();
  showMockups();
  syncLabelPrinter();
  if (cur.stayed) toast('None of the twelve more looks more like the picture: the code stays.');
  startBackground();
  // a recipe of a living code (where it may not move, the address still says it is one)
  if (cur.live && !live.on && canLive() && !reducedMotion()) { bringToLife(cur.live); cur.live = null; }
  if (cur.keepBetter) { const code = cur.keepBetter; cur.keepBetter = null; onBetter({ id: cur.id, code }); }   // the offer, in the new style
}

// A frame or a caption: the same code drawn again and read again (the worker is not asked).
let restyleSeq = 0;
async function restyle() {
  syncUse();
  if (!cur || !cur.code) return;
  const id = cur.id, n = ++restyleSeq;
  await sceneFor(cur.base, { frame: true });
  if (!cur || cur.id !== id || n !== restyleSeq || !cur.code) return;
  showCode(cur.base, { animate: false });
  syncPrint();
  showMockups();
  if (!cur.busy) verify({ allowFallback: false });
}

// Width in print: the smallest a phone reads well (half a millimetre a module, margin included), or
// a common label size if this code fits it.
const PRINT_SIZES = [[20, '20 mm'], [25.4, '1 inch label (25.4 mm)'], [30, '30 mm'], [40, '40 mm'],
  [50.8, '2 inch label (50.8 mm)'], [75, '75 mm'], [100, '100 mm'], [150, '150 mm, a poster']];
const mm = (v) => String(Math.round(v * 10) / 10);
const NB = String.fromCharCode(160);             // a no-break space: a number keeps its unit
// the label's width when its modules are the smallest that read well (Midnight's surround adds to it)
const smallestMm = () => Math.ceil(((printCm(cur.code) * 10 * cur.W) / (cur.code.size + 2 * BORDER)) * 2) / 2;
const printMm = () => (state.printMm === 'min' || state.printMm < smallestMm() ? smallestMm() : state.printMm);
function syncPrint() {
  if (!cur || !cur.code) return;
  const min = smallestMm(), key = `${min}|${cur.H / cur.W}|${state.printMm}`;
  if (ui.printWidth.dataset.key !== key) {
    ui.printWidth.dataset.key = key;
    ui.printWidth.textContent = '';
    const add = (value, label, disabled = false) => {
      const o = document.createElement('option');
      o.value = String(value); o.textContent = label; o.disabled = disabled;
      ui.printWidth.append(o);
    };
    add('min', `Smallest that reads well: ${mm(min)} mm`);
    for (const [v, label] of PRINT_SIZES) if (Math.abs(v - min) >= 0.5) add(v, v < min ? `${label}: too small for this code` : label, v < min);
    ui.printWidth.value = state.printMm === 'min' || state.printMm < min ? 'min' : String(state.printMm);
  }
  const w = printMm();
  ui.printHint.textContent = `The PDF's page is the label, ${mm(w)}${NB}×${NB}${mm((w * cur.H) / cur.W)}${NB}mm: print it at actual size (100${NB}%). The DXF is drawn at the same size, in millimetres.`;
}

// ---------------------------------------------------------------------------------------------
// Controls

// Where it goes: each place sets the look and the level that suit it. The place shown is the one
// whose settings the code has now (match: the settings that make the place; the style and background
// of a screen or a tag are yours to choose); none, after a change of your own.
const USES = {
  screen: { set: { style: 'liquid', bg: 'white', one: false, ecl: 'L', frame: 'none' }, match: ['one', 'ecl', 'frame'],
    note: 'Full colour and error correction L, which leaves the picture the most room. For print, the PDF is the label at its size.',
    go: ['Print size and files', 'printWidth'] },
  equipment: { set: { style: 'liquid', bg: 'white', one: false, ecl: 'M', frame: 'band' }, match: ['one', 'ecl', 'frame'],
    note: 'Error correction M, which reads through scuffs and grime, and a band with a caption: type what it is for. ScanLab shows how the code holds up.',
    go: ['Caption', 'caption'] },
  engraved: { set: { style: 'squares', bg: 'white', one: true, ecl: 'M', frame: 'none' }, match: ['style', 'one', 'ecl', 'frame'],
    note: 'One colour and square modules, which engrave with clean edges, and error correction M. Download the DXF; set the laser\'s kerf first.',
    go: ['Kerf and DXF', 'kerf'] },
  printer: { set: { style: 'squares', bg: 'white', one: true, ecl: 'M', frame: 'band' }, match: ['style', 'one', 'ecl', 'frame'],
    note: 'One colour and square modules, which keep their shape at a printer\'s dots, error correction M, and a band for the tag. Choose the printer\'s resolution and label.',
    go: ['Label printer', 'lpDpi'] },
};
function useNow() {
  const now = { style: state.style, bg: state.bg, one: state.one, ecl: ecl(), frame: state.frame };
  return Object.keys(USES).find((k) => USES[k].match.every((f) => USES[k].set[f] === now[f])) || null;
}
function syncUse() {
  const u = useNow();
  for (const i of document.querySelectorAll('input[name="use"]')) i.checked = i.value === u;
  ui.useNote.textContent = u ? USES[u].note : 'Your own settings: choose a place to start again from its settings.';
  ui.useGo.hidden = !u;
  if (u) { $('useGoText').textContent = USES[u].go[0]; ui.useGo.dataset.to = USES[u].go[1]; }
}
function applyUse(k) {
  const s = USES[k].set, set = (name, value) => { const el = document.querySelector(`input[name="${name}"][value="${value}"]`); if (el) el.checked = true; };
  // a place sets what makes it (its match); the style and background of a screen or a tag stay yours
  const sets = new Set(USES[k].match.concat(USES[k].match.includes('style') ? ['bg'] : []));
  const changed = [];
  if (sets.has('style') && state.style !== s.style) { state.style = s.style; set('style', s.style); ui.styleNote.textContent = STYLE_NOTES[s.style]; changed.push(`${s.style} modules`); }
  if (sets.has('bg') && state.bg !== s.bg) { state.bg = s.bg; set('bg', s.bg); changed.push('a white background'); }
  if (state.one !== s.one) { state.one = s.one; changed.push(s.one ? 'one colour' : 'full colour'); }
  if (ecl() !== s.ecl) { set('ecl', s.ecl); changed.push(s.ecl === 'M' ? 'sturdy error correction' : 'standard error correction'); }
  if (state.frame !== s.frame) { state.frame = s.frame; set('frame', s.frame); ui.captionBox.hidden = s.frame !== 'band'; changed.push(s.frame === 'band' ? 'a band with a caption' : 'no band'); }
  syncToggles();
  request();
  if (changed.length) ui.useNote.textContent = `Set for it: ${changed.join(', ')}. ${USES[k].note}`;
}
for (const r of document.querySelectorAll('input[name="use"]')) r.addEventListener('change', () => { if (r.checked) applyUse(r.value); });
ui.useGo.addEventListener('click', () => {
  const el = $(ui.useGo.dataset.to);
  if (!el) return;
  el.scrollIntoView({ block: 'center', behavior: reducedMotion() ? 'auto' : 'smooth' });
  el.focus({ preventScroll: true });
});

// The code in a corner once the page is scrolled past the code (not before the page reaches it), so a
// change made further down is seen as it is drawn; pressing it goes back to the code. It steps aside
// from the control in focus.
let artSeen = true;
// The label on screen as one picture the browser draws once, made when something first asks for it: the
// corner copy and the mockups' previews share it (each used to carry every shape of the code itself).
let labelPic = { svg: '', url: '' };
function labelUrl() {
  if (labelPic.svg !== cur.svg) {
    if (labelPic.url) URL.revokeObjectURL(labelPic.url);
    labelPic = { svg: cur.svg, url: URL.createObjectURL(new Blob([cur.svg], { type: 'image/svg+xml' })) };
  }
  return labelPic.url;
}
function placePeek() {
  ui.peek.hidden = artSeen || !cur || !cur.code;
  if (ui.peek.hidden) return;
  const pic = labelUrl();                                  // made only when it shows
  if (ui.peekArt.src !== pic) ui.peekArt.src = pic;
  ui.peek.classList.remove('qr-peek--left');
  const f = document.activeElement;
  const covers = () => {
    if (!f || f === document.body || ui.peek.contains(f)) return false;
    const a = f.getBoundingClientRect(), b = ui.peek.getBoundingClientRect();
    return a.right > b.left && a.left < b.right && a.bottom > b.top && a.top < b.bottom;
  };
  // a control under it (a tile, a button, a field) would take a tap meant for it: it moves left, or goes
  const under = () => {
    const r = ui.peek.getBoundingClientRect();
    for (const [x, y] of [[r.left + 6, r.top + 6], [r.right - 6, r.top + 6], [r.left + 6, r.bottom - 6], [r.right - 6, r.bottom - 6], [(r.left + r.right) / 2, (r.top + r.bottom) / 2]]) {
      const el = document.elementsFromPoint(x, y).find((e) => !ui.peek.contains(e) && e !== ui.peek);
      if (el && el.closest('button, a[href], input, select, textarea, summary, .st-tile, .st-drop, .qr-crop, [role="button"], .st-seg__row label')) return true;
    }
    return false;
  };
  if (covers() || under()) { ui.peek.classList.add('qr-peek--left'); if (covers() || under()) ui.peek.hidden = true; }
}
let peekIdle = 0;
addEventListener('scroll', () => { clearTimeout(peekIdle); peekIdle = setTimeout(() => { if (!artSeen) placePeek(); }, 140); }, { passive: true });
// the code is out of sight once less than a quarter of it is left at the top of the window (read on
// scroll, once a frame: a jump straight past it crosses no threshold an observer would see)
let peekFrame = 0;
const watchArt = () => {
  if (peekFrame) return;
  peekFrame = requestAnimationFrame(() => {
    peekFrame = 0;
    const r = ui.art.getBoundingClientRect();
    const seen = r.bottom > r.height * 0.25;
    if (seen !== artSeen) { artSeen = seen; placePeek(); }
  });
};
addEventListener('scroll', watchArt, { passive: true });
addEventListener('resize', watchArt);
document.addEventListener('focusin', placePeek);
ui.peek.addEventListener('click', () => {
  ui.art.scrollIntoView({ block: 'center', behavior: reducedMotion() ? 'auto' : 'smooth' });
  ui.peek.hidden = true;
});

// A style, a fill or a background draws the same modules again: the worker's cache answers at once.
// A code already in use (downloaded, copied, tested) stays the same code in its new style; an offer of a better
// one is made again for the new style. Otherwise the best-looking is drawn in it.
function newRequestKeepingCode() {
  const keep = cur && cur.engaged && cur.code && state.variant === 'best' ? { variant: cur.code.variant, better: cur.betterReady ? cur.betterReady.code : null } : null;
  request({ keep });
}
function syncToggles() {
  ui.solid.setAttribute('aria-pressed', String(solidOn() && !state.one));
  ui.solid.disabled = state.one;                                  // one colour has no tints
  ui.oneColour.setAttribute('aria-pressed', String(state.one));
}
// Shuffle: twelve more variants drawn at random, with the twelve best so far; the twelve best of all are
// kept. The code on screen stays (not drawn or read again) unless a new one looks more like the picture.
ui.shuffle.addEventListener('click', () => {
  const r = new Uint32Array(SETTINGS.variants);
  crypto.getRandomValues(r);
  const more = Array.from(r, (x) => BACKGROUND_TO + (x % (1000000 - BACKGROUND_TO)));  // past the background search's
  state.variant = 'best';
  ui.variantNo.value = '';
  request({ deep: { more, seen: state.deep ? state.deep.searched : state.pool.length, next: state.deep ? state.deep.next : SETTINGS.variants } });
});
ui.best.addEventListener('click', () => {
  state.variant = 'best';                                         // the pool is already the twelve best drawn so far
  ui.variantNo.value = '';
  delete ui.variantNo.dataset.typed;
  fieldError(ui.variantNo, null);
  request();
});
// Keep looking: the next DEEP variants, after those already searched; the twelve best of all of them.
ui.more.addEventListener('click', () => {
  const from = state.deep ? state.deep.next : SETTINGS.variants;
  if (!state.deep) state.pool = FIRST_POOL;
  state.variant = 'best';
  ui.variantNo.value = '';
  request({ deep: { from, to: from + DEEP, seen: state.deep ? state.deep.searched : SETTINGS.variants } });
});
// The kit flips a toggle button's aria-pressed itself and says so with st:toggle.
ui.overlay.addEventListener('st:toggle', (e) => { if (e.detail.pressed) ui.art.dataset.overlay = ''; else delete ui.art.dataset.overlay; });
ui.solid.addEventListener('st:toggle', (e) => { state.solid[picKind()] = e.detail.pressed; newRequestKeepingCode(); });
for (const r of document.querySelectorAll('input[name="bg"]')) r.addEventListener('change', () => { state.bg = radio('bg'); newRequestKeepingCode(); });
function stepBackground() {
  const order = ['white', 'midnight', 'inverted'];
  const next = order[(order.indexOf(state.bg) + 1) % order.length];
  document.querySelector(`input[name="bg"][value="${next}"]`).checked = true;
  state.bg = next;
  newRequestKeepingCode();
}
ui.oneColour.addEventListener('st:toggle', (e) => { state.one = e.detail.pressed; newRequestKeepingCode(); });
for (const r of document.querySelectorAll('input[name="frame"]')) r.addEventListener('change', () => {
  state.frame = radio('frame');
  ui.captionBox.hidden = state.frame !== 'band';
  restyle();
});
ui.kind.addEventListener('change', () => { syncKind(); state.engine = ENGINE; request(); });
let formTimer = 0;
for (const el of document.querySelectorAll('[data-kind] [data-f]')) el.addEventListener('input', () => { state.engine = ENGINE; clearTimeout(formTimer); formTimer = setTimeout(request, 260); });
let captionTimer = 0;
ui.caption.addEventListener('input', () => { clearTimeout(captionTimer); captionTimer = setTimeout(restyle, 250); });
ui.printWidth.addEventListener('change', () => {
  state.printMm = ui.printWidth.value === 'min' ? 'min' : Number(ui.printWidth.value);
  syncPrint();
});
const STYLE_NOTES = {
  liquid: 'Liquid: discs joined by bridges, as if the modules had flowed together.',
  molten: 'Molten: the modules melted into each other, like poured metal.',
  circuit: 'Circuit: pads and traces, like a circuit board.',
  dots: 'Dots: every module round and apart.',
  squares: 'Squares: every module a square, as a printer sees it. It suits photos, engraving and label printers.',
};
for (const r of document.querySelectorAll('input[name="style"]')) r.addEventListener('change', () => {
  state.style = radio('style');
  ui.styleNote.textContent = STYLE_NOTES[state.style];
  newRequestKeepingCode();
});
ui.scanThis.addEventListener('click', () => verify({ allowFallback: false }));
ui.sizeSel.addEventListener('change', () => {
  state.density = ui.sizeSel.value === 'auto' ? 'auto' : Number(ui.sizeSel.value);
  state.variant = 'best'; state.pool = FIRST_POOL; ui.variantNo.value = '';
  request();
});
let variantTimer = 0;
ui.variantNo.addEventListener('input', () => {
  clearTimeout(variantTimer);
  variantTimer = setTimeout(() => {
    const t = ui.variantNo.value.trim();
    if (t && !/^\d{1,9}$/.test(t)) { fieldError(ui.variantNo, 'A variant number is a whole number: 0, 1, 2 and on (empty for the best-looking).'); return; }
    fieldError(ui.variantNo, null);
    state.variant = t ? Number(t) : 'best';
    ui.variantNo.dataset.typed = t;
    request();
  }, 300);
});
let linkTimer = 0;
ui.link.addEventListener('input', () => {
  if (isRecipe(ui.link.value)) { clearTimeout(linkTimer); applyRecipe(ui.link.value); return; }
  state.engine = ENGINE;                                           // a new link: this page's engine
  clearTimeout(linkTimer); linkTimer = setTimeout(request, 220);
});
let wordsTimer = 0;
const syncWordsCount = () => { const n = ui.words.value.length, max = Number(ui.words.maxLength) || 40; $('wordsCount').textContent = `${n} of ${max} characters${n >= max ? ': the most a code takes' : ''}.`; };
ui.words.addEventListener('input', () => { syncWordsCount(); state.engine = ENGINE; clearTimeout(wordsTimer); wordsTimer = setTimeout(request, 260); });
for (const r of document.querySelectorAll('input[name="mode"], input[name="ecl"], input[name="wordColour"]')) r.addEventListener('change', request);
for (const r of document.querySelectorAll('input[name="pic"]')) r.addEventListener('change', () => { state.engine = ENGINE; state.variant = 'best'; state.pool = FIRST_POOL; ui.variantNo.value = ''; syncPicture(); });
for (const r of document.querySelectorAll('input[name="ink"]')) r.addEventListener('change', () => { if (picKind() === 'own') sendOwn(); else request(); });
for (const r of document.querySelectorAll('input[name="photoLook"]')) r.addEventListener('change', () => { state.variant = 'best'; state.pool = FIRST_POOL; ui.variantNo.value = ''; syncPicture(); });
$('dotsOn').addEventListener('change', () => { state.dots = $('dotsOn').checked; state.tints = null; newRequestKeepingCode(); });
// A file chosen or dropped: the picture that uses it is made again.
$('upFile').addEventListener('change', () => {
  if (!(needsImage() || picKind() === 'photo')) return;
  chosen[slot()] = uploadFiles(ui.upload)[0] || null;
  if (slot() === 'photo') framing = { ...PLAIN };                // another photo starts from its middle square
  ui.upload._dropped = null;                                     // the zone holds nothing itself: each kind keeps its own
  $('upFile').value = '';
  showChosen();
  syncPicture();
});

// Single keys act only while no field, button or link has focus, and can be turned off (More options).
const KEYS_KEY = 'tessera-keys';
const keysOn = () => { try { return localStorage.getItem(KEYS_KEY) !== 'off'; } catch { return true; } };
const keysBox = $('keysOn');
if (keysBox) {
  keysBox.checked = keysOn();
  keysBox.addEventListener('change', () => { try { localStorage.setItem(KEYS_KEY, keysBox.checked ? 'on' : 'off'); } catch { /* kept for this visit only */ } });
}
document.addEventListener('keydown', (e) => {
  if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
  if (keysBox ? !keysBox.checked : !keysOn()) return;
  if (e.target.closest && e.target.closest('input, textarea, select, button, a[href], summary, label, .qr-crop, [role="button"], [contenteditable="true"]')) return;
  if (document.querySelector('dialog[open]')) return;
  const k = e.key.toLowerCase();
  if (k === 's' && !ui.shuffle.disabled) { e.preventDefault(); ui.shuffle.click(); }
  else if (k === 'b' && !ui.best.disabled) { e.preventDefault(); ui.best.click(); }
  else if (k === 'k' && !ui.more.disabled) { e.preventDefault(); ui.more.click(); }
  else if (k === 'm') { e.preventDefault(); ui.overlay.click(); }
  else if (k === 'f') { e.preventDefault(); ui.solid.click(); }
  else if (k === 'n') { e.preventDefault(); stepBackground(); }
  else if (k === 'o') { e.preventDefault(); ui.oneColour.click(); }
  else if (k === 'w' && !ui.watch.disabled) { e.preventDefault(); ui.watch.click(); }
  else if (k === 'l' && !ui.live.disabled) { e.preventDefault(); if (live.on) live.stop(); else ui.live.click(); }
  else if ((k === '[' || k === ']') && cur && cur.code) {
    e.preventDefault();
    const v = Math.max(5, Math.min(40, cur.code.version + (k === ']' ? 1 : -1)));
    if (v === cur.code.version) return;
    state.density = cur.plan && v === cur.plan.recommended ? 'auto' : v;
    state.variant = 'best'; state.pool = FIRST_POOL; ui.variantNo.value = '';
    request();
  }
});

// ---------------------------------------------------------------------------------------------
// Downloads

function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
async function pngBlob() {
  const px = Math.ceil(2048 / cur.W);                             // whole pixels per module: crisp edges
  const canvas = await rasterize(cur.svg, cur.W * px, cur.H * px);
  return new Promise((res) => canvas.toBlob(res, 'image/png'));
}
const stem = () => fileStem(cur.code.text);
// Every way of saving a code comes through here. One that read every way is saved at once; one that missed a
// scan test (or was not tested) is saved after a yes, asked once for each label. The run follows the press of
// the button straight away, so copying to the clipboard is still the user's own doing.
let saveAnyway = 0, saveRun = null;               // the label a yes was given for; what waits for one
function saving(run) {
  if (!cur || !cur.code) return;
  const failed = cur.scan ? CONDITIONS.filter((c) => !(cur.scan.results[c.key] && cur.scan.results[c.key].ok)) : null;
  if ((failed && !failed.length) || saveAnyway === shownKey) { run(); return; }
  cur.engaged = true;                             // the code asked about is the code saved: no better one comes in meanwhile
  $('saveTitle').textContent = failed ? `This code missed ${failed.length} of its ${CONDITIONS.length} scan tests` : 'This code was not scan-tested';
  $('saveWhat').textContent = failed ? (failed.length === 1 ? 'The test it missed:' : 'The tests it missed:') : 'The test could not run in this browser. Check the code with a phone before you print it.';
  $('saveList').hidden = !failed;
  $('saveList').textContent = '';
  for (const c of failed || []) { const li = document.createElement('li'); li.textContent = `${c.name}: ${c.how}`; $('saveList').append(li); }
  $('saveHint').hidden = !failed;
  const key = shownKey;
  saveRun = () => { saveAnyway = key; run(); };
  openDialog('#saveDialog');
}
$('saveBack').addEventListener('click', () => closeDialog('#saveDialog'));
$('saveGo').addEventListener('click', () => { const run = saveRun; saveRun = null; closeDialog('#saveDialog'); if (run) run(); });
$('saveDialog').addEventListener('close', () => { saveRun = null; });

ui.svg.addEventListener('click', () => saving(() => {
  remember();
  download(new Blob([cur.svg], { type: 'image/svg+xml' }), `${stem()}.svg`);
  toast('SVG downloaded. It scales to any size.');
}));
ui.png.addEventListener('click', () => saving(async () => {
  remember();
  const name = `${stem()}.png`;
  download(await pngBlob(), name);
  toast('PNG downloaded, about 2,000 px square.');
}));
ui.copy.addEventListener('click', () => saving(async () => {
  remember();
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob() })]);
    toast('Copied. Paste it into a slide or a document.');
  } catch {
    toast('This browser did not allow copying. Download the PNG instead.');
  }
}));
if (!canCopy()) ui.copy.hidden = true;
// The PDF and the DXF, made in the drawing worker from the label on screen; the page stays free, the button is
// busy until its file comes. Everything about the file is taken at the press: a change made while it is being
// made is another code's.
async function fileButton(button, type, make, done) {
  await busy(button, async () => {
    const { m, name } = make();
    const { bytes } = await makeFile(type, m);
    download(new Blob([bytes], { type: { pdf: 'application/pdf', dxf: 'application/dxf' }[type] }), name);
    toast(done);
  });
  button.disabled = !downloadsOn;                 // a newer code still being tested keeps it shut
}
ui.pdf.addEventListener('click', () => saving(() => {
  remember();
  const w = printMm();
  fileButton(ui.pdf, 'pdf', () => ({ m: { ...cur.label, widthMm: w, title: `QR code for ${cur.code.text}` }, name: `${stem()}-${mm(w)}mm.pdf` }),
    `PDF downloaded: the label at ${mm(w)} mm wide. Print it at actual size.`);
}));
ui.dxf.addEventListener('click', () => saving(() => {
  remember();
  const w = printMm(), kerf = Math.max(0, Math.min(2, Number(String(ui.kerf.value).replace(',', '.')) || 0));
  fileButton(ui.dxf, 'dxf', () => ({ m: { ...cur.label, widthMm: w, kerf }, name: `${stem()}-${mm(w)}mm${kerf ? `-kerf${Math.round(kerf * 100) / 100}` : ''}.dxf` }),
    `DXF downloaded: closed outlines in millimetres, ${mm(w)} mm wide.`);
}));
// Label printers: the label size and resolution give whole dots a module; the hint says what comes out.
// The label is the code without a Midnight surround (one ink, as the DXF).
for (const l of LABEL_SIZES) { const o = document.createElement('option'); o.value = l.key; o.textContent = l.name; ui.lpSize.append(o); }
ui.lpSize.value = '1x1';
const lpSize = () => LABEL_SIZES.find((l) => l.key === ui.lpSize.value);
const lpCut = () => cur.scene.inner || cur.scene;
function syncLabelPrinter() {
  if (!cur || !cur.code) return;
  const cut = lpCut(), l = lpSize(), dpi = Number(ui.lpDpi.value), f = fitDots(cut.W, cut.H || cut.W, l, dpi);
  ui.lpHint.textContent = f.ok
    ? `Each module ${f.k} dots (${mm(f.moduleMm)} mm); the code is ${mm((f.k * cut.W * 25.4) / dpi)} mm wide on the ${l.name} label.${f.moduleMm < 0.4 ? ' Modules this small need a phone held close; a bigger label reads from further.' : ''}${state.bg !== 'white' ? ` ${state.bg === 'midnight' ? 'On black' : 'Reversed'} prints dark on white here: a label printer has one ink.` : ''}`
    : `Too small: on a ${l.name} label this code gets under 2 dots a module. Choose a bigger label, a higher resolution or a coarser density.`;
  ui.labelPng.disabled = ui.zpl.disabled = !f.ok || ui.png.disabled;
}
ui.lpSize.addEventListener('change', syncLabelPrinter);
const kerfOk = () => { const t = String(ui.kerf.value).trim().replace(',', '.'); return t === '' || (/^\d*\.?\d+$/.test(t) && Number(t) <= 2); };
ui.kerf.addEventListener('input', () => fieldError(ui.kerf, kerfOk() ? null : 'The kerf is the beam\'s width in millimetres, from 0 to 2, such as 0.15.'));
ui.lpDpi.addEventListener('change', syncLabelPrinter);
const lpFiles = () => labelFiles(lpCut(), lpSize(), Number(ui.lpDpi.value));
const lpName = () => `${stem()}-${lpSize().file}-${ui.lpDpi.value}dpi`;
ui.labelPng.addEventListener('click', () => saving(() => {
  const r = lpFiles();
  if (!r.png) return;
  remember();
  download(new Blob([r.png], { type: 'image/png' }), `${lpName()}.png`);
  toast(`One-bit PNG downloaded: ${r.fit.Wd} × ${r.fit.Hd} dots at ${ui.lpDpi.value} dots an inch.`);
}));
ui.zpl.addEventListener('click', () => saving(() => {
  const r = lpFiles();
  if (!r.zpl) return;
  remember();
  download(new Blob([r.zpl], { type: 'text/plain' }), `${lpName()}.zpl`);
  toast('ZPL downloaded. Send it to the printer as it is (Zebra Setup Utilities, or copy it to the printer\'s share).');
}));
if (!videoType()) ui.video.hidden = true;
ui.video.addEventListener('click', () => saving(async () => {
  remember();
  const sc = cur.scene, name = stem();
  await busy(ui.video, async () => {
    const v = await recordReveal(sc);
    download(v.blob, `${name}-reveal.${v.ext}`);
    toast(`Video downloaded: ${v.width} × ${v.height}, ${v.seconds.toFixed(1)} seconds, ${v.ext.toUpperCase()}.`);
  });
  ui.video.disabled = !downloadsOn || !videoType();
}));

// ---------------------------------------------------------------------------------------------
// The living code (live.js): the background search waits while it plays, any change to the code ends it, and the
// recipe says it is alive, so the address opens it so.
const live = liveCodes({
  post: (m) => worker.postMessage(m),
  code: () => (!cur || !cur.code ? null : { variant: cur.code.variant, ranked: cur.ranked ? cur.ranked.map((c) => c.variant) : [...cur.gallery.values()].sort((a, b) => b.likeness - a.likeness).map((c) => c.variant),
    ask: { text: cur.text, mode: cur.mode, ecl: cur.ecl, version: cur.code.version, picture: pictureSpec(), engine: state.engine } }),
  drawn: () => ({ look: lookNow(), scene: cur.scene, invert: inverted(), solid: solidOn() && !state.one }),
  art: ui.art,
  seen: () => artSeen,
  // its progress is shown; how it ends is also said to a screen reader
  say: (words, { trouble = '', told = false } = {}) => { $('liveState').textContent = words; if (told || !words) $('liveSaid').textContent = words; if (trouble) toast(trouble); },
  changed: (quiet) => {
    const on = live.on, was = !$('liveBox').hidden, had = document.activeElement || document.body;
    if (on && cur) cur.engaged = true;                             // in use: a better variant is offered, never put in its place
    document.querySelector('.ts-stage').classList.toggle('is-live', on);
    $('liveBox').hidden = $('liveTools').hidden = !on;
    // its controls go: if the focus was on one, it goes to the button they came from
    if (!on && was && had.closest('#liveBox, #liveTools')) ui.live.focus({ preventScroll: true });
    syncLiveFiles();
    syncSearchPause();
    if (!quiet && cur && cur.code && !cur.busy) keepRecipe();
  },
});
// One file at a time, once the loop has been read.
let makingLive = false;
function syncLiveFiles() {
  $('liveVideo').disabled = makingLive || !live.ready || !canVideo();
  $('liveGif').disabled = makingLive || !live.ready;
}
if (!canLive()) ui.live.hidden = true;
// The whole code brought into the window, if some of it is out (a phone, whose button is below it).
function showStage() {
  const r = ui.art.getBoundingClientRect(), head = document.querySelector('.ts-head').getBoundingClientRect().bottom;
  if (r.top >= head && r.bottom <= innerHeight) return;
  scrollBy({ top: r.top - head - 24, behavior: reducedMotion() ? 'auto' : 'smooth' });
}
function bringToLife({ motion, flowsOn }) {
  const el = document.querySelector(`input[name="liveMotion"][value="${motion}"]`);
  if (el) el.checked = true;
  $('liveFlow').setAttribute('aria-pressed', String(flowsOn));
  live.set(motion, flowsOn);
  live.start();
}
ui.live.addEventListener('click', () => {
  stopSolve();
  live.start();
  if (!live.on) return;
  cur.live = null;
  showStage();                                                    // the button gives way to the controls, and the focus goes along
  document.querySelector('input[name="liveMotion"]:checked').focus({ preventScroll: true });
});
$('liveRest').addEventListener('click', () => { cur.live = null; live.stop(); ui.live.focus({ preventScroll: true }); });
for (const r of document.querySelectorAll('input[name="liveMotion"]')) r.addEventListener('change', () => live.set(radio('liveMotion'), live.flowsOn));
$('liveFlow').addEventListener('st:toggle', (e) => live.set(live.motion, e.detail.pressed));
for (const [id, make, what] of [['liveVideo', 'video', 'Video'], ['liveGif', 'gif', 'GIF']]) $(id).addEventListener('click', () => saving(async () => {
  remember();
  const name = stem(), motion = live.motion;
  makingLive = true;
  syncLiveFiles();
  try {
    const f = await live[make]();
    download(f.blob, `${name}-living-${motion}.${f.ext}`);
    toast(`${what} downloaded: ${f.w} × ${f.h}, ${Math.round(10 * f.seconds) / 10} seconds, ${(f.blob.size / 1048576).toFixed(1)} MB.`);
  } catch (err) {
    console.warn('Tessera:', err);
    toast(/taken away/.test(err.message) ? `The ${what} was not finished: the graphics chip was taken away. Try once more.` : `The ${what} could not be made in this browser.`);
  }
  makingLive = false;
  syncLiveFiles();
  if (document.activeElement === document.body && !$('liveTools').hidden) $(id).focus({ preventScroll: true });   // (a button turned off loses the focus)
}));

// ---------------------------------------------------------------------------------------------
// Mockups: the code where it will live, drawn again whenever the code settles.

const mockupTag = () => (picKind() === 'words' || picKind() === 'markwords' ? ui.words.value.trim() : state.frame === 'band' ? ui.caption.value.trim() : '');
// The mockups are drawn only when they are near the screen, and when the page is idle: four copies of a
// large code are a lot of drawing, and nobody sees them while working further up.
let mockupsDirty = false, mockupsNear = false, mockupsQueued = false;
function showMockups() {
  mockupsDirty = true;
  if (mockupsNear) queueMockups();
}
function queueMockups() {
  if (mockupsQueued) return;
  mockupsQueued = true;
  const run = () => { mockupsQueued = false; if (mockupsDirty && mockupsNear) { mockupsDirty = false; drawMockups(); } };
  if (window.requestIdleCallback) requestIdleCallback(run, { timeout: 1200 }); else setTimeout(run, 200);
}
new IntersectionObserver((entries) => {
  mockupsNear = entries.some((e) => e.isIntersecting);
  if (mockupsNear && mockupsDirty) queueMockups();
}, { rootMargin: '600px 0px' }).observe(ui.mockups);
// What a mockup is made of; the code itself goes in as every shape of it (a download) or as one picture (a preview).
function mockupArgs(codeSVG) {
  const opened = readPayload(cur.code.text), f = opened.fields;
  const person = opened.kind === 'contact' ? { name: [f.first, f.last].filter(Boolean).join(' '), title: f.title } : null;
  const line = opened.kind === 'wifi' ? `Wi-Fi: ${f.ssid}` : opened.kind === 'link' ? '' : payloadName(cur.code.text);
  return { codeSVG, W: cur.W, H: cur.H, tag: mockupTag(), link: cur.code.text, line, person };
}
function drawMockups() {
  if (!cur || !cur.code) return;
  const args = mockupArgs(`<svg viewBox="0 0 ${cur.W} ${cur.H}"><image href="${labelUrl()}" width="${cur.W}" height="${cur.H}"/></svg>`);
  const make = !ui.mockups.children.length;
  for (const m of MOCKUPS) {
    const svg = mockup(m.key, args);
    let fig = ui.mockups.querySelector(`[data-mockup="${m.key}"]`);
    if (make || !fig) {
      fig = document.createElement('figure');
      fig.className = 'qr-mockup';
      fig.dataset.mockup = m.key;
      fig.innerHTML = '<div class="qr-mockup__art" role="img"></div><figcaption><span><strong></strong><br><span class="st-sub"></span></span>'
        + `<button class="st-btn st-btn--small st-btn--quiet" type="button">${icon('download', { size: 16 })}PNG</button></figcaption>`;
      fig.querySelector('strong').textContent = m.name;
      fig.querySelector('.st-sub').textContent = m.note;
      fig.querySelector('button').setAttribute('aria-label', `Download the ${m.name.toLowerCase()} as a PNG`);
      fig.querySelector('button').addEventListener('click', () => saving(async () => {
        remember();
        const file = mockup(m.key, mockupArgs(cur.svg)), name = `${stem()}-${m.key}.png`;
        const [, , vw, vh] = file.match(/viewBox="([^"]+)"/)[1].split(/\s+/).map(Number);
        const canvas = await rasterize(file, Math.round(vw * 16), Math.round(vh * 16));
        download(await new Promise((r) => canvas.toBlob(r, 'image/png')), name);
        toast(`${m.name} downloaded.`);
      }));
      ui.mockups.append(fig);
    }
    const art = fig.querySelector('.qr-mockup__art');
    art.innerHTML = svg;
    art.setAttribute('aria-label', `${m.name}: the code for ${cur.code.text}`);
  }
}

// ---------------------------------------------------------------------------------------------
// ScanLab: 120 damaged pictures of the label (core/scanlab.js), read by ZXing and jsQR in a worker of its
// own. Results belong to one label; any change to it clears them.

const LAB_PX = 6;                                // pixels a module in the pictures ScanLab damages
const LAB_INTRO = ui.labMeta.textContent;
let labWorkerOf = null, labSeq = 0, labFor = 0, labResult = null;
// The worker, with the reader's binary sent before anything else it is asked.
async function labWorker() {
  if (!labWorkerOf) {
    const w = new Worker(URL.createObjectURL(new Blob([SCANLAB_SOURCE], { type: 'text/javascript' })));
    w.onmessage = (e) => onLab(e.data);
    const wasm = await readerBytes();
    w.postMessage({ type: 'wasm', wasm }, [wasm]);
    labWorkerOf = w;
  }
  return labWorkerOf;
}
function labFailed() {
  labBusy = false;
  syncSearchPause();
  ui.labProgress.hidden = true;
  ui.labRun.disabled = false;
  ui.labMeta.textContent = 'ScanLab could not run in this browser just now. Try again, or reload the page.';
}
function resetLab() {
  if (labWorkerOf && labSeq) labWorkerOf.postMessage({ type: 'stop', id: labSeq });
  if (labBusy) { labBusy = false; syncSearchPause(); }
  labFor = 0; labResult = null; labSeq++;
  ui.labTable.hidden = true; ui.labProgress.hidden = true; ui.labRows.textContent = '';
  ui.labMeta.textContent = LAB_INTRO;
  ui.labReport.disabled = true;
}
const labChip = (n, of) => `st-chip st-chip--${n >= 0.75 * of ? 'ok' : n >= 0.5 * of ? 'warn' : 'bad'}`;
async function runLab() {
  if (!cur || !cur.code) return;
  resetLab();
  cur.engaged = true;
  labBusy = true;
  syncSearchPause();
  const id = labSeq, code = cur.code, svg = cur.svg, off = (cur.scene.offset || 0) + BORDER;
  labFor = seedOf(svg);
  ui.labRun.disabled = true;
  ui.labProgress.hidden = false;
  ui.labProgress.firstElementChild.style.setProperty('--value', '0%');
  ui.labMeta.textContent = 'ScanLab: drawing the damaged pictures and reading them.';
  let canvas;
  try { canvas = await rasterize(svg, cur.W * LAB_PX, cur.H * LAB_PX); } catch { labFailed(); return; }
  if (id !== labSeq) return;
  const px = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
  const g = new Uint8ClampedArray(canvas.width * canvas.height);
  for (let i = 0; i < g.length; i++) g[i] = Math.floor((2126 * px[4 * i] + 7152 * px[4 * i + 1] + 722 * px[4 * i + 2] + 5000) / 10000);
  let lw;
  try { lw = await labWorker(); } catch { labFailed(); return; }
  if (id !== labSeq) return;
  lw.postMessage({ type: 'run', id, pic: { g, w: canvas.width, h: canvas.height }, px: LAB_PX,
    area: { x: off * LAB_PX, y: off * LAB_PX, size: code.size * LAB_PX }, expected: code.text, invert: inverted(), codeKey: codeId(code), trials: TRIALS }, [g.buffer]);
}
function onLab(m) {
  if (m.id !== labSeq) return;
  if (m.type === 'progress') {
    const pct = Math.round((100 * m.done) / m.total);
    ui.labProgress.firstElementChild.style.setProperty('--value', `${pct}%`);
    ui.labProgress.setAttribute('aria-valuenow', String(pct));
    return;
  }
  if (m.type !== 'result') return;
  labBusy = false;
  syncSearchPause();
  labResult = { tally: m.tally, examples: m.examples, code: cur.code };
  ui.labProgress.hidden = true;
  ui.labRows.textContent = '';
  let z = 0, j = 0, all = 0, weakest = null;
  for (const d of DAMAGE) {
    const t = m.tally[d.key];
    z += t.zxing; j += t.jsqr; all += t.trials;
    if (!weakest || t.zxing < m.tally[weakest.key].zxing) weakest = d;
    const tr = document.createElement('tr');
    const seen = document.createElement('td');
    const ex = m.examples[d.key];
    if (ex) {
      const c = document.createElement('canvas'); c.width = ex.w; c.height = ex.h;
      const id = c.getContext('2d').createImageData(ex.w, ex.h);
      for (let i = 0; i < ex.g.length; i++) { id.data[4 * i] = id.data[4 * i + 1] = id.data[4 * i + 2] = ex.g[i]; id.data[4 * i + 3] = 255; }
      c.getContext('2d').putImageData(id, 0, 0);
      const img = document.createElement('img'); img.className = 'qr-seen'; img.src = c.toDataURL('image/png'); img.alt = `One picture with ${d.name.toLowerCase()}`;
      seen.append(img);
    }
    const name = document.createElement('td');
    name.innerHTML = '<span></span><br><span class="st-sub"></span>';
    name.firstChild.textContent = d.name; name.lastChild.textContent = d.how;
    const cell = (n) => { const td = document.createElement('td'); const ch = document.createElement('span'); ch.className = labChip(n, t.trials); ch.textContent = `${n} of ${t.trials}`; td.append(ch); return td; };
    tr.append(seen, name, cell(t.zxing), cell(t.jsqr));
    ui.labRows.append(tr);
  }
  ui.labTable.hidden = false;
  const strong = DAMAGE.every((d) => m.tally[d.key].zxing >= 0.75 * m.tally[d.key].trials);
  const jWeak = DAMAGE.filter((d) => m.tally[d.key].jsqr < 0.5 * m.tally[d.key].trials).map((d) => d.name.toLowerCase());
  ui.labMeta.textContent = `ScanLab: ${z} of ${all} damaged pictures read by ZXing, ${j} by jsQR. `
    + (strong ? 'ZXing reads through every kind of damage' : `${weakest.name} is where ZXing struggles most${ecl() === 'L' ? '; Sturdy (level M) under More options holds up better' : ''}`)
    + (jWeak.length ? `; jsQR, a simpler reader, struggles with ${jWeak.join(' and ')}.` : '.');
  ui.labRun.disabled = false;
  ui.labReport.disabled = false;
}
ui.labRun.addEventListener('click', runLab);

// The quality report: the scan test, ScanLab and the link check as a test record, printed by the browser.
const OPENS = { wifi: 'Joins a Wi-Fi network', phone: 'Calls a number', email: 'Starts an email', sms: 'Starts a text message', location: 'Opens a place on a map', contact: 'Saves a contact card' };
function reportData() {
  const code = cur.code, scan = cur.scan, lab = labResult, opened = readPayload(code.text);
  const words = picKind() === 'words' || picKind() === 'markwords' ? ui.words.value.trim() : '';
  const picture = { words: words ? `the words "${words}"` : 'no picture (a plain code)', own: 'a logo of its own', photo: `a photo (${photoLook()})` }[picKind()] || 'a picture';
  const lab6 = DAMAGE.map((d, i) => {
    const t = lab.tally[d.key];
    return { step: `2.${i + 1}`, what: `${t.trials} pictures: ${d.name.toLowerCase()}`, how: d.how, expected: `ZXing reads at least ${Math.ceil(0.75 * t.trials)}`,
      seen: `ZXing ${t.zxing} of ${t.trials}, jsQR ${t.jsqr} of ${t.trials}`, result: t.zxing >= 0.75 * t.trials ? 'pass' : 'fail', by: 'ScanLab' };
  });
  const checked = opened.kind === 'link' ? checkLink(code.text).issues.filter((i) => i.level !== 'info') : null;
  return {
    label: 'QR code quality report',
    title: opened.kind === 'link' ? code.text.replace(/^https?:\/\//, '') : opened.kind === 'wifi' ? `Wi-Fi network ${opened.fields.ssid}` : payloadName(code.text),
    ref: [codeId(code), `${code.size} × ${code.size} modules`, new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })],
    meta: [
      ['Opens', opened.kind === 'link' ? code.text : OPENS[opened.kind]],
      ['Code', `Level ${code.ecl}, mask ${code.mask}, variant ${code.variant}, engine ${state.engine}`],
      ['Look', `${picture}, ${state.style}${state.bg === 'white' ? '' : `, ${state.bg}`}${state.one ? ', one colour' : ''}${state.frame === 'band' ? ', with a band' : ''}`],
      ['Smallest print', `${mm(smallestMm())} mm wide`],
    ],
    rows: [
      ...CONDITIONS.map((c, i) => {
        const r = scan.results[c.key];
        return { step: `1.${i + 1}`, what: c.name, how: c.how, expected: 'Reads as what the code holds', seen: r.ok ? 'Read' : r.text ? 'Read something else' : 'Read nothing', result: r.ok ? 'pass' : 'fail', by: 'ZXing' };
      }),
      ...lab6,
      checked ? { step: '3.1', what: 'The link read for problems', how: 'addresses inside a network, sign-in links, files, debris', expected: 'It opens for whoever scans it',
        seen: checked.length ? checked.map((i) => i.title).join('; ') : 'Nothing found', result: checked.some((i) => i.level === 'bad') ? 'fail' : 'pass', by: 'Link doctor' }
        : { step: '3.1', what: 'The link read for problems', how: '', expected: 'It opens for whoever scans it', seen: 'Not a web address', result: 'not-run', by: '' },
    ],
    codeSVG: cur.svg,
    caption: `The code as tested, with its margin${state.frame === 'band' ? ' and band' : ''}. Camera conditions are simulated and read by ZXing; ScanLab's pictures come from a fixed sequence, so the same code always gets the same trials. Rates compare codes and settings; they are not a certificate.`,
    foot: ['Tessera', codeId(code), gen ? `Build ${gen.content.replace(/^tessera /, '')}` : ''],
  };
}
ui.labReport.addEventListener('click', async () => {
  if (!cur || !cur.code || !cur.scan || !labResult) return;
  await printReport(reportHTML(reportData()));
});

// ---------------------------------------------------------------------------------------------
// Looking inside: the solve replayed.

const grid = () => ({ n: cur.code.size, border: BORDER + (cur.scene.offset || 0), W: cur.W, H: cur.H });
function layer(cls) {
  let c = ui.art.querySelector(`:scope > canvas.${cls}`);
  if (!c) { c = document.createElement('canvas'); c.className = cls; c.setAttribute('aria-hidden', 'true'); ui.art.append(c); }
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  c.width = Math.round(ui.art.clientWidth * dpr); c.height = Math.round(ui.art.clientHeight * dpr);
  return c;
}

let solving = null, traceSeq = 0;
function stopSolve() {
  if (!solving) return;
  solving.stop && solving.stop();
  const c = ui.art.querySelector(':scope > canvas.qr-solve');
  if (c) c.remove();
  ui.watch.textContent = 'Watch it solve';
  ui.watch.insertAdjacentHTML('afterbegin', icon('history', { size: 18 }));
  if (cur && cur.code && !cur.busy) ui.variantLine.textContent = variantWords(cur.code);
  solving = null;
}
ui.watch.addEventListener('click', () => {
  if (solving) { stopSolve(); return; }
  if (!cur || !cur.code) return;
  const id = ++traceSeq;
  solving = { id, code: cur.code };
  ui.watch.textContent = 'Stop';
  ui.watch.insertAdjacentHTML('afterbegin', icon('close', { size: 18 }));
  const c = cur.code;
  worker.postMessage({ type: 'trace', id, text: c.text, version: c.version, variant: c.variant, mode: cur.mode, ecl: c.ecl, picture: pictureSpec(), engine: state.engine });
});
function onTraced(m) {
  if (!solving || m.id !== solving.id || !cur || cur.code !== solving.code) return;
  if (m.error || !m.trace) { stopSolve(); toast('The solve could not be replayed.'); return; }
  const c = cur.code, L = layout(c.version, ECL[c.ecl]);
  const look = lookNow();
  const play = playSolve(layer('qr-solve'), { ...grid(), isFn: L.isFn, fixed: m.trace.fixed, promised: m.trace.promised, modules: c.modules, dark: c.dark, cls: c.cls,
    look: { paper: look.paper, ink: look.ink, colors: look.colors } }, {
    reduced: reducedMotion(),
    onPhase: (words) => { ui.variantLine.textContent = words; },
  });
  solving.stop = play.stop;
  play.done.then((finished) => { if (finished && solving && solving.id === m.id) stopSolve(); });
}

// ---------------------------------------------------------------------------------------------
// Recipes: everything that makes the code on screen, as the page's address (#tessera=1&link=...). Opening
// it, or pasting it into the link field of any copy of this page, makes the same code again. Only text
// that starts so, or an address whose # part does, is a recipe: a link of its own never is.

let recipeNote = null;                         // said once, with the code a recipe asked for
const recipePart = (text) => {
  const t = String(text || '').trim();
  if (t.startsWith('tessera=1&')) return t;
  const at = t.indexOf('#tessera=1&');
  return at >= 0 && !/\s/.test(t) ? t.slice(at + 1) : null;
};
const isRecipe = (text) => { const r = recipePart(text); return !!r && new URLSearchParams(r).has('link'); };
function recipeOf() {
  if (!cur || !cur.code) return '';
  const p = new URLSearchParams();
  const kind = picKind();
  p.set('tessera', '1');
  p.set('ev', String(state.engine));
  p.set('link', cur.text);
  p.set('pic', kind);
  if (kind === 'words' || kind === 'markwords') { p.set('words', ui.words.value); p.set('wc', radio('wordColour')); }
  if (kind === 'own' || kind === 'cobrand' || kind === 'photo' || kind === 'words') p.set('ink', radio('ink'));
  if (kind === 'photo') p.set('pl', photoLook());
  if (kind === 'photo' && !isPlain(framing)) p.set('fr', framingText(framing));
  if (kind === 'photo' && (screened() || cur.safe || cur.tintsAnyway)) p.set('tints', cur.safe ? 'off' : cur.tintsAnyway ? 'on' : 'dots');
  p.set('d', state.density === 'auto' ? 'auto' : String(state.density));
  // the best of the first twelve says so; any other code (shuffled, chosen, a fall-back) by its number
  p.set('v', state.variant === 'best' && state.pool === FIRST_POOL && !cur.fallback && !cur.adopted && !cur.kept ? 'best' : String(cur.code.variant));
  p.set('s', state.style);
  if (state.bg !== 'white') p.set('bg', state.bg);
  if (state.one) p.set('o', '1');
  p.set('solid', solidOn() ? '1' : '0');
  if (state.frame === 'band') { p.set('f', 'band'); p.set('cap', ui.caption.value); }
  if (state.printMm !== 'min') p.set('w', String(state.printMm));
  if (ecl() !== 'L') p.set('ecl', ecl());
  if (mode() !== 'exact') p.set('mode', mode());
  const alive = live.on ? live : cur.live;                        // (cur.live: asked for by the recipe, about to be)
  if (alive) p.set('live', alive.motion + (alive.flowsOn ? '-on' : ''));
  return p.toString();
}
let written = '';                                // the recipe of the code on screen (in the address, or about to be)
function keepRecipe() {
  if (cur && holdsSecret(cur.text)) {                             // a Wi-Fi password stays in the code only
    written = '';
    if (location.hash) try { history.replaceState(null, '', location.pathname + location.search); } catch { /* fine */ }
    return;
  }
  const r = recipeOf(), first = firstWrite, back = fromHistory;
  firstWrite = fromHistory = false;
  if (!r) return;
  // the recipe on screen, whoever wrote the address: Back or Forward to any other is applied
  const same = location.hash.slice(1) === r;
  written = r;
  if (same) return;
  // each settled change is a step Back undoes (changes within a moment of each other, typing say, are
  // one step); the first code, and a code that Back or Forward brought, only take the address
  const now = performance.now(), push = !first && !back && now - pushedAt > PUSH_GAP;
  try {
    if (push) { history.pushState(null, '', '#' + r); pushedAt = now; } else history.replaceState(null, '', '#' + r);
  } catch { /* a page that cannot change its address keeps working */ }
}
const PUSH_GAP = 1500;
let firstWrite = true, fromHistory = false, pushedAt = -Infinity;
// A recipe put into the address of an open page (typed, pasted, a link followed, Back or Forward) is used at once.
addEventListener('hashchange', () => { if (location.hash.slice(1) !== written && isRecipe(location.hash)) { fromHistory = true; applyRecipe(location.hash); } });
// Returns true if text held a recipe, now on the form and asked for.
function applyRecipe(text) {
  if (!isRecipe(text)) return false;
  const p = new URLSearchParams(recipePart(text));
  if (!p.get('link')) return false;
  // the engine that made it (recipes from before engines were numbered are engine 1)
  const ev = Number(p.get('ev')) || 1;
  state.engine = Math.min(ev, ENGINE);
  recipeNote = ev > ENGINE ? ['warn', 'This recipe comes from a newer version of this page',
    `It was made by engine ${ev}; this page has engine ${ENGINE}, so the code may differ. Ask for the latest file.`]
    : ev < ENGINE ? ['info', `Made as the recipe asks, with engine ${ev}`,
      `This page's engine ${ENGINE} sets words and images more legibly, which can change the code. Redraw with it only if the code has not gone out yet.`,
      { label: `Redraw with engine ${ENGINE}`, run: () => { state.engine = ENGINE; recipeNote = null; setBanner(null); request(); } }] : null;
  const set = (name, value) => { const el = document.querySelector(`input[name="${name}"][value="${CSS.escape(String(value))}"]`); if (el) { el.checked = true; return true; } return false; };
  const opened = readPayload(p.get('link'));
  ui.kind.value = opened.kind;
  syncKind();
  if (opened.kind === 'link') ui.link.value = p.get('link'); else fillFields(opened.kind, opened.fields);
  if (!set('pic', p.get('pic') || 'photo')) set('pic', 'photo');
  if (p.has('pl')) set('photoLook', p.get('pl'));
  framing = framingFrom(p.get('fr'));
  const tints = ['dots', 'off', 'on'].includes(p.get('tints')) ? p.get('tints') : null;
  state.tints = tints ? { key: null, as: tints } : null;
  state.asMade = !tints;
  const [motion, on] = String(p.get('live') || '').split('-');
  state.live = MOTIONS[motion] ? { motion, flowsOn: on === 'on' } : null;
  state.dots = $('dotsOn').checked = tints !== 'off' && tints !== 'on';
  if (p.has('words')) ui.words.value = p.get('words').slice(0, 40);
  if (p.has('wc')) set('wordColour', p.get('wc'));
  if (p.has('ink')) set('ink', p.get('ink'));
  const d = p.get('d');
  state.density = d && /^\d{1,2}$/.test(d) && Number(d) >= 1 && Number(d) <= 40 ? Number(d) : 'auto';
  ui.sizeSel.value = String(state.density);
  if (ui.sizeSel.value !== String(state.density)) ui.sizeSel.value = 'auto';
  const v = p.get('v');
  state.pool = FIRST_POOL;
  state.deep = null;
  state.variant = v && /^\d{1,9}$/.test(v) ? Number(v) : 'best';
  ui.variantNo.value = state.variant === 'best' ? '' : String(state.variant);
  if (state.variant === 'best') delete ui.variantNo.dataset.typed; else ui.variantNo.dataset.typed = String(state.variant);
  const st = p.get('s');
  if (STYLE_NOTES[st]) { state.style = st; set('style', st); ui.styleNote.textContent = STYLE_NOTES[st]; }
  // n=1 (before backgrounds had names) was the code turned over: Inverted
  state.bg = ['midnight', 'inverted'].includes(p.get('bg')) ? p.get('bg') : p.get('n') === '1' ? 'inverted' : 'white';
  set('bg', state.bg);
  state.one = p.get('o') === '1';
  if (p.has('solid')) state.solid[radio('pic')] = p.get('solid') === '1';
  state.frame = p.get('f') === 'band' ? 'band' : 'none';
  set('frame', state.frame);
  ui.captionBox.hidden = state.frame !== 'band';
  if (p.has('cap')) ui.caption.value = p.get('cap').slice(0, 40);
  const w = Number(p.get('w'));
  state.printMm = w > 0 && w <= 1000 ? w : 'min';
  set('ecl', p.get('ecl') === 'M' ? 'M' : 'L');
  set('mode', p.get('mode') === 'strict' ? 'strict' : 'exact');
  syncPicture();
  return true;
}
ui.copyRecipe.addEventListener('click', async () => {
  if (!cur || !cur.code) return;
  if (holdsSecret(cur.text)) { toast('This code holds a Wi-Fi password, so its recipe is not copied.'); return; }
  remember();
  const r = '#' + recipeOf();
  const text = /^https?:$/.test(location.protocol) ? location.href.split('#')[0] + r : r;
  try {
    await navigator.clipboard.writeText(text);
    toast(/^https?:$/.test(location.protocol) ? 'Recipe copied: a link that opens this code.' : 'Recipe copied. Paste it into the link field of any copy of this page to make this code.');
  } catch {
    toast('This browser did not allow copying. The recipe is in the address bar.');
  }
});

// Recent codes: the last eight downloaded or copied, kept in this browser (localStorage) only.
const RECENT_KEY = 'tessera-recent', RECENT_MAX = 8;
function recentList() {
  try { const l = JSON.parse(localStorage.getItem(RECENT_KEY)); return Array.isArray(l) ? l.filter((e) => e && isRecipe(e.recipe || '')) : []; } catch { return []; }
}
// A tile's label, short enough for the tile: the words drawn, else the link's last part, else its host.
// The whole link is the tile's tooltip.
function labelOf() {
  const words = picKind() === 'words' || picKind() === 'markwords' ? ui.words.value.trim() : '';
  const named = payloadName(cur.text);
  if (named && !words) return named.slice(0, 24);
  let host = '', last = '';
  try { const u = new URL(cur.text); host = u.hostname.replace(/^www\./, ''); last = u.pathname.split('/').filter(Boolean).pop() || ''; } catch { host = cur.text; }
  return (words || last || host).slice(0, 24);
}
async function remember() {
  if (cur) cur.engaged = true;                                    // this code is in use: the background search only offers
  if (!cur || !cur.code || holdsSecret(cur.text)) return;
  const recipe = recipeOf(), label = labelOf();
  const h = Math.round((96 * cur.H) / cur.W);
  const thumb = (await rasterize(cur.svg, 96, h)).toDataURL('image/png');
  const list = [{ recipe, label, link: cur.text, thumb }, ...recentList().filter((e) => e.recipe !== recipe)].slice(0, RECENT_MAX);
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(list)); } catch { /* full or refused: the list stays as it was */ }
  drawRecent();
}
function drawRecent() {
  const list = recentList();
  ui.recentBox.hidden = !list.length;
  ui.recent.textContent = '';
  for (const e of list) {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('role', 'listitem');
    b.title = `Make this code again: ${e.link || e.label}`;
    const img = document.createElement('img'); img.alt = ''; img.src = /^data:image\/png;base64,/.test(e.thumb) ? e.thumb : '';
    const span = document.createElement('span');
    showBreakable(span, String(e.label).slice(0, 24));             // breaks only at its punctuation
    b.append(img, span);
    b.addEventListener('click', () => applyRecipe(e.recipe));
    ui.recent.append(b);
  }
}
ui.recentClear.addEventListener('click', () => { try { localStorage.removeItem(RECENT_KEY); } catch { /* nothing kept */ } drawRecent(); });

// ---------------------------------------------------------------------------------------------
// Scan with camera: the code it finds is outlined, like a scanner's.

let stopCamera = null;
if (cameraAvailable()) ui.scanCam.hidden = false;
function outline(corners) {
  const v = ui.camVideo, cv = ui.camMarks;
  cv.width = v.clientWidth; cv.height = v.clientHeight;
  const ctx = cv.getContext('2d');
  ctx.clearRect(0, 0, cv.width, cv.height);
  if (!corners || !v.videoWidth) return;
  const k = Math.min(cv.width / v.videoWidth, cv.height / v.videoHeight);
  const ox = (cv.width - v.videoWidth * k) / 2, oy = (cv.height - v.videoHeight * k) / 2;
  ctx.strokeStyle = '#0094D4';                                   // the press's cyan: it read
  ctx.lineWidth = 3;
  ctx.lineJoin = 'miter';
  ctx.beginPath();
  corners.forEach((p, i) => (i ? ctx.lineTo : ctx.moveTo).call(ctx, ox + p.x * k, oy + p.y * k));
  ctx.closePath();
  ctx.stroke();
}
ui.scanCam.addEventListener('click', () => {
  if (cur) cur.engaged = true;
  ui.camRead.textContent = '';
  ui.camChip.className = 'st-chip st-chip--info';
  ui.camChip.textContent = 'Starting the camera';
  outline(null);
  openDialog('#camDialog');
  let clearTimer = 0;
  stopCamera = cameraScan(ui.camVideo, {
    invert: inverted(),
    onStatus(s) {
      if (s === 'looking') { ui.camChip.className = 'st-chip st-chip--info'; ui.camChip.textContent = 'Looking for a code'; }
      if (s === 'refused') { ui.camChip.className = 'st-chip st-chip--bad'; ui.camChip.textContent = 'No camera'; ui.camRead.textContent = 'The browser did not give the page a camera. Allow it, or check the code with a phone.'; }
    },
    onRead(text, corners) {
      const ok = cur && cur.code && text === cur.code.text;
      ui.camChip.className = 'st-chip ' + (ok ? 'st-chip--ok' : 'st-chip--warn');
      ui.camChip.textContent = ok ? 'Read as the link' : 'Read a different code';
      showBreakable(ui.camRead, text);
      outline(corners);
      clearTimeout(clearTimer);
      clearTimer = setTimeout(() => outline(null), 700);
    },
  });
});
ui.camDialog.addEventListener('close', () => { if (stopCamera) { stopCamera(); stopCamera = null; } outline(null); });
$('camClose').addEventListener('click', () => closeDialog('#camDialog'));

// Many codes at once, with this page's style, colours and frame.
initBatch({
  newWorker: () => new Worker(WORKER_URL),
  prime: (w) => {
    if (photo.pixels) w.postMessage({ type: 'photo', id: 0, pixels: photo.pixels });
    if (own.pixels) w.postMessage({ type: 'picture', id: 0, pixels: own.pixels, ink: inkColour(), paper: MARK_LOOK.paper });
  },
  pictureSpec,
  settings: () => ({
    style: state.style, bg: state.bg, one: state.one, solid: (kind) => !!state.solid[kind], dots: state.dots,
    frame: state.frame, caption: ui.caption.value, printMm: state.printMm, ecl: ecl(), mode: mode(), engine: ENGINE,
    textColor: WORD_COLOURS[radio('wordColour')], ink: inkColour(),
  }),
  styleLook: (look) => { const l = inverted() ? midnight(look) : look; return state.one ? oneColour(l) : l; },
  // a batch code's scene: molten ones in the scene worker, as the page's own
  buildScene: async (code, look, opts, frame) => {
    const sc = OFF_PAGE.has(opts.style) ? await offPage(code, look, opts, frame) : null;
    if (sc) return sc;
    return drawLabel({ code, look, opts, frame });
  },
  labelOfCode, makeFile,
  download, toast,
});

// A reload can restore the form's choices: start from what the form shows.
syncKind();
state.style = radio('style');
ui.styleNote.textContent = STYLE_NOTES[state.style];
state.frame = radio('frame');
ui.captionBox.hidden = state.frame !== 'band';
if (ui.sizeSel.value !== 'auto') state.density = Number(ui.sizeSel.value);
if (/^\d{1,9}$/.test(ui.variantNo.value.trim())) { state.variant = Number(ui.variantNo.value.trim()); ui.variantNo.dataset.typed = ui.variantNo.value.trim(); }
drawRecent();
clearGallery({ quiet: true });                    // the page's twelve places, made live (the same size: nothing moves)
syncSearchPause();                                // opened in a background tab: the worker waits until it is seen
syncWordsCount();
if (!applyRecipe(location.hash)) syncPicture();   // a recipe in the address, else the form; draws the first code
