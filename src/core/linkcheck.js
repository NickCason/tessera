// The link doctor: before a code goes out, will its link open for whoever scans it, and could it be
// shorter (each character costs the picture bits)? Patterns only: nothing is fetched, nothing leaves the
// browser. The expensive mistake is a run of printed labels pointing at a page the field cannot open.
//
// checkLink(raw) -> { issues: [{ level, id, title, body, fix }], clean }
//   level: 'bad' (will not open for most people), 'warn' (opens only for some), 'info' (worth knowing)
//   fix:   the text to use instead, when the doctor can mend it (debris removed, tracking dropped)
//   clean: the link with every mend applied
import { normaliseLink } from './code.js';

// Query parameters that only track where a click came from: dropping them never changes the page.
const TRACKING = /^(utm_[a-z0-9_]+|fbclid|gclid|gclsrc|dclid|gbraid|wbraid|msclkid|yclid|twclid|ttclid|li_fat_id|mc_cid|mc_eid|_hsenc|_hsmi|__hstc|__hssc|__hsfp|hsCtaTracking|mkt_tok|igshid|igsh|trk|trkCampaign|ref_src|ref_url|s_kwcid|_ga|_gl|oly_anon_id|oly_enc_id|vero_id|wickedid|scid|srsltid)$/i;
// Payloads that are not web addresses but are meant to be (Wi-Fi, phone, mail, contact cards...).
const PAYLOAD = /^(WIFI:|tel:|mailto:|sms:|smsto:|geo:|BEGIN:VCARD|MECARD:)/i;

function privateHost(host) {
  const h = host.toLowerCase().replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h.endsWith('.localhost')) return true;
  if (/\.(local|lan|internal|intranet|corp|home|home\.arpa|localdomain)$/.test(h)) return true;
  const ip = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ip) {
    const [a, b] = [Number(ip[1]), Number(ip[2])];
    return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127);
  }
  if (h === '::1' || /^f[cd][0-9a-f]{2}:/.test(h) || /^fe80:/.test(h)) return true;
  return !h.includes('.');                     // a single name (http://plc1/): only inside its network
}

