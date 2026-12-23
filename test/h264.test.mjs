// H.264 made ready for an MP4 (src/app/h264.js): the description written from the stream's own settings.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unitsOf, describe, forMP4 } from '../src/app/h264.js';

const B = (hex) => Uint8Array.from(hex.trim().split(/\s+/).map((h) => parseInt(h, 16)));
// the settings Firefox's encoder gave for 1080 x 1080 at 30 frames a second (High profile, 4.0)
const SPS = B('67 64 00 28 ac d9 40 44 02 27 96 58 40 00 00 03 00 40 07 a1 20 03 c6 0c 65 80'), PPS = B('68 eb ec b2 2c'), IDR = B('65 88 84 00 33 ff'), P = B('41 9a 21 63 9e');
const cat = (...a) => Uint8Array.from(a.flatMap((v) => [...v])), CODE = B('00 00 00 01'), SHORT = B('00 00 01'), len = (u) => Uint8Array.from([0, 0, u.length >> 8, u.length & 255]);
const GOOD = cat(B('01 64 00 28 ff e1 00 1a'), SPS, B('01 00 05'), PPS, B('fd f8 f8 00'));

test('the plain stream: units between start codes long and short, zeros before a code left out', () => {
  const u = unitsOf(cat(CODE, SPS, CODE, PPS, SHORT, IDR, B('00 00'), SHORT, P), true);
  assert.deepEqual(u.map((v) => [...v]), [SPS, PPS, IDR, P].map((v) => [...v]));
});

test('the description is written from the settings, whatever the browser said of them', () => {
  assert.deepEqual([...describe(SPS, PPS)], [...GOOD]);
  const { description, frames } = forMP4([{ data: cat(CODE, SPS, CODE, PPS, SHORT, IDR) }, { data: cat(CODE, P) }]);
  assert.deepEqual([...description], [...GOOD]);
  assert.deepEqual(frames.map((f) => [...f]), [cat(len(IDR), IDR), cat(len(P), P)].map((v) => [...v]));
  // Firefox's own, wrong: header bits missing, each setting's first byte twice, no ending
  const wrong = cat(B('01 64 00 28 03 01 00 1b 67'), SPS, B('01 00 06 68'), PPS);
  const ready = forMP4([{ data: cat(len(SPS), SPS, len(PPS), PPS, len(IDR), IDR) }, { data: cat(len(P), P) }], wrong);
  assert.deepEqual([...ready.description], [...GOOD]);
  assert.deepEqual([...ready.frames[0]], [...cat(len(IDR), IDR)]);
});

test('a ready-made stream without its settings needs a sound description, and is refused with a wrong one', () => {
  const chunks = [{ data: cat(len(IDR), IDR) }, { data: cat(len(P), P) }];
  assert.deepEqual([...forMP4(chunks, GOOD.buffer).description], [...GOOD]);
  assert.throws(() => forMP4(chunks, cat(B('01 64 00 28 03 01 00 1b 67'), SPS, B('01 00 06 68'), PPS)), /without its settings/);
  assert.throws(() => forMP4(chunks), /without its settings/);
  // a length of 256 and more is not a start code
  const long = cat(B('41'), new Uint8Array(300).fill(7)), r = forMP4([{ data: cat(len(SPS), SPS, len(PPS), PPS, len(IDR), IDR) }, { data: cat(len(long), long) }]);
  assert.equal(r.frames[1].length, 4 + long.length);
});
