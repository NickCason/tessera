// Dev smoke test: encode a link at a range of versions, print the picture match, write plain PGM
// images (in the system's temporary folder, tessera-smoke/*.pgm) for an outside reader to check.
import { writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { encodeAtVersion } from '../src/core/qart.js';
import { markTarget } from '../src/core/mark.js';

const text = process.argv[2] || 'https://example.com/feedback';
const mode = process.argv[3] || 'exact';
const OUT = join(tmpdir(), 'tessera-smoke');
mkdirSync(OUT, { recursive: true });
const cache = new Map();
const targetFor = (n) => cache.get(n) || (cache.set(n, markTarget(n)), cache.get(n));
for (let v = 4; v <= 14; v++) {
  const t0 = performance.now();
  const c = encodeAtVersion(text, v, targetFor, { mode });
  const ms = performance.now() - t0;
  if (!c) { console.log(`v${v}: does not fit`); continue; }
  const px = 8, b = 4, W = (c.size + 2 * b) * px;
  const img = Buffer.alloc(W * W, 255);
  for (let y = 0; y < c.size; y++) for (let x = 0; x < c.size; x++) if (c.modules[y * c.size + x])
    for (let dy = 0; dy < px; dy++) img.fill(0, ((y + b) * px + dy) * W + (x + b) * px, ((y + b) * px + dy) * W + (x + b + 1) * px);
  writeFileSync(`${OUT}/${mode}-v${v}.pgm`, Buffer.concat([Buffer.from(`P5 ${W} ${W} 255\n`), img]));
  console.log(`v${v} (${c.size} modules): mask ${c.mask}, match ${(100 * c.match).toFixed(1)} %, free ${c.freeBits}/${c.dataBits} bits, ${ms.toFixed(0)} ms, reads "${c.text.slice(0, 60)}${c.text.length > 60 ? '…' : ''}"`);
}
