// Drawing a living code (core/live.js) on the graphics chip, live on the page or frame by frame into a video.
//
// Every dark module is a drop: a soft round field, (1 - d²/R²)² within R, as in the Molten style. The drops'
// fields are added up; where the sum passes T it is liquid, in the drops' colours mixed by their shares, and
// where drops come near each other they run together. Behind them lie the photo's pale tints, carried by the
// picture's motion; under those, what stands still (the paper, a label's band); and over all, the finders.
import { tintOf } from '../core/render.js';

const R = 1.15, T = 0.6;                 // as Molten's (render.js), so a stop reads as a Molten code does

const DROPS_V = `#version 300 es
precision highp float;
layout(location=0) in vec2 corner;
layout(location=1) in vec4 ends;       // from x, y; to x, y
layout(location=2) in vec2 sizes;
layout(location=3) in vec4 speeds;     // the picture's own speed where it leaves and where it lands
layout(location=4) in vec4 c0;
layout(location=5) in vec4 c1;
uniform vec4 label;                    // width, height, the code's corner x, y, in modules
uniform float u, e, flow;
out vec2 d; out vec3 c;
void main() {
  float u2 = u * u, u3 = u2 * u;
  vec2 rest = mix(ends.xy, ends.zw, e);
  vec2 run = (2.0 * u3 - 3.0 * u2 + 1.0) * ends.xy + (u3 - 2.0 * u2 + u) * speeds.xy * flow + (3.0 * u2 - 2.0 * u3) * ends.zw + (u3 - u2) * speeds.zw * flow;
  vec2 at = flow > 0.0 ? run : rest;
  float r = ${R.toFixed(3)} * sqrt(mix(sizes.x, sizes.y, e));
  d = corner; c = mix(c0.rgb, c1.rgb, e);
  vec2 p = (at + 0.5 + label.zw + corner * r) / label.xy;
  gl_Position = vec4(p.x * 2.0 - 1.0, 1.0 - p.y * 2.0, 0.0, 1.0);
}`;
const DROPS_F = `#version 300 es
precision highp float;
in vec2 d; in vec3 c; out vec4 o;
void main() { float w = 1.0 - dot(d, d); if (w <= 0.0) discard; w *= w; o = vec4(c * w, w); }`;
const FULL_V = `#version 300 es
layout(location=0) in vec2 corner; out vec2 uv;
void main() { uv = corner * 0.5 + 0.5; gl_Position = vec4(corner, 0.0, 1.0); }`;
const FULL_F = `#version 300 es
precision highp float;
in vec2 uv; out vec4 o;
uniform sampler2D field, washA, washB, moved, under, over;
uniform vec4 label; uniform float n, u; uniform bool washed;
void main() {
  vec2 at = vec2(uv.x, 1.0 - uv.y), m = at * label.xy - label.zw;
  vec4 f = texture(field, uv);
  vec3 c = texture(under, at).rgb;
  if (washed && all(greaterThanEqual(m, vec2(0.0))) && all(lessThan(m, vec2(n)))) {
    vec2 F = texture(moved, m / n).xy;
    vec4 w = mix(texture(washA, (m - F * u) / n), texture(washB, (m + F * (1.0 - u)) / n), u);
    c = mix(c, w.rgb / max(w.a, 1e-3), smoothstep(0.42, 0.58, w.a));   // (a photo's tints lie everywhere; a shape's fill has an edge)
  }
  float a = max(fwidth(f.a), 1e-4);
  c = mix(c, f.rgb / max(f.a, 1e-4), smoothstep(${T.toFixed(2)} - a, ${T.toFixed(2)} + a, f.a));
  vec4 s = texture(over, at);
  o = vec4(mix(c, s.rgb, s.a), 1.0);
}`;

// Whether this browser can draw one (WebGL 2, with sums kept as half floats).
let can = null;
export function canLive() {
  if (can === null) {
    try {
      const gl = document.createElement('canvas').getContext('webgl2');   // (an OffscreenCanvas has none in Safari 16)
      can = !!gl && !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
      if (can) {                                                  // (and it can really be drawn into)
        gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
        const target = gl.getParameter(gl.TEXTURE_BINDING_2D);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, 1, 1, 0, gl.RGBA, gl.HALF_FLOAT, null);
        gl.bindFramebuffer(gl.FRAMEBUFFER, gl.createFramebuffer());
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target, 0);
        can = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      }
      if (gl) { const lose = gl.getExtension('WEBGL_lose_context'); if (lose) lose.loseContext(); }
    } catch { can = false; }
  }
  return can;
}

