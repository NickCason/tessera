// The photo as it is framed: which square of it the code draws, and how light, contrasty and colourful. Pure
// arithmetic on whole numbers' worth of pixels (no Math.pow, whose last digit browsers may round apart), so
// the same photo framed the same way gives the same code.
//
// A framing: { x, y: the square's centre, as fractions of the photo; z: zoom, 1 (the largest square) to 4;
//              light, contrast, colour: -100 to 100, 0 as the photo is }

export const PLAIN = Object.freeze({ x: 0.5, y: 0.5, z: 1, light: 0, contrast: 0, colour: 0 });
export const ZOOM_MAX = 4;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const round = (v, k) => Math.round(v * k) / k;

// A framing made whole: every value in its range, the square inside a w x h photo.
export function fitFraming(f, w, h) {
  const z = round(clamp(Number(f.z) || 1, 1, ZOOM_MAX), 100), half = Math.min(w, h) / z / 2;
  const at = (v, size) => round(clamp(Number.isFinite(+v) ? +v : 0.5, half / size, 1 - half / size), 10000);
  const pct = (v) => clamp(Math.round(Number(v) || 0), -100, 100);
  return { x: at(f.x, w), y: at(f.y, h), z, light: pct(f.light), contrast: pct(f.contrast), colour: pct(f.colour) };
}
export const isPlain = (f) => Object.keys(PLAIN).every((k) => f[k] === PLAIN[k]);

// The square of a w x h photo a framing takes: { sx, sy, side }.
export function squareOf(f, w, h) {
  const side = Math.min(w, h) / f.z;
  return { sx: clamp(f.x * w - side / 2, 0, w - side), sy: clamp(f.y * h - side / 2, 0, h - side), side };
}

// Lightness 0..1 bent towards light (k < 1) or dark (k > 1), its ends kept: v / (v + (1 - v) k).
const bend = (v, k) => v / (v + (1 - v) * k);
const strength = (p) => (p >= 0 ? 1 / (1 + (3 * p) / 100) : 1 - (3 * p) / 100);
// The curve for the light and the contrast, for each of the 256 levels. The code's own drawing stretches a
// photo's darkest and lightest to the full range anyway, so these bend what lies between.
export function levelsOf({ light, contrast }) {
  const out = new Uint8ClampedArray(256), kl = strength(light), kc = strength(-contrast);
  for (let i = 0; i < 256; i++) {
    let v = bend(i / 255, kl);
    v = v < 0.5 ? bend(2 * v, kc) / 2 : 1 - bend(2 * (1 - v), kc) / 2;
    out[i] = Math.round(255 * v);
  }
  return out;
}
// RGBA pixels adjusted in place: the colour first (each channel away from or towards the pixel's own grey),
// then the curve.
export function adjust(data, f) {
  if (!f.light && !f.contrast && !f.colour) return data;
  const lut = levelsOf(f), s = 1 + f.colour / 100;
  for (let i = 0; i < data.length; i += 4) {
    let r = data[i], g = data[i + 1], b = data[i + 2];
    if (f.colour) {
      const y = (2126 * r + 7152 * g + 722 * b) / 10000;
      r = clamp(Math.round(y + (r - y) * s), 0, 255); g = clamp(Math.round(y + (g - y) * s), 0, 255); b = clamp(Math.round(y + (b - y) * s), 0, 255);
    }
    data[i] = lut[r]; data[i + 1] = lut[g]; data[i + 2] = lut[b];
  }
  return data;
}

// In a recipe: "x,y,z,light,contrast,colour" (nothing for a plain framing); read back forgivingly.
export const framingText = (f) => (isPlain(f) ? '' : [f.x, f.y, f.z, f.light, f.contrast, f.colour].join(','));
export function framingFrom(text) {
  const v = String(text || '').split(',').map(Number);
  if (v.length !== 6 || v.some((n) => !Number.isFinite(n))) return { ...PLAIN };
  return { x: clamp(v[0], 0, 1), y: clamp(v[1], 0, 1), z: clamp(v[2], 1, ZOOM_MAX), light: clamp(v[3], -100, 100), contrast: clamp(v[4], -100, 100), colour: clamp(v[5], -100, 100) };
}
