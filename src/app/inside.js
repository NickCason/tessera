// Looking inside a code: how it was solved.
//
// Watch it solve replays the solve on the code's own grid: first the modules the link fixes (its own
// bits), then the modules the solver chose for the picture, most important first, then everything that
// follows from those by the error correction's arithmetic.

const clamp = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const mix = (a, b, k) => { const x = hex(a), y = hex(b); return `rgb(${x.map((v, i) => Math.round(v + (y[i] - v) * k)).join(',')})`; };

// The module grid on a canvas that shows the whole label (W x H modules; the code at the top).
function grid(canvas, { n, border, W, H }) {
  const ctx = canvas.getContext('2d');
  const sx = canvas.width / W, sy = canvas.height / H;
  return { ctx, at: (p, inset = 0) => [(border + (p % n)) * sx + inset * sx, (border + Math.floor(p / n)) * sy + inset * sy, sx * (1 - 2 * inset), sy * (1 - 2 * inset)] };
}

// d: { n, border, W, H, isFn, fixed, promised, modules, dark, cls, look } (look: paper, ink, colors).
// onPhase(words) narrates. Resolves when done; stop() ends it early.
export function playSolve(canvas, d, { onPhase = () => {}, reduced = false } = {}) {
  const { ctx, at } = grid(canvas, d);
  const N = d.n * d.n, look = d.look;
  const state = new Uint8Array(N);              // 0 undecided, 1 function, 2 link, 3 picture, 4 the rest
  const fnList = [], restList = [];
  const taken = new Uint8Array(N);
  for (const p of d.fixed) taken[p] = 1;
  for (const p of d.promised) taken[p] = 1;
  for (let p = 0; p < N; p++) { if (d.isFn[p]) fnList.push(p); else if (!taken[p]) restList.push(p); }
  const pale = mix(look.ink, look.paper, 0.86), grey = mix(look.ink, look.paper, 0.55), faint = mix(look.ink, look.paper, 0.93);
  const colourOf = (p) => (d.cls[p] ? look.colors[d.cls[p]] : look.ink);
  function paint(p) {
    const s = state[p], dark = d.modules[p];
    const [x, y, w, h] = at(p);
    if (s === 0) { ctx.fillStyle = faint; ctx.fillRect(...at(p, 0.42)); return; }
    if (s === 1) { ctx.fillStyle = dark ? look.ink : look.paper; ctx.fillRect(x, y, w, h); return; }
    if (s === 2) {                               // the link's bits: ink, and an ink frame where light
      if (dark) { ctx.fillStyle = look.ink; ctx.fillRect(x, y, w, h); } else { ctx.fillStyle = pale; ctx.fillRect(x, y, w, h); }
      return;
    }
    if (s === 3) { ctx.fillStyle = dark ? colourOf(p) : look.paper; ctx.fillRect(x, y, w, h); return; }
    ctx.fillStyle = dark ? grey : look.paper; ctx.fillRect(x, y, w, h);
  }
  function frame() {
    ctx.fillStyle = look.paper;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    for (let p = 0; p < N; p++) paint(p);
  }
  const phases = [
    { list: fnList, s: 1, secs: 0.35, words: () => 'The finders, timing and format: the same in every code of this size' },
    { list: d.fixed, s: 2, secs: 0.8, words: () => `The link's own bits: ${d.fixed.length.toLocaleString('en')} modules it fixes` },
    { list: d.promised, s: 3, secs: 2.6, words: () => `The picture, most important module first: ${d.promised.length.toLocaleString('en')} chosen` },
    { list: restList, s: 4, secs: 0.7, words: () => `The rest follows from those, error correction included: ${restList.length.toLocaleString('en')}` },
  ];
  let stopped = false, raf = 0;
  const done = new Promise((resolve) => {
    let k = 0, i = 0, t0 = 0;
    const step = (now) => {
      if (stopped) { resolve(false); return; }
      if (!t0) { t0 = now; onPhase(phases[0].words()); }
      const ph = phases[k];
      const u = reduced ? 1 : clamp((now - t0) / 1000 / ph.secs);
      const upto = Math.floor(u * ph.list.length);
      for (; i < upto; i++) state[ph.list[i]] = ph.s;
      frame();
      if (u >= 1) {
        for (; i < ph.list.length; i++) state[ph.list[i]] = ph.s;
        k++; i = 0;
        if (k >= phases.length) { setTimeout(() => resolve(true), reduced ? 1600 : 900); return; }
        const pause = reduced ? 1400 : 250;
        setTimeout(() => { t0 = performance.now(); onPhase(phases[k].words()); raf = requestAnimationFrame(step); }, pause);
        return;
      }
      raf = requestAnimationFrame(step);
    };
    frame();
    raf = requestAnimationFrame(step);
  });
  return { done, stop: () => { stopped = true; cancelAnimationFrame(raf); } };
}
