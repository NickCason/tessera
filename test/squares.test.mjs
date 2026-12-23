// Squares of several colours side by side (core/render.js, tiled): each cell in its own colour and no other, and no
// paper to show through where two colours meet.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scene } from '../src/core/render.js';
import { encodeVariant } from '../src/core/code.js';
import { photoPicture } from '../src/core/photo.js';

const S = 192, data = new Uint8ClampedArray(S * S * 4);
for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const u = x / S, v = y / S, d = (u - 0.5) ** 2 + (v - 0.5) ** 2; data.set(d < 0.1 ? [40 + 90 * u, 50 + 40 * v, 150 - 90 * u, 255] : [250 - 60 * u, 230 - 40 * v, 190 + 50 * u, 255], 4 * (y * S + x)); }
const pic = photoPicture({ data, width: S, height: S }, { look: 'poster' }), code = encodeVariant('https://example.com/squares', 16, 0, { picture: pic }), n = code.size;
const sc = scene(code, code.cls, pic.look, { border: 4, style: 'squares' });
const K = 20, N = sc.W * K;                       // a fine grid: 20 cells a module
const finder = (r, c) => (r < 8 && c < 8) || (r < 8 && c >= n - 8) || (r >= n - 8 && c < 8);
const want = (r, c) => { const p = r * n + c, k = code.cls[p]; return code.modules[p] ? pic.look.colors[k] || pic.look.ink : pic.look.light[k]; };
const top = new Array(N * N).fill(sc.paper), under = new Map();   // what is seen in each cell; and every colour that covers it
for (const l of sc.layers) if (l.role !== 'finder') for (const s of l.shapes) for (let y = Math.round(s.y * K); y < Math.round((s.y + s.h) * K); y++) for (let x = Math.round(s.x * K); x < Math.round((s.x + s.w) * K); x++) {
  const i = y * N + x; top[i] = l.fill;
  if (!under.has(i)) under.set(i, new Set());
  under.get(i).add(l.role + l.fill);
}

test('squares: every module is seen in its own colour, to its very edges', () => {
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    if (finder(r, c)) continue;
    const w = want(r, c);
    for (const [dy, dx] of [[0, 0], [0, K - 1], [K - 1, 0], [K - 1, K - 1], [K / 2, K / 2], [0, K / 2], [K / 2, K - 1]]) assert.equal(top[((r + 4) * K + dy) * N + (c + 4) * K + dx], w, `module ${r}, ${c}`);
  }
});

test('squares: where two dark colours meet, or two tints, one of them lies under both sides of the join', () => {
  let joins = 0;
  for (let r = 0; r < n - 1; r++) for (let c = 0; c < n - 1; c++) for (const [r2, c2] of [[r + 1, c], [r, c + 1]]) {
    if (finder(r, c) || finder(r2, c2) || code.modules[r * n + c] !== code.modules[r2 * n + c2] || want(r, c) === want(r2, c2)) continue;
    joins++;
    const y = Math.round(((r + r2) / 2 + 4.5) * K), x = Math.round(((c + c2) / 2 + 4.5) * K), side = (d) => under.get(r2 > r ? (y + d) * N + x : y * N + x + d);
    const a = side(-3), b = side(2);
    assert.ok([...a].some((f) => b.has(f)), `the join at ${r}, ${c} to ${r2}, ${c2}`);
  }
  assert.ok(joins > 500, `${joins} joins`);
});
