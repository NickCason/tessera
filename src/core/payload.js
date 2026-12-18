// What a code opens, beyond a web address: joining a Wi-Fi network, calling a number, writing an email
// or a text, a place on a map, a contact card. Each is built from a few fields in the form phones'
// cameras understand, and read back from that text (so a recipe, which holds the text, refills the form).

export const KINDS = ['link', 'wifi', 'phone', 'email', 'sms', 'location', 'contact'];

// Wi-Fi and MeCard-style escaping: backslash before \ ; , : and "
const wifiEsc = (s) => String(s).replace(/([\\;,:"])/g, '\\$1');
const wifiUnesc = (s) => String(s).replace(/\\(.)/g, '$1');
// vCard 3.0 text values: backslash before \ ; , and newlines as \n
const vEsc = (s) => String(s).replace(/([\\;,])/g, '\\$1').replace(/\r?\n/g, '\\n');
const vUnesc = (s) => String(s).replace(/\\n/gi, '\n').replace(/\\(.)/g, '$1');
// A phone number as dialled: + and digits only
const dial = (s) => String(s || '').trim().replace(/[^\d+]/g, '').replace(/(?!^)\+/g, '');

// f: the form's fields for that kind. Returns the text the code holds ('' while something needed is missing).
export function buildPayload(kind, f = {}) {
  if (kind === 'wifi') {
    if (!String(f.ssid || '').trim()) return '';
    const t = f.security === 'nopass' ? 'nopass' : f.security === 'WEP' ? 'WEP' : 'WPA';
    return `WIFI:T:${t};S:${wifiEsc(f.ssid)};${t === 'nopass' ? '' : `P:${wifiEsc(f.password || '')};`}${f.hidden ? 'H:true;' : ''};`;
  }
  if (kind === 'phone') return dial(f.number) ? `tel:${dial(f.number)}` : '';
  if (kind === 'email') {
    const to = String(f.to || '').trim();
    if (!to) return '';
    const q = [];
    if (String(f.subject || '').trim()) q.push(`subject=${encodeURIComponent(f.subject.trim())}`);
    if (String(f.body || '').trim()) q.push(`body=${encodeURIComponent(f.body.trim())}`);
    return `mailto:${to}${q.length ? '?' + q.join('&') : ''}`;
  }
  if (kind === 'sms') return dial(f.number) ? `SMSTO:${dial(f.number)}:${String(f.message || '').trim()}` : '';
  if (kind === 'location') {
    const lat = Number(f.lat), lon = Number(f.lon);
    if (!String(f.lat || '').trim() || !String(f.lon || '').trim() || !(Math.abs(lat) <= 90) || !(Math.abs(lon) <= 180)) return '';
    // a maps link every phone opens (geo: is not opened by every camera)
    return `https://maps.google.com/?q=${Number(lat.toFixed(6))},${Number(lon.toFixed(6))}`;
  }
  if (kind === 'contact') {
    const first = String(f.first || '').trim(), last = String(f.last || '').trim();
    if (!first && !last) return '';
    const lines = ['BEGIN:VCARD', 'VERSION:3.0', `N:${vEsc(last)};${vEsc(first)};;;`, `FN:${vEsc([first, last].filter(Boolean).join(' '))}`];
    if (String(f.org || '').trim()) lines.push(`ORG:${vEsc(f.org.trim())}`);
    if (String(f.title || '').trim()) lines.push(`TITLE:${vEsc(f.title.trim())}`);
    if (dial(f.tel)) lines.push(`TEL;TYPE=WORK,VOICE:${dial(f.tel)}`);
    if (String(f.email || '').trim()) lines.push(`EMAIL;TYPE=WORK:${f.email.trim()}`);
    if (String(f.url || '').trim()) lines.push(`URL:${f.url.trim()}`);
    lines.push('END:VCARD');
    return lines.join('\n');
  }
  return '';
}

// The kind and fields of a code's text, or { kind: 'link' } for anything else.
export function readPayload(text) {
  const t = String(text || '');
  let m;
  if ((m = t.match(/^WIFI:(.*)$/is))) {
    const f = { security: 'WPA', ssid: '', password: '', hidden: false };
    for (const part of m[1].match(/(?:\\.|[^;])+/g) || []) {
      const [k, ...v] = part.split(/(?<!\\):/);
      const val = wifiUnesc(v.join(':'));
      if (k === 'T') f.security = val === 'nopass' ? 'nopass' : val === 'WEP' ? 'WEP' : 'WPA';
      else if (k === 'S') f.ssid = val;
      else if (k === 'P') f.password = val;
      else if (k === 'H') f.hidden = val === 'true';
    }
    return { kind: 'wifi', fields: f };
  }
  if ((m = t.match(/^tel:([+\d]+)$/i))) return { kind: 'phone', fields: { number: m[1] } };
  if ((m = t.match(/^mailto:([^?]*)(?:\?(.*))?$/i))) {
    const q = new URLSearchParams(m[2] || '');
    return { kind: 'email', fields: { to: decodeURIComponent(m[1]), subject: q.get('subject') || '', body: q.get('body') || '' } };
  }
  if ((m = t.match(/^SMSTO:([+\d]*):?(.*)$/is))) return { kind: 'sms', fields: { number: m[1], message: m[2] } };
  if ((m = t.match(/^https:\/\/maps\.google\.com\/\?q=(-?[\d.]+),(-?[\d.]+)$/))) return { kind: 'location', fields: { lat: m[1], lon: m[2] } };
  if (/^BEGIN:VCARD/i.test(t)) {
    const f = { first: '', last: '', org: '', title: '', tel: '', email: '', url: '' };
    for (const line of t.split(/\r?\n/)) {
      const i = line.indexOf(':');
      if (i < 0) continue;
      const key = line.slice(0, i).split(';')[0].toUpperCase(), val = line.slice(i + 1);
      if (key === 'N') { const [last, first] = val.split(/(?<!\\);/); f.last = vUnesc(last || ''); f.first = vUnesc(first || ''); }
      else if (key === 'ORG') f.org = vUnesc(val);
      else if (key === 'TITLE') f.title = vUnesc(val);
      else if (key === 'TEL') f.tel = val;
      else if (key === 'EMAIL') f.email = val;
      else if (key === 'URL') f.url = val;
    }
    return { kind: 'contact', fields: f };
  }
  return { kind: 'link', fields: {} };
}

// Words for files and labels: what the code is, briefly.
export function payloadName(text) {
  const { kind, fields: f } = readPayload(text);
  if (kind === 'wifi') return `wifi ${f.ssid}`;
  if (kind === 'phone') return `phone ${f.number}`;
  if (kind === 'email') return `email ${f.to}`;
  if (kind === 'sms') return `text ${f.number}`;
  if (kind === 'location') return `location ${f.lat} ${f.lon}`;
  if (kind === 'contact') return `contact ${[f.first, f.last].filter(Boolean).join(' ')}`;
  return '';
}
// A secret in the code that should not be kept anywhere else (the address bar, recent codes).
export const holdsSecret = (text) => /^WIFI:/i.test(text) && /(^|;)P:(?:\\.|[^;])+/i.test(String(text).slice(5));
