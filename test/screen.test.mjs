// A photo's flat areas: the sum that tells whether a grainy camera will read them (core/grain.js), and the
// screen of small dots that lets it (core/render.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodeVariant } from '../src/core/code.js';
import { photoPicture } from '../src/core/photo.js';
import { scene, heroSVG, SCREENED, DOT } from '../src/core/render.js';
import { grainRisk, GRAINY } from '../src/core/grain.js';
import { outlines } from '../src/core/outline.js';

const LINK = 'https://nickcason.github.io/tessera/', S = 384;
// a photo drawn by arithmetic: at(x, y) gives [r, g, b], x and y from 0 to 1
const photo = (at) => {
  const data = new Uint8ClampedArray(S * S * 4);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const [r, g, b] = at(x / S, y / S), i = 4 * (y * S + x); data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = 255; }
  return { data, width: S, height: S };
};
const codeOf = (at, look = 'poster', ver = 16) => { const pic = photoPicture(photo(at), { look }); return { code: encodeVariant(LINK, ver, 0, { picture: pic }), look: pic.look }; };
// a big pale face on a dark ground: wide flat areas of both kinds; and a busy check, which has none
const FACE = (x, y) => ((x - 0.5) * (x - 0.5) + (y - 0.45) * (y - 0.45) < 0.1 ? [236, 200, 176] : [58, 74, 110]);
const BUSY = (x, y) => ((Math.floor(x * 40) + Math.floor(y * 40)) % 2 ? [225, 205, 190] : [60, 50, 80]);
const face = codeOf(FACE), busy = codeOf(BUSY);
const dotsOf = (sc) => sc.layers.filter((l) => l.role === 'screen').flatMap((l) => l.shapes.map((s) => ({ ...s, fill: l.fill })));

test('the sum: wide flat areas are over the line, busy ones far under it, and plain ink stands it better than tints', () => {
  const flat = grainRisk(face.code, face.look), rough = grainRisk(busy.code, busy.look);
  assert.ok(flat > GRAINY, `flat ${flat}`);
  assert.ok(rough < 0.3, `busy ${rough}`);
  const plain = grainRisk(face.code, { colors: [null], ink: '#000000', paper: '#FFFFFF' });
  assert.ok(plain < flat / 2, `plain ${plain}, tinted ${flat}`);
  assert.equal(grainRisk(face.code, face.look), flat);
});

test('the dots: at corners four like modules share, clear of every point a reader looks at, never in the finders', () => {
  for (const style of SCREENED) {
    const sc = scene(face.code, face.code.cls, face.look, { style, screen: true }), dots = dotsOf(sc), n = face.code.size;
    assert.ok(dots.length > 100, `${style}: ${dots.length} dots`);
    for (const d of dots) {
      assert.ok(d.t === 'circle' && d.r === DOT && Number.isInteger(d.cx) && Number.isInteger(d.cy));
      const c = d.cx - 4, r = d.cy - 4, m = face.code.modules, k = m[r * n + c];
      assert.ok([[r - 1, c - 1], [r - 1, c], [r, c - 1]].every(([y, x]) => m[y * n + x] === k), 'four like modules');
      assert.ok(!((r <= 8 && c <= 8) || (r <= 8 && c >= n - 8) || (r >= n - 8 && c <= 8)), `clear of the finders: ${r}, ${c}`);
      // the patch's own colours: deep on a pale one, pale on a dark one
      const cls = face.code.cls[(r - 1) * n + c - 1];
      assert.equal(d.fill, k ? face.look.light[cls] : face.look.colors[cls]);
    }
    // half a diagonal is 0.707: a module's centre is never under a dot, nor near its edge
    assert.ok(Math.SQRT1_2 - DOT > 0.4);
  }
});

test('the dots stand only in patches, at 45 degrees; a busy picture has next to none, and the default has none', () => {
  const dots = dotsOf(scene(face.code, face.code.cls, face.look, { screen: true }));
  for (const d of dots) assert.ok((d.cx - 5) % 2 === 0 && (d.cy - 5) % 2 === 0 && ((d.cx - 5) - (d.cy - 5)) % 4 === 0, `${d.cx}, ${d.cy}`);
  assert.ok(dotsOf(scene(busy.code, busy.code.cls, busy.look, { screen: true })).length < 20);
  assert.equal(dotsOf(scene(face.code, face.code.cls, face.look, {})).length, 0);
  assert.equal(heroSVG(face.code, face.code.cls, face.look, { screen: false }), heroSVG(face.code, face.code.cls, face.look, {}));
});

test('styles that leave gaps between modules have none; a cut file leaves them out', () => {
  for (const style of ['circuit', 'dots']) assert.equal(dotsOf(scene(face.code, face.code.cls, face.look, { style, screen: true })).length, 0);
  const cut = (screen) => JSON.stringify(outlines(scene(face.code, face.code.cls, face.look, { style: 'squares', screen })));
  assert.equal(cut(true), cut(false));
});
