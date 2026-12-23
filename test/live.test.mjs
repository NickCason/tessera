// The living code's arithmetic (core/live.js): the motions, and who goes where between two codes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MOTIONS, shift, origin, warp, warpBase, flowOf, drops, ITEM } from '../src/core/live.js';
import { encodeVariant } from '../src/core/code.js';
import { photoPicture } from '../src/core/photo.js';

const LINK = 'https://nickcason.github.io/tessera/', S = 192, NAMES = Object.keys(MOTIONS);
// a face of sorts: a pale disc with two dark eyes, on a dark ground shaded across
const px = (() => {
  const data = new Uint8ClampedArray(S * S * 4);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S - 0.5, v = y / S - 0.5, eye = Math.min((u - 0.12) ** 2, (u + 0.12) ** 2) + (v + 0.05) ** 2 < 0.004, face = u * u + v * v < 0.11;
    data.set(eye ? [40, 30, 60, 255] : face ? [235, 200, 170, 255] : [50 + 60 * (u + 0.5), 80, 120 - 50 * (v + 0.5), 255], 4 * (y * S + x));
  }
  return { data, width: S, height: S };
})();
const grid = (step, f) => { for (let y = step / 2; y < 1; y += step) for (let x = step / 2; x < 1; x += step) f(x, y); };

test('the motions: each comes round, keeps the edge still, never folds the picture, and can be undone', () => {
  for (const m of NAMES) for (const t of [0, 0.13, 0.5, 0.8]) {
    grid(0.05, (x, y) => {
      const [dx, dy] = shift(m, x, y, t), [ex, ey] = shift(m, x, y, t + 1);
      assert.ok(Math.abs(dx - ex) < 1e-9 && Math.abs(dy - ey) < 1e-9, `${m} comes round`);
      const h = 1e-5, a = shift(m, x + h, y, t), b = shift(m, x, y + h, t);
      const stretch = (1 + (a[0] - dx) / h) * (1 + (b[1] - dy) / h) - ((b[0] - dx) / h) * ((a[1] - dy) / h);
      assert.ok(stretch > 0.25, `${m} at ${x}, ${y}: ${stretch}`);
      const [ox, oy] = origin(m, x, y, t), [qx, qy] = shift(m, ox, oy, t);
      assert.ok(Math.hypot(ox + qx - x, oy + qy - y) < 0.004, `${m} undone`);
    });
    for (const e of [0, 0.3, 0.7, 1]) for (const [x, y] of [[0, e], [1, e], [e, 0], [e, 1]]) assert.ok(Math.hypot(...shift(m, x, y, t)) < 1e-9, `${m} at the edge`);
  }
});

test('the flow carries each stop\'s picture onto the next, round the whole loop, and in from rest', () => {
  const n = 65, L = 12;
  for (const m of NAMES) for (const k of [null, 0, 5, L - 1]) {
    const t0 = k === null ? null : k / L, t1 = k === null ? 0 : (k + 1) / L, F = flowOf(m, n, t0, t1);
    for (let r = 3; r < n; r += 7) for (let c = 3; c < n; c += 7) {
      const x = (c + 0.5) / n, y = (r + 0.5) / n, p = 2 * (r * n + c), before = t0 === null ? [x, y] : origin(m, x, y, t0), after = origin(m, x + F[p] / n, y + F[p + 1] / n, t1);
      assert.ok(Math.hypot(before[0] - after[0], before[1] - after[1]) * n < 0.35, `${m}, move ${k}: the same point of the picture`);
    }
  }
});

test('the moving picture: still is the picture itself; another motion keeps its colours and its edge', () => {
  assert.equal(warp(px, 'still', 0.4).data, px.data);
  const w = warp(px, 'swirl', 0.25);
  assert.notDeepEqual(w.data, px.data);
  assert.deepEqual([...w.data.slice(0, 8)], [...px.data.slice(0, 8)]);
  const base = photoPicture(px, { look: 'graphic' }).baseFor(65), b = warpBase(base, 'sway', 0.3);
  assert.ok(b.dark.some((v, i) => v !== base.dark[i]) && b.prio.length === base.prio.length);
  assert.equal(warpBase(base, 'still', 0.3), base);
});

test('the drops: exactly one code as they leave and the other as they land, each module once, none sent far', () => {
  const pic = photoPicture(px, { look: 'poster' }), n = 81, at = (k) => encodeVariant(LINK, 16, 0, { picture: photoPicture(warp(px, 'sway', k / 12), { look: 'poster', palette: pic.palette }) });
  const A = at(2), B = at(3), F = flowOf('sway', n, 2 / 12, 3 / 12), skip = Uint8Array.from({ length: n * n }, (_, p) => { const c = p % n, r = (p - c) / n; return (r < 7 && c < 7) || (r < 7 && c >= n - 7) || (r >= n - 7 && c < 7) ? 1 : 0; });
  const D = drops(A, B, F, { n, fixed: A.isFn, skip }), left = new Uint8Array(n * n), landed = new Uint8Array(n * n);
  let travel = 0;
  for (let i = 0; i < D.length; i += ITEM) {
    const [x0, y0, x1, y1, s0, s1, k0, k1] = D.slice(i, i + ITEM);
    if (s0 === 1) { assert.ok(!left[y0 * n + x0]); left[y0 * n + x0] = 1; assert.equal(k0, A.cls[y0 * n + x0]); }
    if (s1 === 1) { assert.ok(!landed[y1 * n + x1]); landed[y1 * n + x1] = 1; assert.equal(k1, B.cls[y1 * n + x1]); }
    const p = Math.round(y0) * n + Math.round(x0);
    if (A.isFn[p]) assert.ok(x0 === x1 && y0 === y1, 'the structure stays');
    if (s0 && s1) { const far = Math.hypot(x1 - x0 - F[2 * p], y1 - y0 - F[2 * p + 1]); assert.ok(far <= 2.5 + 1e-6, `sent ${far} from where the picture carries it`); travel += x0 !== x1 || y0 !== y1; }
    assert.ok(s0 || s1);
  }
  for (let p = 0; p < n * n; p++) if (!skip[p]) { assert.equal(left[p], A.modules[p], `leaves ${p}`); assert.equal(landed[p], B.modules[p], `lands ${p}`); }
  assert.ok(travel > 300, `${travel} travel`);
  assert.deepEqual(drops(A, B, F, { n, fixed: A.isFn, skip }), D);
});
