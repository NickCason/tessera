// Builds Tessera into dist/ and a single offline file into dist/single/.
//   dist/                          the hosted app: index.html, app.js, press.css, fonts/, favicon.svg,
//                                  zxing_reader.wasm, LICENSES.txt
//   dist/single/tessera.html  everything inlined (styles, font, reader); opens from disk, no network
import { build } from 'esbuild';
import { cpSync, mkdirSync, readFileSync, writeFileSync, rmSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execSync } from 'node:child_process';

const root = new URL('..', import.meta.url).pathname;
const at = (p) => root + p;
const dist = at('dist/');
rmSync(dist, { recursive: true, force: true });
mkdirSync(dist + 'fonts', { recursive: true });
mkdirSync(dist + 'single', { recursive: true });

// The workers, as strings the page turns into Blobs: one file, no separate worker to serve.
// virtual:worker is the solver; virtual:scanlab runs ScanLab's damaged pictures through both readers;
// virtual:scan reads the scan test; virtual:scene draws molten scenes off the page.
const workerOf = async (file) => (await build({ entryPoints: [at(file)], bundle: true, format: 'iife', minify: !process.env.NOMINIFY,
  write: false, target: 'es2020', legalComments: 'none' })).outputFiles[0].text;
const workers = { worker: await workerOf('src/app/worker.js'), scanlab: await workerOf('src/app/scanlab-worker.js'), scan: await workerOf('src/app/scan-worker.js'), scene: await workerOf('src/app/scene-worker.js') };

let commit = 'uncommitted';
try { commit = execSync('git rev-parse --short HEAD', { cwd: root }).toString().trim() + (execSync('git status --porcelain', { cwd: root }).toString().trim() ? '+changes' : ''); } catch { /* not a repo */ }

await build({
  entryPoints: [at('src/app/app.js')], bundle: true, format: 'esm', minify: !process.env.NOMINIFY, target: 'es2020',
  outfile: dist + 'app.js', legalComments: 'none',
  banner: { js: `/* Tessera, build ${commit}. Third-party notices: LICENSES.txt */` },
  plugins: [{
    name: 'virtual-worker',
    setup(b) {
      b.onResolve({ filter: /^virtual:(worker|scanlab|scan|scene)$/ }, (a) => ({ path: a.path.slice(8), namespace: 'virtual' }));
      b.onLoad({ filter: /.*/, namespace: 'virtual' }, (a) => ({ contents: 'export default ' + JSON.stringify(workers[a.path]), loader: 'js' }));
    },
  }],
});

const FONT = 'node_modules/@fontsource-variable/archivo/files/archivo-latin-standard-normal.woff2';
cpSync(at('src/ui/press.css'), dist + 'press.css');
cpSync(at(FONT), dist + 'fonts/archivo-latin-standard-normal.woff2');
cpSync(at('src/ui/favicon.svg'), dist + 'favicon.svg');
cpSync(at('node_modules/zxing-wasm/dist/reader/zxing_reader.wasm'), dist + 'zxing_reader.wasm');
writeFileSync(dist + 'index.html', readFileSync(at('src/app/index.html'), 'utf8').replace('</title>', `</title>\n<meta name="generator" content="tessera ${commit}">`));