export function checkLink(raw) {
  const issues = [];
  let text = String(raw);
  // Debris from copying: quotes, brackets, angle brackets round it; punctuation after it; line breaks.
  const stripped = text.trim()
    .replace(/^[<("'\u201C\u2018[]+/, '').replace(/[>)"'\u201D\u2019\]]+$/, '')
    .replace(/[.,;:!?]+$/, '')
    .replace(/\s*\r?\n\s*/g, '');
  if (stripped && stripped !== text.trim() && /^(https?:\/\/|www\.)/i.test(stripped)) {
    issues.push({ level: 'warn', id: 'debris', title: 'Something came along with the link', body: 'Quotes, brackets or a full stop from where it was copied are part of what the code holds. The link without them:', fix: stripped });
    text = stripped;
  }
  const t = text.trim();
  if (!t) return { issues: [], clean: '' };
  if (PAYLOAD.test(t)) return { issues, clean: t };
  if (/^file:/i.test(t) || /^[a-z]:\\/i.test(t) || /^\\\\/.test(t)) {
    issues.push({ level: 'bad', id: 'file', title: 'A file on a computer, not a web address', body: 'A phone cannot open a file path. Put the file on SharePoint or the website and use that link.' });
    return { issues, clean: t };
  }
  if (/^[^\s@/:]+@[^\s@/]+\.[a-z]{2,}$/i.test(t)) {
    issues.push({ level: 'warn', id: 'email', title: 'An email address', body: 'As it stands a phone shows it as text. To start an email to it, the code needs mailto: in front:', fix: 'mailto:' + t });
    return { issues, clean: t };
  }
  // A misspelt scheme (htps://, http//, https:/): a phone takes the whole thing for text and opens nothing.
  const sch = t.match(/^([a-z]+)(:?)(\/*)([^/].*)$/i);
  if (sch && sch[3].length >= 1) {
    const [, name, colon, slashes, rest] = sch, exact = /^https?$/i.test(name);
    const near = /^h{0,2}t{1,3}p{1,2}s{0,2}$/i.test(name) && name.length >= 2;
    if (near && (!exact || colon !== ':' || slashes.length !== 2)) {
      const fix = `${/s/i.test(name) || !exact ? 'https' : 'http'}://${rest}`;
      issues.push({ level: 'bad', id: 'scheme', title: `The address starts with "${name}${colon}${slashes}"`, body: 'A phone takes it for text, not a link, and opens nothing. Written the usual way:', fix });
      return { issues, clean: fix };
    }
  }
  const link = normaliseLink(t);
  let url = null;
  try { url = /^[a-z][a-z0-9+.-]*:\/\//i.test(link) ? new URL(link) : null; } catch { url = null; }
  if (!url) {
    if (/\s/.test(t) || !/[./]/.test(t)) issues.push({ level: 'info', id: 'text', title: 'Text, not a web address', body: 'A phone shows text like this as it is; nothing opens.' });
    return { issues, clean: t };
  }
  if (/\s/.test(t)) issues.push({ level: 'warn', id: 'spaces', title: 'The link has spaces in it', body: 'A link breaks at a space. If it came from two lines of an email, join them; the doctor has done so here:', fix: t.replace(/\s+/g, '') });
  const host = url.hostname;
  if (privateHost(host)) {
    issues.push({ level: 'bad', id: 'private', title: 'An address inside a network', body: `${host} only opens on the network it belongs to (a plant, an office, a VPN). A phone on mobile data, or a visitor's, cannot reach it.` });
  }
  const h = host.toLowerCase();
  if (h.endsWith('-my.sharepoint.com') || /\/personal\//i.test(url.pathname) || h === 'onedrive.live.com' || h === '1drv.ms') {
    issues.push({ level: 'warn', id: 'onedrive', title: 'A OneDrive link', body: 'It opens only for the people it is shared with, signed in. For a code on equipment or paper, share the file as "Anyone with the link" or move it to a public page.' });
  } else if (h.endsWith('.sharepoint.com')) {
    issues.push({ level: 'warn', id: 'sharepoint', title: 'A SharePoint link', body: 'It opens for people signed in to that organisation (and anyone it is shared with). A customer\'s technician scanning the code will not be.' });
  } else if (h === 'teams.microsoft.com' || h.endsWith('.teams.microsoft.com')) {
    issues.push({ level: 'warn', id: 'teams', title: 'A Teams link', body: 'It opens only for members of that team, signed in.' });
  }
  if (url.protocol === 'http:' && !privateHost(host)) {
    issues.push({ level: 'info', id: 'http', title: 'Not https', body: 'Some phones warn before opening a page that is not secure. If the site has an https address, use it:', fix: link.replace(/^http:/i, 'https:') });
  }
  // Tracking: drop it from the query (between ? and #), keeping every other parameter as written.
  let clean = link.replace(/\s+/g, '');
  const q = clean.indexOf('?'), f = clean.indexOf('#', q < 0 ? 0 : q);
  if (q >= 0) {
    const end = f < 0 ? clean.length : f;
    const parts = clean.slice(q + 1, end).split('&');
    const keyOf = (part) => { try { return decodeURIComponent(part.split('=')[0]); } catch { return part.split('=')[0]; } };
    const dropped = parts.filter((part) => TRACKING.test(keyOf(part)));
    if (dropped.length) {
      const kept = parts.filter((part) => part && !TRACKING.test(keyOf(part)));
      const before = clean;
      clean = clean.slice(0, q) + (kept.length ? '?' + kept.join('&') : '') + clean.slice(end);
      const names = [...new Set(dropped.map((part) => keyOf(part).replace(/^utm_.*/i, 'utm_...')))];
      issues.push({ level: 'info', id: 'tracking', title: `Tracking in the link: ${names.join(', ')}`,
        body: `It only records where the link was clicked from; the page is the same without it, and a code ${before.length - clean.length} characters shorter draws a cleaner picture:`, fix: clean });
    }
  }
  return { issues, clean };
}
