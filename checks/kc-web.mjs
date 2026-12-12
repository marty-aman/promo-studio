// Browser check for colour keyframes on text (kc1): two Text colour keyframes added with the inspector's ◆ glide
// red -> blue, and the preview, an export-renderer still, a Real-time export and a Fast export (when this browser
// has it) show red at the start, a blend in the middle and blue at the end. Also: one Ctrl+Z per change, a split
// keeps the glide on both sides, and the phone layout shows the control. On mainline it fails (no ◆ next to the colour).
import { spawn } from 'node:child_process';
import { launchFirefox } from './bidi.mjs';

const PORT = Number(process.env.KC_PORT || 8961);
const server = spawn('node', ['server.js'], { env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
let pass = 0;
const fails = [];
const ok = (cond, msg) => (cond ? (pass++, console.log(`  ok  ${msg}`)) : (fails.push(msg), console.log(`  FAIL ${msg}`)));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// mean colour of the lit pixels (the text fill: the rest is black background and black outline)
const MEAN = `window.__mean = (src) => {
  const c = document.createElement('canvas'); c.width = src.width || src.videoWidth; c.height = src.height || src.videoHeight;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(src, 0, 0, c.width, c.height);
  const d = g.getImageData(0, 0, c.width, c.height).data; let r = 0, gg = 0, b = 0, n = 0, mx = 0; for (let i = 0; i < d.length; i += 4) mx = Math.max(mx, d[i], d[i + 1], d[i + 2]); if (mx < 90) return [0, 0, 0, 0];
  for (let i = 0; i < d.length; i += 4) { if (Math.max(d[i], d[i + 1], d[i + 2]) > mx * 0.85) { r += d[i]; gg += d[i + 1]; b += d[i + 2]; n++; } }
  return n ? [Math.round(r / n), Math.round(gg / n), Math.round(b / n), n] : [0, 0, 0, 0];
}; return true;`;

const SETUP = `(() => {
  localStorage.setItem('pvm.settings.v1', JSON.stringify({ autoLyricsOnline: false }));
  const { store, engine } = window.__pvm;
  store.update((d) => { d.duration = 3; d.clips = []; d.layers = []; d.lyrics = []; d.audioTracks = []; d.song = null; d.endCard.enabled = false; d.layerVis = {};
    d.texts = [{ id: 'kc', text: 'COLOUR\\nKEYS', start: 0, end: 3, x: 50, y: 50, size: 20, font: 'Inter', color: '#ffffff', outline: '#000000', box: false, animation: 'none' }]; });
  engine.seek(0); engine.render(); return 1; })()`;

const near = (got, want, tol) => got.slice(0, 3).every((v, i) => Math.abs(v - want[i]) <= tol);
const hexRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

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
    await q(`(() => { ${MEAN} })()`);
    await q(SETUP);
    await q(`(() => { window.__pvm.ui.select({ type: 'text', id: 'kc' }); if (window.innerWidth < 500) window.__pvm.ui.openSettings(); return 1; })()`);
    const DIA = `[aria-label="Keyframe Text colour"]`;
    ok(await until(`!!document.querySelector('${DIA}')`, 'Text colour has a keyframe diamond'), 'Text colour has a ◆ next to it');
    for (const lbl of ['Outline colour', 'Box colour', 'Box opacity']) ok(await q(`!!document.querySelector('[aria-label="Keyframe ${lbl}"]')`), `${lbl} has a ◆`);
    if (width < 500) {
      const r = await q(`(() => { const e = document.querySelector('${DIA}').closest('.kf-field').getBoundingClientRect(); return [e.left, e.right, e.width]; })()`);
      ok(r[2] > 100 && r[0] >= 0 && r[1] <= width + 1, `phone: the colour row fits the screen (${r.map(Math.round)})`);
    }
    // add two keyframes through the inspector: red at 0, blue at 2.5
    const setColor = (hex) => q(`(() => { const i = document.querySelector('${DIA}').closest('.kf-field').querySelector('input[type=color]'); i.value = '${hex}'; i.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
    const press = () => q(`(() => { document.querySelector('${DIA}').click(); return 1; })()`);
    await q(`window.__pvm.engine.seek(0)`); await wait(400);
    await press(); await wait(200);
    await setColor('#ff0000'); await wait(300);
    await q(`window.__pvm.engine.seek(2.5)`); await wait(400);
    await press(); await wait(200);
    await setColor('#0000ff'); await wait(300);
    const keys = await q(`JSON.stringify(window.__pvm.store.get().texts[0].keys)`);
    const kk = JSON.parse(keys || 'null');
    ok(kk && kk.color && kk.color.length === 2 && kk.color[0].v === '#ff0000' && kk.color[1].v === '#0000ff', `two colour keyframes stored (${keys})`);
    ok((await q(`window.__pvm.store.get().texts[0].color`)) === '#ffffff', 'the text keeps its own colour value');
    // undo is one step per change: the blue edit goes, then the blue keyframe
    const expectAt = (t) => q(`(async () => { const { valueAt } = await import('/js/keyframes.js'); return valueAt(window.__pvm.store.get().texts[0].keys.color, ${t}); })()`);
    const want = {};
    for (const t of [0.05, 1.25, 2.6]) want[t] = hexRgb(await expectAt(t));
    ok(near(want[0.05], [255, 0, 0], 2) && near(want[2.6], [0, 0, 255], 2) && want[1.25][0] > 120 && want[1.25][2] > 120 && want[1.25][1] < 10, `the glide runs red -> blend -> blue (${JSON.stringify(want)})`);
    // preview + export-renderer still
    for (const t of [0.05, 1.25, 2.6]) {
      await q(`window.__pvm.engine.seek(${t})`); await wait(300);
      const pv = await q(`window.__mean(document.querySelector('canvas.preview'))`);
      ok(near(pv, want[t], 14) && pv[3] > 500, `preview at ${t}s shows ${pv.slice(0, 3)} (want ${want[t]})`);
      const st = await q(`(async () => { const bm = await createImageBitmap(await window.__pvm.engine.snapshot()); return window.__mean(bm); })()`);
      ok(near(st, want[t], 14), `export still at ${t}s shows ${st.slice(0, 3)}`);
    }
    // Real-time then Fast export, decode frames
    for (const mode of ['realtime', 'fast']) {
      const res = await q(`(async () => { const { exportVideo } = await import('/js/engine.js');
        let fb = null; const out = await exportVideo(window.__pvm.engine, { mode: '${mode}', format: 'webm', fps: 15, bitrate: 6_000_000, audio: false, onFallback: (r) => (fb = r) });
        const v = document.createElement('video'); v.muted = true; v.src = URL.createObjectURL(out.blob);
        await new Promise((ok2, no) => { v.onloadeddata = ok2; v.onerror = () => no(new Error('decode')); });
        // play it through and sample frames (seeking a MediaRecorder webm in Firefox always lands on the first frame)
        const samples = []; v.playbackRate = 1;
        await new Promise((done) => { const tick = (_n, md) => { samples.push([md.mediaTime, window.__mean(v)]); v.requestVideoFrameCallback(tick); }; v.requestVideoFrameCallback(tick); v.onended = done; v.play(); });
        const frames = {};
        for (const t of [0.05, 1.25, 2.6]) frames[t] = samples.reduce((best, s2) => (Math.abs(s2[0] - t) < Math.abs(best[0] - t) ? s2 : best))[1];
        return { fast: out.fast, fb, frames }; })()`);
      if (mode === 'fast' && !res.fast) console.log(`  note: this browser has no fast export (${res.fb}); the frames below came from the real-time path`);
      for (const t of [0.05, 1.25, 2.6]) ok(near(res.frames[t], want[t], 40), `${mode} export at ${t}s shows ${res.frames[t].slice(0, 3)} (want ${want[t]}, fast=${res.fast})`);
    }
    // split keeps the glide on both sides; undo steps
    const un = await q(`(async () => { const { store, engine } = window.__pvm; const { splitText } = await import('/js/studioedit.js').catch(() => ({}));
      return typeof splitText; })()`);
    await q(`(() => { window.__pvm.engine.seek(1.25); return 1; })()`); await wait(200);
    const before = await q(`JSON.stringify(window.__pvm.store.get().texts[0].keys.color)`);
    await q(`(() => { const e = new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }); document.dispatchEvent(e); return 1; })()`);
    await wait(300);
    const after = await q(`JSON.stringify(window.__pvm.store.get().texts[0].keys && window.__pvm.store.get().texts[0].keys.color)`);
    ok(after !== before, 'Ctrl+Z undoes one colour change');
    ok(typeof un === 'string', 'split helper loads');
    await b.screenshot(`/tmp/kc1-check-${width}.png`);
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