const licences = [
  'Third-party notices for Tessera',
  '',
  '1. QR Code generator library (TypeScript), Project Nayuki. MIT licence. Makes every QR code.',
  '2. zxing-wasm, Ze-Zheng Wu. MIT licence. Builds the reader below for the browser.',
  '3. ZXing-C++ (zxing-cpp) and zxing-wasm\'s ZXingWasm.cpp. Apache License 2.0. The read-back check.',
  '4. Archivo (the page\'s type) and Montserrat (the outlines words in codes are drawn from). SIL Open Font License 1.1.',
  '5. The method: Russ Cox, "QArt Codes" (2012), research.swtch.com/qart.',
  '6. fflate, Arjun Barrett. MIT licence. Packs the batch ZIP.',
  '7. jsQR, Cosmo Wolfe. Apache License 2.0 (the text under 3). ScanLab\'s second reader.',
  '8. gifenc, Matt DesLauriers. MIT licence. Writes a living code\'s GIF.',
  '9. mp4-muxer, Vanilagy. MIT licence. Writes a living code\'s video.',
  '',
  '=== 1. Project Nayuki, QR Code generator library ===', '', readFileSync(at('vendor/licenses/nayuki-qrcodegen-MIT.txt'), 'utf8'),
  '=== 2. zxing-wasm ===', '', readFileSync(at('vendor/licenses/zxing-wasm-MIT.txt'), 'utf8'),
  '=== 3. ZXing-C++, Apache License 2.0 ===', '', 'Copyright ZXing authors and zxing-cpp contributors. https://github.com/zxing-cpp/zxing-cpp', '',
  readFileSync(at('vendor/licenses/apache-2.0.txt'), 'utf8'),
  '=== 4. Fonts ===', '',
  '--- Archivo ---', '', readFileSync(at('vendor/licenses/OFL-archivo.txt'), 'utf8'),
  '--- Montserrat ---', '', readFileSync(at('vendor/licenses/OFL-montserrat.txt'), 'utf8'),
  '=== 6. fflate ===', '', readFileSync(at('vendor/licenses/fflate-MIT.txt'), 'utf8'),
  '=== 8. gifenc ===', '', readFileSync(at('vendor/licenses/gifenc-MIT.txt'), 'utf8'),
  '=== 9. mp4-muxer ===', '', readFileSync(at('vendor/licenses/mp4-muxer-MIT.txt'), 'utf8'),
].join('\n');
writeFileSync(dist + 'LICENSES.txt', licences);

// The single offline file.
const b64 = (p) => readFileSync(p).toString('base64');
const css = readFileSync(at('src/ui/press.css'), 'utf8')
  .replace('url(fonts/archivo-latin-standard-normal.woff2)', () => `url(data:font/woff2;base64,${b64(at(FONT))})`);
if (/url\(fonts\//.test(css)) throw new Error('press.css links a font the single file does not carry');
const appJs = readFileSync(dist + 'app.js', 'utf8');
if (/<\/script/i.test(appJs)) throw new Error('app.js holds "</script": it cannot be inlined as it is');
const swap = (s, from, to) => { if (!s.includes(from)) throw new Error('index.html no longer holds ' + from); return s.replace(from, to); };
let single = readFileSync(dist + 'index.html', 'utf8');
single = swap(single, '<link rel="icon" href="favicon.svg" type="image/svg+xml">',
  `<link rel="icon" href="data:image/svg+xml;base64,${b64(at('src/ui/favicon.svg'))}" type="image/svg+xml">`);
single = swap(single, '<link rel="stylesheet" href="press.css">', () => `<style>${css}</style>`);
// the hosted page's font preload has nothing to fetch in the single file (the font is inside). The reader is
// not preloaded at all: on a slow link it took the bandwidth app.js needs first, and the code came 2 s later.
single = swap(single, '<link rel="preload" href="fonts/archivo-latin-standard-normal.woff2" as="font" type="font/woff2" crossorigin>\n', '');
single = swap(single, 'href="LICENSES.txt"', () => `href="data:text/plain;charset=utf-8,${encodeURIComponent(licences)}" download="LICENSES.txt"`);
single = swap(single, '<script type="module" src="app.js"></script>',
  () => `<script>globalThis.TESSERA_ZXING_WASM="${b64(dist + 'zxing_reader.wasm')}";</script>\n<script type="module">${appJs}</script>`);
for (const need of ['href="press.css"', 'src="app.js"', 'href="favicon.svg"', 'url(fonts/', 'rel="preload"']) if (single.includes(need)) throw new Error('single file still links ' + need);
writeFileSync(dist + 'single/tessera.html', single);

const size = (p) => (statSync(p).size / 1024).toFixed(0) + ' KB';
const sha = (p) => createHash('sha256').update(readFileSync(p)).digest('hex').slice(0, 12);
console.log(`build ${commit}: app.js ${size(dist + 'app.js')}, worker ${(workers.worker.length / 1024).toFixed(0)} KB inside it; single file ${size(dist + 'single/tessera.html')} (sha256 ${sha(dist + 'single/tessera.html')})`);
