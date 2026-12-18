// Tessera's mark (src/assets/tessera-mark.svg, copied here unchanged): a T of five black tiles and one
// magenta tile, and how much of each QR module it covers. The engine draws it when no other picture is
// given, and its tests use it.
//
// Everything here is plain arithmetic (+ - * / and comparisons) on the file's numbers, so every
// browser and Node compute the same coverage, bit for bit. No canvas, no image decoder.

export const MARK_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 55 55"><path fill="#000000" d="M0 0h17v17h-17Z"/><path fill="#000000" d="M19 0h17v17h-17Z"/><path fill="#000000" d="M38 0h17v17h-17Z"/><path fill="#000000" d="M19 19h17v17h-17Z"/><path fill="#000000" d="M19 38h17v17h-17Z"/><path fill="#D10070" d="M38 38h17v17h-17Z"/></svg>';

// Module classes: where the mark is white, in its main colour (the black tiles) or its accent (magenta).
export const NONE = 0, MAIN = 1, ACCENT = 2;
const CLASS_OF_FILL = { '#000000': MAIN, '#D10070': ACCENT };

// The file's paths as polygons; each cubic curve becomes 16 straight pieces.
export function parseShapes(svg = MARK_SVG) {
  const shapes = [];
  for (const m of svg.matchAll(/<path fill="(#[0-9A-Fa-f]{6})" d="([^"]+)"\s*\/?>/g)) {
    const cls = CLASS_OF_FILL[m[1].toUpperCase()];
    if (!cls) throw new Error('mark: unexpected fill ' + m[1]);
    shapes.push({ cls, fill: m[1].toUpperCase(), d: m[2], polys: flatten(m[2]) });
  }
  if (!shapes.length) throw new Error('mark: no paths');
  return shapes;
}

function flatten(d, steps = 16) {
  const tok = d.match(/[MLHVCZmlhvcz]|-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?/g);
  const polys = [];
  let poly = null, x = 0, y = 0, sx = 0, sy = 0, cmd = '', i = 0;
  const num = () => Number(tok[i++]);
  const close = () => { if (poly && poly.length > 2) polys.push(poly); poly = null; };
  while (i < tok.length) {
    if (/[A-Za-z]/.test(tok[i])) {
      cmd = tok[i++];
      if (cmd === 'Z' || cmd === 'z') { close(); x = sx; y = sy; continue; }
    }
    switch (cmd) {
      case 'M': case 'm': {
        const nx = num(), ny = num();
        x = cmd === 'm' ? x + nx : nx; y = cmd === 'm' ? y + ny : ny;
        close(); poly = [[x, y]]; sx = x; sy = y;
        cmd = cmd === 'm' ? 'l' : 'L';          // further pairs after a move are lines
        break;
      }
      case 'L': x = num(); y = num(); poly.push([x, y]); break;
      case 'l': x += num(); y += num(); poly.push([x, y]); break;
      case 'H': x = num(); poly.push([x, y]); break;
      case 'h': x += num(); poly.push([x, y]); break;
      case 'V': y = num(); poly.push([x, y]); break;
      case 'v': y += num(); poly.push([x, y]); break;
      case 'C': case 'c': {
        const o = cmd === 'c';
        const x1 = num() + (o ? x : 0), y1 = num() + (o ? y : 0);
        const x2 = num() + (o ? x : 0), y2 = num() + (o ? y : 0);
        const x3 = num() + (o ? x : 0), y3 = num() + (o ? y : 0);
        for (let k = 1; k <= steps; k++) {
          const t = k / steps, u = 1 - t;
          const a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, e = t * t * t;
          poly.push([a * x + b * x1 + c * x2 + e * x3, a * y + b * y1 + c * y2 + e * y3]);
        }
        x = x3; y = y3;
        break;
      }
      default: throw new Error('mark: unsupported path command ' + cmd);
    }
  }
  close();                                      // an open path is closed for filling
  return polys;
}

// The square the mark sits in: its drawn extent, centred on the shorter side.
export function markBox(shapes) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of shapes) for (const p of s.polys) for (const [x, y] of p) {
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  const side = Math.max(x1 - x0, y1 - y0);
  return { x: x0 - (side - (x1 - x0)) / 2, y: y0 - (side - (y1 - y0)) / 2, side };
}

// Share of each of n x n modules covered by the main colour and by the accent, from q x q sample points per module
// (scanline fill, even-odd per polygon, a sample counts when its centre is inside).
export function coverage(n, shapes = SHAPES, q = 12) {
  const box = markBox(shapes);
  const N = n * q, scale = N / box.side;
  const main = new Uint16Array(n * n), accent = new Uint16Array(n * n);
  const row = new Uint8Array(N);
  const xs = [];
  for (let sy = 0; sy < N; sy++) {
    const Y = box.y + (sy + 0.5) / scale;
    row.fill(0);
    for (const s of shapes) for (const p of s.polys) {
      xs.length = 0;
      for (let k = 0; k < p.length; k++) {
        const [xa, ya] = p[k], [xb, yb] = p[(k + 1) % p.length];
        if ((ya <= Y && Y < yb) || (yb <= Y && Y < ya)) xs.push(xa + (Y - ya) * (xb - xa) / (yb - ya));
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const a = Math.max(0, Math.ceil((xs[k] - box.x) * scale - 0.5));
        const b = Math.min(N, Math.ceil((xs[k + 1] - box.x) * scale - 0.5));
        for (let sx = a; sx < b; sx++) row[sx] = s.cls;
      }
    }
    const base = Math.floor(sy / q) * n;
    for (let sx = 0; sx < N; sx++) {
      const c = row[sx];
      if (c === MAIN) main[base + Math.floor(sx / q)]++;
      else if (c === ACCENT) accent[base + Math.floor(sx / q)]++;
    }
  }
  return { n, samples: q * q, main, accent };
}

export const SHAPES = parseShapes();

// What the code should look like at n x n modules: dark where the mark covers at least half a
// module, the colour class of each module, and how much each module matters to the picture.
export function markTarget(n) {
  const cov = coverage(n);
  const dark = new Uint8Array(n * n), cls = new Uint8Array(n * n);
  for (let i = 0; i < n * n; i++) {
    const inked = cov.main[i] + cov.accent[i];
    if (2 * inked >= cov.samples) {
      dark[i] = 1;
      cls[i] = cov.main[i] >= cov.accent[i] ? MAIN : ACCENT;
    }
  }
  return { n, dark, cls, prio: priorities(n, dark) };
}

// The same ranking with light modules lifted by `lift`: what is left to chance then falls inside the
// solid shapes (as holes) rather than in the white areas (as stray dots).
export function liftLight(target, lift) {
  const prio = Float64Array.from(target.prio, (v, i) => v + (target.dark[i] ? 0 : lift));
  return { ...target, prio };
}

// Importance of each module: how mixed the target is around it (the variance of dark/light in a
// 7 x 7 window, as Russ Cox's QArt and pyqart rank them). Edges of the picture first.
export function priorities(n, dark, radius = 3) {
  const prio = new Float64Array(n * n);
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    let k = 0, cells = 0;
    for (let rr = Math.max(0, r - radius); rr <= Math.min(n - 1, r + radius); rr++)
      for (let cc = Math.max(0, c - radius); cc <= Math.min(n - 1, c + radius); cc++) { k += dark[rr * n + cc]; cells++; }
    prio[r * n + c] = (k * (cells - k)) / (cells * cells);
  }
  return prio;
}
