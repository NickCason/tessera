// H.264 as an MP4 wants it, from what a browser's encoder sends.
//
// An MP4 holds the stream's settings (its SPS and PPS) in a description of its own (avcC), and each frame as units
// with their lengths before them. A browser can hand both over ready-made, but not every browser gets the
// description right (Firefox's repeats bytes and leaves out its end, so strict players show nothing). So the
// encoder is asked for the plain stream (Annex B: units with start codes between them, the settings among them), and
// the description is written here from the settings themselves. A browser that sends the ready-made kind anyway is
// taken at its word only if its description is sound.
const SPS = 7, PPS = 8, AUD = 9, kind = (unit) => unit[0] & 31;

// The units of a plain stream (after 00 00 01 or 00 00 00 01), and of a ready-made one (after a length of four bytes).
export function unitsOf(data, plain) {
  const out = [];
  if (!plain) {
    for (let i = 0; i + 4 <= data.length;) {
      const n = ((data[i] << 24) | (data[i + 1] << 16) | (data[i + 2] << 8) | data[i + 3]) >>> 0;
      if (!n || i + 4 + n > data.length) throw new Error('H.264: a unit runs past the end of its frame');
      out.push(data.subarray(i + 4, i + 4 + n));
      i += 4 + n;
    }
    return out;
  }
  let from = -1;
  for (let i = 0; i + 3 <= data.length; i++) {
    if (data[i] || data[i + 1] || data[i + 2] !== 1) continue;
    if (from >= 0) out.push(trimmed(data, from, i));
    from = i + 3; i += 2;
  }
  if (from >= 0) out.push(trimmed(data, from, data.length));
  return out.filter((u) => u.length);
}
// (zeros before the next start code belong to it, not to the unit)
const trimmed = (data, a, b) => { while (b > a && data[b - 1] === 0) b--; return data.subarray(a, b); };

// The description of a stream with these settings (ISO/IEC 14496-15, AVCDecoderConfigurationRecord).
export function describe(sps, pps) {
  const high = [100, 110, 122, 144].includes(sps[1]);             // these say their colour format again: 4:2:0, 8 bits
  return Uint8Array.from([1, sps[1], sps[2], sps[3], 0xFF, 0xE1, sps.length >> 8, sps.length & 255, ...sps,
    1, pps.length >> 8, pps.length & 255, ...pps, ...(high ? [0xFD, 0xF8, 0xF8, 0] : [])]);
}
const bytes = (v) => (v ? (v instanceof ArrayBuffer ? new Uint8Array(v) : new Uint8Array(v.buffer, v.byteOffset, v.byteLength)) : null);
const sound = (d) => !!d && d.length > 11 && d[0] === 1 && (d[4] & 0xFC) === 0xFC && (d[5] & 0xE0) === 0xE0 && (d[8] & 31) === SPS && d[9] === d[1] && d[10] === d[2] && d[11] === d[3];

// chunks: [{ data, ... }] in the order they were sent; given: the description the browser sent, if any.
// Returns { description, frames }: each frame's units with their lengths, the settings taken out.
export function forMP4(chunks, given = null) {
  const first = chunks[0].data, plain = first[0] === 0 && first[1] === 0 && first[2] === 0 && first[3] === 1;
  const units = chunks.map((c) => unitsOf(c.data, plain)), find = (k) => units[0].find((u) => kind(u) === k), sps = find(SPS), pps = find(PPS), said = bytes(given);
  const description = sps && pps ? describe(sps, pps) : sound(said) ? said : null;
  if (!description) throw new Error('H.264: the stream came without its settings');
  return { description, frames: units.map((us) => {
    const keep = us.filter((u) => ![SPS, PPS, AUD].includes(kind(u))), out = new Uint8Array(keep.reduce((n, u) => n + 4 + u.length, 0));
    let at = 0;
    for (const u of keep) { out[at] = u.length >>> 24; out[at + 1] = u.length >>> 16; out[at + 2] = u.length >>> 8; out[at + 3] = u.length; out.set(u, at + 4); at += 4 + u.length; }
    return out;
  }) };
}
