// Writes test/golden.json: the codes some known links give today. Run it only when a change to the
// codes is intended (a new setting, a fixed bug), and say so in the commit.
import { writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { makeCode } from '../src/core/code.js';
const cases = [['https://example.com/feedback', 'exact'], ['https://example.com/feedback', 'strict'],
  ['https://www.example.org/', 'exact'], ['https://www.example.org/services/automation-and-controls/', 'exact']];
const out = cases.map(([text, mode]) => {
  const c = makeCode(text, { mode });
  return { text, mode, version: c.version, variant: c.variant, mask: c.mask, sha: createHash('sha256').update(c.modules).digest('hex') };
});
writeFileSync(new URL('../test/golden.json', import.meta.url), JSON.stringify(out, null, 2) + '\n');
console.log(out);