const smoother = (u) => u * u * u * (u * (u * 6 - 15) + 10);

// loop: { n, label: [W, H, x, y] (modules: the label's size, the code's corner in it), 
//   stops: [{ wash: Uint8Array n x n x 4 (clear where there is none) or null }], moves: [{ count, at: Float32Array x 10, inks: Uint8Array x 8,
//   flow: Float32Array n x n x 2 }], under(canvas), over(canvas): paint what stands still, flow: 0 (rests at each
//   stop) to 1 (never slows) }
// A move leads from its stop to the next, the last back to the first. intro, with rest (a stop): the move from the
// code at rest into the first stop, drawn for times from -1 to 0. of: how many moves there will be; add() takes the
// rest of them as they are made, and length says how many there are so far.
export function living(canvas, loop) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, preserveDrawingBuffer: true, powerPreference: 'low-power' });
  if (!gl) throw new Error('no WebGL 2');
  if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) throw new Error('no half-float targets');
  const program = (v, f) => {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(p));
    return { p, at: (name) => gl.getUniformLocation(p, name) };
  };
  const dropsP = program(DROPS_V, DROPS_F), fullP = program(FULL_V, FULL_F);
  const du = Object.fromEntries(['label', 'u', 'e', 'flow'].map((k) => [k, dropsP.at(k)])), fu = Object.fromEntries(['field', 'washA', 'washB', 'moved', 'under', 'over', 'label', 'n', 'u', 'washed'].map((k) => [k, fullP.at(k)]));
  const buffer = (data) => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); return b; };
  const quad = buffer(new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]));
  const texture = (filter) => {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    return t;
  };
  const fullVao = gl.createVertexArray();
  gl.bindVertexArray(fullVao); gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const n = loop.n;
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  const washOf = (s) => { if (!s.wash) return null; const t = texture(gl.LINEAR); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, n, n, 0, gl.RGBA, gl.UNSIGNED_BYTE, s.wash); return t; };
  const washes = loop.stops.map(washOf), restWash = loop.rest ? washOf(loop.rest) : null;
  const moveOf = (m) => {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    buffer(m.at);
    for (const [loc, size, off] of [[1, 4, 0], [2, 2, 16], [3, 4, 24]]) { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 40, off); gl.vertexAttribDivisor(loc, 1); }
    buffer(m.inks);
    for (const [loc, off] of [[4, 0], [5, 4]]) { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 4, gl.UNSIGNED_BYTE, true, 8, off); gl.vertexAttribDivisor(loc, 1); }
    // the picture's own motion over the move, a texel a module (half floats: they are smoothed between modules)
    const t = texture(gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG16F, n, n, 0, gl.RG, gl.FLOAT, m.flow);
    return { vao, count: m.count, moved: t };
  };
  const moves = loop.moves.map(moveOf), intro = loop.intro ? moveOf(loop.intro) : null, of = loop.of || moves.length;
  function add({ stop, move }) { if (stop) washes.push(washOf(stop)); if (move) moves.push(moveOf(move)); }
  const field = texture(gl.NEAREST), stills = [[texture(gl.LINEAR), loop.under], [texture(gl.LINEAR), loop.over]], fbo = gl.createFramebuffer(), top = document.createElement('canvas');
  let w = 0, h = 0;
  function size(width, height) {
    if (width === w && height === h) return;
    w = canvas.width = width; h = canvas.height = height;
    gl.bindTexture(gl.TEXTURE_2D, field);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, field, 0);
    top.width = w; top.height = h;
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    for (const [t, paint] of stills) { paint(top); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, top); }
  }
  // one moment: at from 0 to the number of moves (its whole part the move, the rest how far along it), round and
  // round; from -1 to 0, the way in
  function draw(at) {
    if (gl.isContextLost()) return;
    const L = of, first = at < 0 && !!intro, k = first ? Math.max(0, 1 + at) : moves.length < L ? Math.min(at, moves.length - 1e-6) : ((at % L) + L) % L, i = first ? 0 : Math.min(L - 1, Math.max(0, Math.floor(k))), u = moves.length || first ? k - i : 1, m = first || !moves.length ? intro : moves[i], e = smoother(u), into = first || !moves.length;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    gl.useProgram(dropsP.p);
    gl.uniform4f(du.label, ...loop.label); gl.uniform1f(du.u, u); gl.uniform1f(du.e, e); gl.uniform1f(du.flow, flow);
    gl.bindVertexArray(m.vao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, m.count);
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, w, h);
    gl.useProgram(fullP.p);
    const wa = into ? restWash : washes[i], wb = washes[into ? 0 : (i + 1) % L];
    [field, wa, wb, m.moved, stills[0][0], stills[1][0]].forEach((t, k) => { gl.activeTexture(gl.TEXTURE0 + k); gl.bindTexture(gl.TEXTURE_2D, t || field); });
    ['field', 'washA', 'washB', 'moved', 'under', 'over'].forEach((k, j) => gl.uniform1i(fu[k], j));
    gl.uniform4f(fu.label, ...loop.label); gl.uniform1f(fu.n, n); gl.uniform1f(fu.u, flow ? u : e); gl.uniform1i(fu.washed, wa && wb ? 1 : 0);
    gl.bindVertexArray(fullVao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.activeTexture(gl.TEXTURE0);
  }
  // the picture last drawn, as RGBA rows from the top
  function pixels() {
    if (gl.isContextLost()) throw new Error('the graphics chip was taken away');
    const up = new Uint8Array(4 * w * h), down = new Uint8Array(4 * w * h), row = 4 * w;
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, up);
    for (let y = 0; y < h; y++) down.set(up.subarray((h - 1 - y) * row, (h - y) * row), y * row);
    return down;
  }
  let flow = loop.flow || 0;
  const pace = (f) => { flow = f; };
  function free() { const lose = gl.getExtension('WEBGL_lose_context'); if (lose) lose.loseContext(); }
  return { canvas, size, draw, add, pace, pixels, free, lost: () => gl.isContextLost(), get length() { return moves.length; }, of };
}

