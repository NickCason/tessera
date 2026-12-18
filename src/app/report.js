// The quality report: a test record of the scan test, ScanLab and the link check for one code, on a sheet
// of the press's own. The browser prints it, so "Save as PDF" in its print dialog makes the file. The tally
// and the result marks are written here, from the rows.

const esc = (s) => String(s).replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' }[c]));
// A link may break after :// and - or _, and before / . ? # & = (never inside a word), as on the page.
const breakable = (s) => String(s).split(/(?<=:\/\/)|(?<![:/])(?=\/)|(?=[.?#&=])|(?<=[-_])/).map(esc).join('<wbr>');

// The page's font faces only (its type comes along; its layout does not).
function fontCSS() {
  const out = [];
  for (const sheet of document.styleSheets) {
    try {
      for (const r of sheet.cssRules) {
        if (!(r instanceof CSSFontFaceRule)) continue;
        let text = r.cssText;
        // a linked sheet's addresses are relative to it, not to the report
        if (sheet.href) text = text.replace(/url\((['"]?)(?!data:|blob:|https?:|#)([^'")]+)\1\)/g, (all, q, u) => `url("${new URL(u, sheet.href).href}")`);
        out.push(text);
      }
    } catch { /* a sheet that cannot be read */ }
  }
  return out.join('\n');
}

const BRAND = `<svg width="26" height="26" viewBox="0 0 55 55" aria-hidden="true"><path fill="#000000" d="M0 0h17v17h-17ZM19 0h17v17h-17ZM38 0h17v17h-17ZM19 19h17v17h-17ZM19 38h17v17h-17Z"/><path fill="#D10070" d="M38 38h17v17h-17Z"/></svg>`;
const WORD = { pass: 'Pass', fail: 'Fail', 'not-run': 'Not run' };

function tally(rows) {
  const n = (k) => rows.filter((x) => x.result === k).length;
  const pass = n('pass'), fail = n('fail'), skip = n('not-run');
  const parts = [`${pass} of ${rows.length} steps pass`];
  if (fail) parts.push(`${fail} ${fail === 1 ? 'fails' : 'fail'}`);
  if (skip) parts.push(`${skip} not run`);
  return { text: parts.join('; ') + '.', clean: !fail && !skip };
}

const CSS = `
  @page { size: Letter; margin: 16mm 15mm 20mm 15mm; }
  * { box-sizing: border-box; }
  html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { margin: 0; background: #fff; color: #000; font: 400 10pt/1.4 'Archivo Variable', 'Archivo', 'Helvetica Neue', Arial, sans-serif; }
  .r-head { display: grid; grid-template-columns: auto 1fr auto; gap: 4mm; align-items: start; border-bottom: 2.5pt solid #000; padding-bottom: 4mm; }
  .r-label { font-size: 9pt; font-stretch: 85%; color: #3B4046; }
  h1 { margin: 1mm 0 0; font-size: 19pt; line-height: 1.1; font-weight: 820; font-stretch: 110%; letter-spacing: -0.01em; overflow-wrap: anywhere; }
  .r-ref { text-align: right; font-stretch: 85%; font-variant-numeric: tabular-nums; }
  .r-ref b { display: block; font-size: 12pt; font-weight: 760; }
  .r-ref span { display: block; color: #3B4046; }
  .r-meta { display: grid; grid-template-columns: repeat(3, 1fr); gap: 3mm 6mm; margin: 5mm 0; }
  .r-meta div { display: grid; gap: 0.5mm; border-top: 0.75pt solid #D2D6DA; padding-top: 1.5mm; }
  .r-meta span:first-child { font-size: 8.5pt; font-stretch: 85%; color: #3B4046; }
  .r-meta span:last-child { overflow-wrap: anywhere; }
  .r-code { display: grid; grid-template-columns: auto 1fr; gap: 6mm; align-items: center; margin: 2mm 0 5mm; break-inside: avoid; }
  .r-code svg { width: 44mm; height: auto; display: block; }
  .r-code p { margin: 0; color: #3B4046; max-width: 95mm; }
  .r-tally { margin: 0 0 3mm; font-size: 12pt; font-weight: 760; font-stretch: 90%; display: flex; align-items: center; gap: 3mm; }
  .r-tally::before { content: ''; width: 4mm; height: 4mm; background: var(--t); }
  table { width: 100%; border-collapse: collapse; font-size: 9pt; }
  th { text-align: left; font-weight: 700; font-stretch: 85%; border-bottom: 1.5pt solid #000; padding: 1.5mm 2mm 1.5mm 0; vertical-align: bottom; }
  td { border-bottom: 0.75pt solid #D2D6DA; padding: 1.8mm 2mm 1.8mm 0; vertical-align: top; }
  tr { break-inside: avoid; }
  td:first-child { font-variant-numeric: tabular-nums; font-stretch: 85%; width: 9mm; }
  .r-sub { color: #3B4046; font-size: 8.5pt; }
  .r-res { display: inline-block; padding: 0.4mm 2mm; font-weight: 700; font-stretch: 85%; white-space: nowrap; border: 1pt solid #000; }
  tr[data-result="pass"] .r-res { background: #0094D4; border-color: #0094D4; color: #fff; }
  tr[data-result="fail"] .r-res { background: #D10070; border-color: #D10070; color: #fff; }
  tr[data-result="not-run"] .r-res { color: #3B4046; border-style: dashed; }
  .r-foot { margin-top: 6mm; border-top: 0.75pt solid #000; padding-top: 2mm; display: flex; gap: 6mm; font-size: 8.5pt; font-stretch: 85%; color: #3B4046; }
  .r-foot span:first-child { color: #000; font-weight: 700; margin-right: auto; }
`;

// r: { label, title, ref: [code, detail, when], meta: [[label, value]], rows: [{ step, what, how, expected,
// seen, result, by }], codeSVG, caption, foot: [..] }. result: 'pass' | 'fail' | 'not-run'.
export function reportHTML(r) {
  const t = tally(r.rows);
  const rows = r.rows.map((x) => `<tr data-result="${x.result}"><td>${esc(x.step)}</td><td>${esc(x.what)}${x.how ? `<br><span class="r-sub">${esc(x.how)}</span>` : ''}</td><td>${esc(x.expected)}</td><td>${esc(x.seen)}</td><td><span class="r-res">${WORD[x.result] || esc(x.result)}</span></td><td>${esc(x.by)}</td></tr>`).join('\n');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<title>${esc(r.ref[0])} ${esc(r.label)}: ${esc(r.title)}</title>
<style>${fontCSS()}</style>
<style>${CSS}</style></head><body>
<article class="r-sheet">
  <header class="r-head">
    ${BRAND}
    <div><span class="r-label">${esc(r.label)}</span><h1>${breakable(r.title)}</h1></div>
    <p class="r-ref"><b>${esc(r.ref[0])}</b><span>${esc(r.ref[1])}</span><span>${esc(r.ref[2])}</span></p>
  </header>
  <div class="r-meta">
${r.meta.map(([k, v]) => `    <div><span>${esc(k)}</span><span>${breakable(v)}</span></div>`).join('\n')}
  </div>
  <div class="r-code">${r.codeSVG.replace(/width="[^"]*" height="[^"]*"/, '')}<p>${esc(r.caption)}</p></div>
  <p class="r-tally" style="--t:${t.clean ? '#0094D4' : '#D10070'}">${esc(t.text)}</p>
  <table>
    <thead><tr><th scope="col">Step</th><th scope="col">What is done</th><th scope="col">Expected</th><th scope="col">Seen</th><th scope="col">Result</th><th scope="col">By</th></tr></thead>
    <tbody>
${rows}
    </tbody>
  </table>
  <footer class="r-foot">${r.foot.map((f) => `<span>${esc(f)}</span>`).join('')}</footer>
</article>
</body></html>`;
}

// Print the report from a frame of its own (nothing leaves the browser); resolves once it is on screen
// for the print dialog. The frame stays until the next report, so a test can read it.
export function printReport(html) {
  document.querySelectorAll('iframe.qr-report').forEach((f) => f.remove());
  const frame = document.createElement('iframe');
  frame.className = 'qr-report';
  frame.title = 'Quality report';
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:8.5in;height:11in;border:0;opacity:0;pointer-events:none;z-index:-1';
  return new Promise((resolve) => {
    frame.addEventListener('load', async () => {
      const doc = frame.contentDocument;
      try { await doc.fonts.ready; } catch { /* fonts are a nicety */ }
      frame.contentWindow.focus();
      frame.contentWindow.print();
      resolve(doc);
    }, { once: true });
    frame.srcdoc = html;
    document.body.append(frame);
  });
}
