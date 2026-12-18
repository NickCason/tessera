// Reading codes back with ZXing (ZXing-C++, built for the browser by zxing-wasm), from pictures, the
// way a camera would. Nothing is fetched from the internet: the reader's binary comes with the page.
import { readBarcodes, prepareZXingModule } from 'zxing-wasm/reader';

let prepared = null, bytes = null;
// The binary, handed over whole: from the page itself in the single file, else fetched next to the
// page. Passing the bytes (not a URL) means no dependence on how a server labels .wasm.
export function prepare() {
  if (!prepared) {
    prepared = (async () => {
      const b64 = globalThis.TESSERA_ZXING_WASM;                  // set by the single-file build
      bytes = b64
        ? Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0)).buffer
        : await (await fetch(new URL('zxing_reader.wasm', document.baseURI))).arrayBuffer();
      prepareZXingModule({ overrides: { wasmBinary: bytes.slice(0) } });
    })();
  }
  return prepared;
}
// A copy of the reader's binary, for a worker that reads too (ScanLab).
export async function readerBytes() { await prepare(); return bytes.slice(0); }

// The text of the one QR code in an ImageData, or null. invert: also try it light-on-dark (Midnight).
export async function decode(imageData, { invert = false } = {}) {
  const r = await find(imageData, { invert });
  return r ? r.text : null;
}
// The code found in an ImageData, with where its corners are, or null.
export async function find(imageData, { invert = false } = {}) {
  await prepare();
  const r = await readBarcodes(imageData, { formats: ['QRCode'], tryHarder: true, tryInvert: invert, maxNumberOfSymbols: 1 });
  return r.length ? r[0] : null;
}

// An SVG drawn onto a new canvas, w x h pixels (square if h is not given).
export async function rasterize(svgText, w, h = w) {
  const img = new Image();
  img.src = URL.createObjectURL(new Blob([svgText], { type: 'image/svg+xml' }));
  try {
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, w, h);
    return canvas;
  } finally {
    URL.revokeObjectURL(img.src);
  }
}
