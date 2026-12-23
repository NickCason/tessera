// Framing the photo: which square is taken, and how it is adjusted.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PLAIN, fitFraming, squareOf, levelsOf, adjust, isPlain, framingText, framingFrom } from '../src/core/framing.js';

test('a plain framing takes the middle square and changes nothing', () => {
  for (const [w, h] of [[4000, 3000], [3000, 4001], [512, 512], [701, 333]]) {
    const s = Math.min(w, h), q = squareOf(fitFraming(PLAIN, w, h), w, h);
    assert.deepEqual(q, { sx: (w - s) / 2, sy: (h - s) / 2, side: s }, `${w} x ${h}`);
  }
  const px = Uint8ClampedArray.from({ length: 64 }, (_, i) => (i * 37) % 256), was = px.slice();
  adjust(px, PLAIN);
  assert.deepEqual(px, was);
  assert.ok(isPlain(fitFraming(PLAIN, 4000, 3000)));
  assert.deepEqual([...levelsOf(PLAIN)], Array.from({ length: 256 }, (_, i) => i), 'the curve is a straight line');
});

test('the square never leaves the photo, however it is dragged or zoomed', () => {
  for (const [w, h] of [[4000, 3000], [900, 1600]]) for (const z of [0.2, 1, 1.7, 4, 99]) for (const x of [-3, 0, 0.31, 1, 7]) for (const y of [-1, 0.5, 2]) {
    const q = squareOf(fitFraming({ ...PLAIN, x, y, z }, w, h), w, h);
    assert.ok(q.sx >= 0 && q.sy >= 0 && q.sx + q.side <= w + 1e-6 && q.sy + q.side <= h + 1e-6, `${w}x${h} z${z} at ${x},${y}: ${JSON.stringify(q)}`);
  }
});

test('light and contrast bend the middle and keep the ends; every curve only rises', () => {
  const mid = (f) => levelsOf({ ...PLAIN, ...f })[96];
  assert.ok(mid({ light: 50 }) > 110 && mid({ light: -50 }) < 80, 'lighter and darker');
  assert.ok(mid({ contrast: 50 }) < 80 && mid({ contrast: -50 }) > 100, 'more and less contrast');
  for (const light of [-100, -30, 0, 70, 100]) for (const contrast of [-100, 0, 40, 100]) {
    const l = levelsOf({ light, contrast });
    assert.equal(l[0], 0); assert.equal(l[255], 255);
    for (let i = 1; i < 256; i++) assert.ok(l[i] >= l[i - 1], `light ${light}, contrast ${contrast} at ${i}`);
  }
});

test('colour moves each channel from the pixel\'s own grey: -100 is grey, +100 twice as colourful', () => {
  const grey = adjust(Uint8ClampedArray.from([200, 80, 40, 255]), { ...PLAIN, colour: -100 });
  assert.ok(grey[0] === grey[1] && grey[1] === grey[2] && grey[3] === 255);
  const vivid = adjust(Uint8ClampedArray.from([140, 120, 110, 255]), { ...PLAIN, colour: 100 });
  assert.ok(vivid[0] - vivid[2] >= 58 && vivid[0] - vivid[2] <= 62, `${vivid}`);
});

test('a framing goes into a recipe and comes back; a plain one leaves no trace; nonsense reads as plain', () => {
  const f = fitFraming({ x: 0.31234567, y: 0.6, z: 2.345, light: 20, contrast: -15, colour: 40 }, 4000, 3000);
  assert.deepEqual(framingFrom(framingText(f)), f);
  assert.equal(framingText(PLAIN), '');
  for (const bad of ['', 'abc', '1,2,3', '0.5,0.5,x,0,0,0', null]) assert.deepEqual(framingFrom(bad), { ...PLAIN });
  assert.equal(framingFrom('9,-4,77,900,0,0').z, 4);
});
