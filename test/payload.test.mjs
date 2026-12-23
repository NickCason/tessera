// What a code opens beyond a link: built from fields, read back from the text, named, kept secret.
// Run: node --test test/
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildPayload, readPayload, payloadName, holdsSecret, fieldProblems } from '../src/core/payload.js';
import { makeCode, fileStem } from '../src/core/code.js';
import { readBarcodes, prepareZXingModule } from 'zxing-wasm/reader';

prepareZXingModule({ overrides: { wasmBinary: readFileSync(new URL('../node_modules/zxing-wasm/dist/reader/zxing_reader.wasm', import.meta.url)) } });

const CASES = [
  ['wifi', { ssid: 'Shop;Floor:1', password: 'p@ss;w\\rd', security: 'WPA', hidden: true }, 'WIFI:T:WPA;S:Shop\\;Floor\\:1;P:p@ss\\;w\\\\rd;H:true;;'],
  ['wifi', { ssid: 'Guest', security: 'nopass' }, 'WIFI:T:nopass;S:Guest;;'],
  ['phone', { number: '+1 (555) 555-0100' }, 'tel:+15555550100'],
  ['email', { to: 'pm@example.org', subject: 'CP-101 fault', body: 'Line 4 stopped & alarm' }, 'mailto:pm@example.org?subject=CP-101%20fault&body=Line%204%20stopped%20%26%20alarm'],
  ['sms', { number: '555-0100', message: 'Panel CP-101 needs a look' }, 'SMSTO:5550100:Panel CP-101 needs a look'],
  ['location', { lat: '39.7589', lon: '-84.1916' }, 'https://maps.google.com/?q=39.7589,-84.1916'],
];

test('each kind builds the text phones understand, and reads back to the same fields', () => {
  for (const [kind, fields, text] of CASES) {
    assert.equal(buildPayload(kind, fields), text, kind);
    const back = readPayload(text);
    assert.equal(back.kind, kind);
    assert.equal(buildPayload(back.kind, back.fields), text, `${kind} round trip`);
  }
  assert.equal(buildPayload('wifi', { ssid: ' ' }), '', 'nothing until the needed field is there');
  assert.equal(buildPayload('location', { lat: '95', lon: '0' }), '', 'a latitude past 90 is no place');
  assert.deepEqual(readPayload('https://www.example.org/'), { kind: 'link', fields: {} });
});

test('a Wi-Fi password is a secret; names for files say what the code is, never the password', () => {
  assert.equal(holdsSecret(CASES[0][2]), true);
  assert.equal(holdsSecret(CASES[1][2]), false, 'an open network has no secret');
  assert.equal(holdsSecret('https://a.example/?P:x'), false);
  assert.equal(fileStem(CASES[0][2]), 'tessera-wifi-Shop-Floor-1');
  const after = fileStem(CASES[0][2]).replace(/^tessera-/, '');   // the prefix has an "ss" of its own
  assert.ok(!/p@|ss|rd/.test(after), 'no part of the password');
  assert.equal(fileStem('tel:+15555550100'), 'tessera-phone-15555550100');
  assert.equal(payloadName('https://www.example.org/'), '');
});

test('a contact card: vCard 3.0, escaped, and a code that reads back as exactly that card', async () => {
  const card = buildPayload('contact', { first: 'Alex', last: 'Morgan', org: 'Northwind Traders, Inc.', title: 'Controls Engineer', tel: '+1 555 555 0100', email: 'alex.morgan@example.org' });
  assert.equal(card, 'BEGIN:VCARD\nVERSION:3.0\nN:Morgan;Alex;;;\nFN:Alex Morgan\nORG:Northwind Traders\\, Inc.\nTITLE:Controls Engineer\nTEL;TYPE=WORK,VOICE:+15555550100\nEMAIL;TYPE=WORK:alex.morgan@example.org\nEND:VCARD');
  assert.deepEqual(readPayload(card).fields, { first: 'Alex', last: 'Morgan', org: 'Northwind Traders, Inc.', title: 'Controls Engineer', tel: '+15555550100', email: 'alex.morgan@example.org', url: '' });
  const code = makeCode(card);
  const n = code.size, px = 4, W = (n + 8) * px, data = new Uint8ClampedArray(W * W * 4).fill(255);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (code.modules[y * n + x])
    for (let dy = 0; dy < px; dy++) for (let dx = 0; dx < px; dx++) { const o = (((y + 4) * px + dy) * W + (x + 4) * px + dx) * 4; data[o] = data[o + 1] = data[o + 2] = 0; }
  const r = await readBarcodes({ data, width: W, height: W, colorSpace: 'srgb' }, { formats: ['QRCode'], tryHarder: true });
  assert.equal(r[0]?.text, card);
});

test('a form says what is wrong with what was typed, and draws nothing wrong', () => {
  assert.deepEqual(Object.keys(fieldProblems('phone', { number: 'call me maybe' })), ['number']);
  assert.deepEqual(Object.keys(fieldProblems('phone', { number: '555-CALL' })), ['number'], 'letters are not dialled');
  assert.equal(buildPayload('phone', { number: '555-CALL' }), '', 'a number with letters is not drawn as part of it');
  assert.deepEqual(fieldProblems('phone', { number: '+1 (555) 555-0100' }), {});
  assert.deepEqual(fieldProblems('phone', { number: '' }), {}, 'an empty field is waited for, not wrong');
  assert.deepEqual(Object.keys(fieldProblems('email', { to: 'not-an-email' })), ['to']);
  assert.equal(buildPayload('email', { to: 'not-an-email' }), '');
  assert.deepEqual(fieldProblems('email', { to: 'name@example.com' }), {});
  assert.deepEqual(Object.keys(fieldProblems('location', { lat: '999', lon: 'abc' })).sort(), ['lat', 'lon']);
  assert.deepEqual(Object.keys(fieldProblems('location', { lat: '38,2895', lon: '-122.458' })), ['lat'], 'a comma for the decimals');
  assert.deepEqual(fieldProblems('location', { lat: '38.2895', lon: '-122.4580' }), {});
  assert.deepEqual(Object.keys(fieldProblems('contact', { first: 'A', tel: 'x', email: 'y' })).sort(), ['email', 'tel']);
});
