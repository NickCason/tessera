// Tessera's own small kit: the few things the app needs from a UI library, with the signatures the app
// already calls (icon, mount, toast, uploadFiles, countTo, openDialog, closeDialog, busy). No dependencies.

// Icons: 24-unit grid, 2-unit square-ended strokes, drawn like a press operator's marks. Each is SVG path data.
const ICONS = {
  download: 'M12 4v11M7 10l5 5 5-5M5 20h14',
  upload: 'M12 20V9M7 14l5-5 5 5M5 4h14',
  refresh: 'M20 7h-6M20 7V1M20 7a8 8 0 1 0 1 7',
  star: 'M12 3l2.7 5.6 6.1.8-4.4 4.3 1 6.1L12 17l-5.4 2.8 1-6.1-4.4-4.3 6.1-.8z',
  search: 'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.5 15.5L21 21',
  history: 'M4 12a8 8 0 1 0 2.3-5.6M4 3v4h4M12 8v4l3 2',
  close: 'M5 5l14 14M19 5L5 19',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  photo: 'M3 6h18v13H3zM3 15l5-5 5 5 3-3 5 5M15.5 9.5h.01',
  drawing: 'M4 20l4-1 11-11-3-3L5 16zM14 7l3 3',
  video: 'M3 6h13v12H3zM16 10l5-3v10l-5-3',
  zip: 'M6 3h9l4 4v14H6zM11 3v2M11 7v2M11 11v2M10 15h2v3h-2z',
  pdf: 'M6 3h9l4 4v14H6zM15 3v4h4M9 13h6M9 17h6',
  csv: 'M4 4h16v16H4zM4 9h16M4 14h16M10 4v16',
  print: 'M7 8V3h10v5M5 8h14v8h-3M8 13h8v8H8zM5 16H3V8',
  report: 'M6 3h12v18H6zM9 8h6M9 12h6M9 16h3',
  inspection: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM16 16l5 5M8 11l2 2 4-4',
  delete: 'M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14',
  'arrow-down': 'M12 4v16M6 14l6 6 6-6',
  camera: 'M3 7h4l2-3h6l2 3h4v13H3zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  check: 'M4 12l5 5L20 6',
  cross: 'M6 6l12 12M18 6L6 18',
  pen: 'M15 4l5 5L9 20H4v-5z',
  wave: 'M2 9c3.3-4 6.7-4 10 0s6.7 4 10 0M2 16c3.3-4 6.7-4 10 0s6.7 4 10 0',
};
export function icon(name, { size = 18 } = {}) {
  const d = ICONS[name] || ICONS.check;
  return `<svg class="st-i" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" `
    + `stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" focusable="false"><path d="${d}"/></svg>`;
}

// Toggle buttons (aria-pressed): a press flips the state and says so with st:toggle. Upload areas take drops.
export function mount(root = document) {
  for (const b of root.querySelectorAll('button[aria-pressed]:not([data-st-mounted])')) {
    b.dataset.stMounted = '';
    b.addEventListener('click', () => {
      const pressed = b.getAttribute('aria-pressed') !== 'true';
      b.setAttribute('aria-pressed', String(pressed));
      b.dispatchEvent(new CustomEvent('st:toggle', { detail: { pressed }, bubbles: true }));
    });
  }
  for (const z of root.querySelectorAll('.st-drop:not([data-st-mounted])')) {
    z.dataset.stMounted = '';
    const input = z.querySelector('input[type="file"]');
    const name = z.querySelector('.st-drop__files');
    const show = () => { if (name) name.textContent = uploadFiles(z).map((f) => f.name).join(', ') || ''; };
    input.addEventListener('change', () => { if (!z._fromDrop) z._dropped = null; show(); });
    z.addEventListener('dragover', (e) => { e.preventDefault(); z.classList.add('is-over'); });
    z.addEventListener('dragleave', () => z.classList.remove('is-over'));
    z.addEventListener('drop', (e) => {
      e.preventDefault(); z.classList.remove('is-over');
      if (!e.dataTransfer || !e.dataTransfer.files.length) return;
      z._dropped = [...e.dataTransfer.files];
      show();
      z._fromDrop = true;                          // the change this sends is the drop's: its files stay
      try { input.dispatchEvent(new Event('change', { bubbles: true })); } finally { z._fromDrop = false; }
    });
  }
}
// The files an upload area holds: dropped ones first, else the input's.
export function uploadFiles(zone) {
  if (!zone) return [];
  if (zone._dropped && zone._dropped.length) return zone._dropped;
  const input = zone.querySelector('input[type="file"]');
  return input ? [...input.files] : [];
}

// One toast at a time, bottom left; it says what just happened, then goes.
let toastEl = null, toastTimer = 0;
export function toast(message, { ms = 4200 } = {}) {
  if (!toastEl) {
    toastEl = document.createElement('div');
    toastEl.className = 'st-toast';
    toastEl.setAttribute('role', 'status');
    toastEl.setAttribute('aria-live', 'polite');
    document.body.append(toastEl);
  }
  toastEl.textContent = message;
  toastEl.classList.add('is-on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('is-on'), ms);
}

// A number counting to its new value (instantly when motion is reduced).
export function countTo(el, to, { ms = 400 } = {}) {
  const from = Number(el.textContent) || 0;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || from === to) { el.textContent = String(to); return; }
  const t0 = performance.now();
  const step = (now) => {
    const k = Math.min(1, (now - t0) / ms), e = 1 - (1 - k) * (1 - k);
    el.textContent = String(Math.round(from + (to - from) * e));
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

export function openDialog(sel) { const d = document.querySelector(sel); if (d && !d.open) d.showModal(); }
export function closeDialog(sel) { const d = document.querySelector(sel); if (d && d.open) d.close(); }

// A button busy while its work runs: disabled, marked, restored after.
export async function busy(button, work) {
  button.disabled = true;
  button.classList.add('is-busy');
  button.setAttribute('aria-busy', 'true');
  try { return await work(); } finally {
    button.disabled = false;
    button.classList.remove('is-busy');
    button.removeAttribute('aria-busy');
  }
}