// What the solver worker sends (worker.js, live), made ready to draw in the look on the page: stop({ cls }) and
// move({ drops, flow }, F, G), F and G the flows whose speed a drop has as it leaves and as it lands (F null: it
// starts from rest). look: the colours; fixed: the code's own structure, which has no speed; solid: the picture's
// shapes filled with a pale tint of their colour (s.dark: where they are), as Solid shapes does at rest.
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
export function dresser({ n, look, fixed, solid = false }) {
  const ink = rgb(look.ink), paper = rgb(look.paper), dark = look.colors.map((c) => (c ? rgb(c) : ink)), pale = look.light ? look.light.map((c) => (c ? rgb(c) : paper)) : null;
  const fills = look.colors.map((c, k) => rgb(tintOf(k ? (look.tintBase && look.tintBase[k]) || c || look.ink : look.ink, look.paper)));
  const corner = (r, c) => (r < 8 && c < 8) || (r < 8 && c >= n - 8) || (r >= n - 8 && c < 8), near = (v) => Math.min(n - 1, Math.max(0, Math.round(v)));
  return {
    stop(s) {
      const shapes = !pale && solid && s.dark;
      if (!pale && !shapes) return { wash: null };
      const wash = new Uint8Array(4 * n * n), inside = (r, c) => (r >= 0 && r < n && c >= 0 && c < n && s.dark[r * n + c] ? 1 : 0);
      for (let p = 0; p < n * n; p++) {
        const c = p % n, r = (p - c) / n;
        if (pale) { const k = corner(r, c) ? paper : pale[s.cls[p]] || paper; wash.set([k[0], k[1], k[2], 255], 4 * p); continue; }
        // a shape's fill: its colour where it is, nothing (clear) elsewhere
        if (!corner(r, c) && s.dark[p] && inside(r - 1, c) + inside(r + 1, c) + inside(r, c - 1) + inside(r, c + 1) >= 2) wash.set([...(fills[s.cls[p]] || paper), 255], 4 * p);
      }
      return { wash };
    },
    move(m, F, G) {
      const D = m.drops, count = D.length / 8, at = new Float32Array(10 * count), inks = new Uint8Array(8 * count);
      for (let k = 0; k < count; k++) {
        const d = 8 * k, a = 10 * k, p = near(D[d + 1]) * n + near(D[d]), q = near(D[d + 3]) * n + near(D[d + 2]);
        for (let j = 0; j < 6; j++) at[a + j] = D[d + j];
        if (!(p === q && fixed[p])) {
          if (F) { at[a + 6] = F[2 * p]; at[a + 7] = F[2 * p + 1]; }
          at[a + 8] = G[2 * q]; at[a + 9] = G[2 * q + 1];
        }
        const c0 = dark[D[d + 6]] || ink, c1 = dark[D[d + 7]] || ink;
        inks.set([c0[0], c0[1], c0[2], 255, c1[0], c1[1], c1[2], 255], 8 * k);
      }
      return { count, at, inks, flow: m.flow };
    },
  };
}
