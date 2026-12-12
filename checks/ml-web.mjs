// Browser check for multi-line text layers (ml1): a text typed with Enter between lines shows one row per line in the
// preview, in a still of the export renderer, in a Real-time export and in a Fast export (when this browser has the
// fast one), and the box, align and line spacing controls work. Run on mainline it fails (the lines run together).
import { spawn } from 'node:child_process';
import { launchFirefox } from './bidi.mjs';

const PORT = Number(process.env.ML_PORT || 8951);
const server = spawn('node', ['server.js'], { env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
let pass = 0;
const fails = [];
const ok = (cond, msg) => (cond ? (pass++, console.log(`  ok  ${msg}`)) : (fails.push(msg), console.log(`  FAIL ${msg}`)));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// rows of bright text in a canvas / image: runs of pixel rows that hold white pixels
const BANDS = `window.__bands = (src) => {
  const c = document.createElement('canvas'); c.width = src.width || src.videoWidth; c.height = src.height || src.videoHeight;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(src, 0, 0, c.width, c.height);
  const d = g.getImageData(0, 0, c.width, c.height).data; const rows = [];
  for (let y = 0; y < c.height; y++) { let n = 0; for (let x = 0; x < c.width; x++) { const i = (y * c.width + x) * 4; if (d[i] > 225 && d[i + 1] > 225 && d[i + 2] > 225) n++; } rows.push(n > 2); }
  let runs = 0, prev = false, minY = -1, maxY = -1; rows.forEach((r, y) => { if (r && !prev) runs++; if (r) { if (minY < 0) minY = y; maxY = y; } prev = r; });
  return { runs, minY, maxY, h: c.height };
}; return true;`;

const SETUP = (text, extra = '') => `(() => {
  localStorage.setItem('pvm.settings.v1', JSON.stringify({ autoLyricsOnline: false }));
  const { store, engine } = window.__pvm;
  store.update((d) => { d.duration = 3; d.clips = []; d.layers = []; d.lyrics = []; d.audioTracks = []; d.song = null; d.endCard.enabled = false; d.layerVis = {};
    d.texts = [{ id: 'ml', text: ${JSON.stringify(text)}, start: 0, end: 3, x: 50, y: 50, size: 9, font: 'Inter', color: '#ffffff', outline: '#000000', box: false, animation: 'none' ${extra} }]; });
  engine.seek(1); engine.render(); return 1; })()`;

async function run(width, height, label) {
  console.log(`\n== ${label} ${width}x${height}`);
  const b = await launchFirefox({ width, height });
  const q = (e) => b.eval(e);
  const until = async (expr, what, ms = 30000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) { try { if (await q(expr)) return true; } catch { /* busy */ } await wait(250); }
    ok(false, `timeout: ${what}`); return false;
  };
  try {
    await b.navigate(`http://127.0.0.1:${PORT}/#studio`);
    await until(`document.body.classList.contains('ready')`, 'app ready', 60000);
    await q(`(() => { ${BANDS} })()`);
    await q(SETUP('ONE\nTWO\nTHREE'));
    await wait(500);
    // 1. the preview canvas
    let r = await q(`window.__bands(document.querySelector('canvas.preview'))`);
    ok(r.runs === 3, `preview canvas shows 3 rows for a 3-line text (${r.runs})`);
    // 2. a still from the export renderer
    r = await q(`(async () => { const bm = await createImageBitmap(await window.__pvm.engine.snapshot()); return window.__bands(bm); })()`);
    ok(r.runs === 3, `export still shows 3 rows (${r.runs})`);
    // an old single-line text stays one row
    await q(SETUP('ONE TWO THREE'));
    r = await q(`(async () => { const bm = await createImageBitmap(await window.__pvm.engine.snapshot()); return window.__bands(bm); })()`);
    ok(r.runs === 1, `single-line text stays one row (${r.runs})`);
    // 3. the text box in the editor: Enter makes a new line, controls exist
    await q(SETUP('ONE\nTWO\nTHREE'));
    await q(`(() => { window.__pvm.ui.select({ type: 'text', id: 'ml' }); return 1; })()`);
    await until(`!!document.querySelector('textarea')`, 'text inspector open');
    const ui = await q(`(() => { const ta = [...document.querySelectorAll('textarea')].find((t) => /ONE/.test(t.value));
      ta.value = 'ONE\\nTWO\\nTHREE\\nFOUR'; ta.dispatchEvent(new Event('input', { bubbles: true }));
      const labels = [...document.querySelectorAll('label, .field')].map((l) => l.textContent);
      return { text: window.__pvm.store.get().texts[0].text, align: !!document.querySelector('[aria-label="Align"]'), spacing: labels.some((t) => /Line spacing/.test(t)) }; })()`);
    ok(ui.text === 'ONE\nTWO\nTHREE\nFOUR', 'the text box keeps typed line breaks');
    ok(ui.align && ui.spacing, `Align and Line spacing controls are in the inspector (${JSON.stringify(ui)})`);
    await q(`(() => { document.querySelector('[aria-label="Align"] [data-value="left"]').click(); return 1; })()`);
    await wait(300);
    ok((await q(`window.__pvm.store.get().texts[0].align`)) === 'left', 'Align left is saved on the text');
    // 4. Real-time export, then a Fast export: decode a frame and count the rows
    await q(SETUP('ONE\nTWO\nTHREE'));
    for (const mode of ['realtime', 'fast']) {
      const res = await q(`(async () => { const { exportVideo } = await import('/js/engine.js');
        let fb = null; const out = await exportVideo(window.__pvm.engine, { mode: '${mode}', format: 'webm', fps: 15, bitrate: 4_000_000, audio: false, onFallback: (r) => (fb = r) });
        const v = document.createElement('video'); v.muted = true; v.src = URL.createObjectURL(out.blob);
        await new Promise((ok2, no) => { v.onloadeddata = ok2; v.onerror = () => no(new Error('decode')); });
        v.currentTime = 1.0; await new Promise((ok2) => (v.onseeked = ok2)); await new Promise((r2) => setTimeout(r2, 200));
        return { fast: out.fast, fb, bands: window.__bands(v), size: out.blob.size }; })()`);
      if (mode === 'fast' && !res.fast) { console.log(`  note: this browser has no fast export (${res.fb}); the frame below came from the real-time path`); }
      ok(res.bands.runs === 3, `${mode} export frame shows 3 rows (${res.bands.runs}, fast=${res.fast}, ${res.size} bytes)`);
    }
    await b.screenshot(`/tmp/ml1-check-${width}.png`);
  } catch (e) {
    ok(false, `error: ${e.message}`);
  } finally {
    b.close();
  }
}

try {
  await wait(1500);
  await run(1440, 900, 'desktop');
  await run(390, 844, 'phone');
} finally {
  server.kill();
}
console.log(`\n${pass} passed, ${fails.length} failed`);
if (fails.length) { console.log(fails.map((f) => ` - ${f}`).join('\n')); process.exit(1); }
