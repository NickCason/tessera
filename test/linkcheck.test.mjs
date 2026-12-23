// The link doctor: what it flags, and what it mends. Run: node --test test/
import test from 'node:test';
import assert from 'node:assert/strict';
import { checkLink } from '../src/core/linkcheck.js';

const ids = (t) => checkLink(t).issues.map((i) => `${i.level}:${i.id}`);

test('tracking leaves the query, every other parameter stays as written, the # part is untouched', () => {
  const r = checkLink('https://www.example.org/a/?utm_source=li&id=7&fbclid=Iw0&x=%20y#top?utm_z=1');
  assert.equal(r.clean, 'https://www.example.org/a/?id=7&x=%20y#top?utm_z=1');
  assert.deepEqual(ids(r.clean), [], 'the mended link is clean');
  assert.equal(checkLink('https://e.example/p?utm_source=a&utm_medium=b').clean, 'https://e.example/p', 'no ? left behind');
  const fix = checkLink('https://e.example/p?gclid=1').issues[0];
  assert.equal(fix.id, 'tracking');
  assert.equal(fix.fix, 'https://e.example/p');
});

test('addresses that only open inside a network', () => {
  for (const t of ['http://10.0.0.5/hmi', 'http://172.16.4.2/', 'http://192.168.1.20/hmi', 'http://100.64.10.20:8080/', 'http://localhost:3000/', 'http://plc1/status', 'https://historian.local/trends'])
    assert.ok(ids(t).includes('bad:private'), t);
  for (const t of ['http://172.32.0.1/', 'https://8.8.8.8/', 'https://www.example.org/']) assert.ok(!ids(t).includes('bad:private'), t);
});

test('sign-in links, files, email addresses, text and debris', () => {
  assert.deepEqual(ids('https://contoso.sharepoint.com/:b:/s/Projects/EaBc'), ['warn:sharepoint']);
  assert.deepEqual(ids('https://contoso-my.sharepoint.com/personal/a_b/Documents/x.pdf'), ['warn:onedrive']);
  assert.deepEqual(ids('https://teams.microsoft.com/l/channel/19%3a'), ['warn:teams']);
  assert.deepEqual(ids('C:\\Users\\x\\manual.pdf'), ['bad:file']);
  assert.deepEqual(ids('\\\\server\\share\\manual.pdf'), ['bad:file']);
  assert.deepEqual(ids('file:///C:/x.pdf'), ['bad:file']);
  const mail = checkLink('name@example.org').issues[0];
  assert.equal(mail.fix, 'mailto:name@example.org');
  assert.deepEqual(ids('see the manual'), ['info:text']);
  const debris = checkLink('"https://www.example.org/careers."');
  assert.equal(debris.issues[0].id, 'debris');
  assert.equal(debris.clean, 'https://www.example.org/careers');
  assert.deepEqual(ids('http://www.example.com/'), ['info:http']);
});

test('what is already right, and payloads that are not web addresses, pass untouched', () => {
  for (const t of ['https://www.example.org/', 'example.org/careers', 'WIFI:T:WPA;S:Site;P:pw;;', 'tel:+15555550100', 'mailto:a@b.com', 'BEGIN:VCARD\nVERSION:3.0\nEND:VCARD']) {
    assert.deepEqual(ids(t), [], t);
  }
  assert.equal(checkLink('https://www.example.org/a?b=1').clean, 'https://www.example.org/a?b=1');
});

test('a misspelt scheme is caught and mended', () => {
  for (const [typed, fix] of [['htps://example.com/a', 'https://example.com/a'], ['https//example.com', 'https://example.com'], ['https:/example.com', 'https://example.com'],
    ['hhttps://example.com', 'https://example.com'], ['ttps://example.com', 'https://example.com'], ['http//example.com/x', 'http://example.com/x']]) {
    const r = checkLink(typed);
    assert.equal(r.issues[0] && r.issues[0].id, 'scheme', typed);
    assert.equal(r.issues[0].fix, fix, typed);
  }
  for (const fine of ['https://example.com', 'http://example.com', 'ftp://example.com/f', 'example.com/a', 'www.example.com']) assert.ok(!ids(fine).some((i) => i.endsWith(':scheme')), fine);
});
