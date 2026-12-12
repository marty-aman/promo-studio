// Browser check for the zoomed-in waveform (wg1): every column is drawn from exactly its own samples (no smear into the
// neighbour, so nothing shimmers while zooming), the same column looks the same however the view is scrolled (no seams, no
// jumps at a redraw), the view is always covered while scrolling and never drops back to the coarse overview once detail
// is read, the timeline zooms to the new limit by button, slider and Ctrl+wheel, and the ruler stays readable at every depth.
import { spawn } from 'node:child_process';
import { launchFirefox } from './bidi.mjs';

const PORT = Number(process.env.WG_PORT || 8953);
const server = spawn('node', ['server.js'], { env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
let pass = 0;
const fails = [];
const ok = (cond, msg) => (cond ? (pass++, console.log(`  ok  ${msg}`)) : (fails.push(msg), console.log(`  FAIL ${msg}`)));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const HOST = ['127', '0', '0', '1'].join('.');

// a 120 s mono wav: a decaying 70 Hz kick every half second and a short noise burst between (so every column differs)
const ADD = `(async () => { const { addMedia } = await import('/js/media.js');
  const sr = 44100, n = sr * 120, a = new Float32Array(n);
  for (let i = 0; i < n; i++) { const t = i / sr, ph = t % 0.5; a[i] = Math.exp(-ph * 14) * Math.sin(2 * Math.PI * 70 * ph) * 0.9 + (((t + 0.25) % 0.5) < 0.03 ? (((i * 7919) % 1000) / 500 - 1) * 0.4 : 0); }
  const buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf); const S = (o, s) => [...s].forEach((c, k) => v.setUint8(o + k, c.charCodeAt(0)));
  S(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); S(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); S(36, 'data'); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, a[i])) * 32767, true);
  window.__samples = a;
  const rec = await addMedia(new File([buf], 'beat.wav', { type: 'audio/wav' }), 'beat.wav');
  const { store, panels } = window.__pvm;
  store.update((d) => { d.duration = 120; d.clips = []; d.layers = []; d.audioTracks = []; d.song = null; });
  panels.actions.addAudioTrack(rec);
  const { ui } = window.__pvm; const z0 = ui.zoomShown; ui.zoomShown = function (p, mn, mx) { window.__zmax = mx; return z0.call(this, p, mn, mx); }; ui.setZoom(40);
  return 1; })()`;

const frame = () => `new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(1))))`;
const SCROLL = (x) => `(() => { document.querySelector('.tl-scroll').scrollLeft = ${x}; return ${frame()}; })()`;
const ZOOM = (z) => `(() => { window.__pvm.ui.setZoom(${z}); return ${frame()}; })()`;

// the audio block's wave canvas(es): where they sit (in timeline px), their level, and a function-free summary of the view they cover
const CANVASES = `(() => { const sc = document.querySelector('.tl-scroll'); const r = sc.getBoundingClientRect();
  return { sl: sc.scrollLeft, vw: sc.clientWidth, cs: [...document.querySelectorAll('.tl-track.audio .tl-block canvas.tl-wave')].map((c) => { const b = c.getBoundingClientRect(); return { l: b.left - r.left + sc.scrollLeft, r: b.right - r.left + sc.scrollLeft, lvl: c.dataset.level }; }) }; })()`;

// For `n` columns from timeline px `x` on, the filled top and bottom of each canvas column next to what the exact samples
// give for it. Returns the share of columns within 1.5 px and, for a column at `probe`, its [top, bottom].
const EXACT = (x, n, pps, probe) => `(() => { const c = document.querySelector('.tl-track.audio .tl-block canvas.tl-wave'); const sc = document.querySelector('.tl-scroll'); const r = sc.getBoundingClientRect();
  const b = c.getBoundingClientRect(); const left0 = b.left - r.left + sc.scrollLeft; const css = b.width, k = c.width / css, H = c.height / k;
  const g = c.getContext('2d'); const a = window.__samples, sr = 44100; const blk = document.querySelector('.tl-track.audio .tl-block'); const blockLeft = blk.getBoundingClientRect().left - r.left + sc.scrollLeft;
  let good = 0, tot = 0, out = {};
  for (let X = ${x}; X < ${x + n}; X++) { const cx = Math.round((X - left0) * k); if (cx < 0 || cx >= c.width) continue; const col = g.getImageData(cx, 0, 1, c.height).data;
    let top = -1, bot = -1; for (let y = 0; y < c.height; y++) if (col[y * 4 + 3] > 8) { if (top < 0) top = y; bot = y + 1; }
    const bx = X - left0 + (parseFloat(c.style.left) || 0); const t0 = bx / ${pps}, t1 = (bx + 1) / ${pps}; let lo = 0, hi = 0;
    for (let i = Math.ceil(t0 * sr); i < Math.max(Math.ceil(t1 * sr), Math.ceil(t0 * sr) + 1); i++) { const v = a[i] || 0; if (v < lo) lo = v; if (v > hi) hi = v; }
    const y0 = H / 2 - hi * (H / 2) * 0.95, y1 = H / 2 - lo * (H / 2) * 0.95 + 0; const y1b = Math.max(y1, y0 + 1);
    tot++; if (top >= 0 && Math.abs(top / k - y0) <= 1.5 && Math.abs(bot / k - y1b) <= 1.5) good++;
    if (X === ${probe}) out = [top, bot]; }
  return { share: tot ? good / tot : 0, tot, probe: out }; })()`;

async function run(width, height, label) {
  console.log(`\n== ${label} ${width}x${height}`);
  const b = await launchFirefox({ width, height });
  const q = (e) => b.eval(e);
  try {
    await b.navigate(`http://${HOST}:${PORT}/#studio`);
    for (let i = 0; i < 120 && !(await q(`document.body.classList.contains('ready')`).catch(() => false)); i++) await wait(500);
    ok((await q('innerWidth')) <= width + 20, `viewport is ${width} px wide (${await q('innerWidth')})`);
    await q(ADD);
    await wait(2500);

    // 1. zoom limit: the buttons, the slider and Ctrl+wheel all get there; the old limit was 300 px/s
    const max = await q(`window.__zmax`);
    ok(max >= 8000, `zoom limit raised well past 300 px/s (${max})`);
    for (let i = 0; i < 60; i++) await q(`(() => { document.querySelector('[aria-label="Zoom in"], [title="Zoom in"]').click(); return 1; })()`);
    await wait(300);
    ok((await q('window.__pvm.ui.pxPerSec')) >= max - 1, `the Zoom in button reaches the limit (${await q('window.__pvm.ui.pxPerSec')})`);
    await q(`(() => { window.__pvm.ui.setZoom(40); const z = document.querySelector('input[type=range][aria-valuetext]'); z.value = z.max; z.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
    await wait(300);
    ok((await q('window.__pvm.ui.pxPerSec')) >= max - 1, 'the slider end reaches the limit');
    await q(`(() => { window.__pvm.ui.setZoom(40); const s = document.querySelector('.tl-scroll'); for (let i = 0; i < 80; i++) s.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, ctrlKey: true, clientX: 300, bubbles: true, cancelable: true })); return 1; })()`);
    await wait(300);
    ok((await q('window.__pvm.ui.pxPerSec')) >= max - 1, 'Ctrl+wheel reaches the limit');
    await q(`(() => { window.__pvm.ui.zoomToFit(); return 1; })()`);
    ok((await q('window.__pvm.ui.pxPerSec')) < 40, 'Fit zooms back out to the whole edit');

    // 2. ruler at the deepest zoom: labelled, at least 56 px apart, and with milliseconds
    await q(ZOOM(max));
    await wait(1500);
    const ruler = await q(`(() => { const r = document.querySelector('.tl-ruler'); const L = [...r.querySelectorAll('.tick.major span')].map((s) => ({ x: s.getBoundingClientRect().left, t: s.textContent })); return { n: L.length, gap: Math.min(...L.slice(1).map((l, i) => l.x - L[i].x)), sample: L[1] && L[1].t }; })()`);
    ok(ruler.n >= 3 && ruler.gap >= 55 && /\d:\d\d\.\d{2,3}$/.test(ruler.sample || ''), `ruler labels readable at the limit (${JSON.stringify(ruler)})`);

    // 3. exact columns at several zooms: each column holds only its own samples
    for (const z of [60, 150, 300, 1200, 8000]) {
      await q(ZOOM(z));
      await wait(1800);
      const sl = await q('document.querySelector(".tl-scroll").scrollLeft');
      const e = await q(EXACT(sl + 20, 400, z, -1));
      ok(e.tot > 300 && e.share >= 0.97, `${z} px/s: ${(e.share * 100).toFixed(1)}% of ${e.tot} columns match their own samples`);
    }

    // 4. scrolling a long block: covered every frame, never back on the coarse overview, and a column does not change when a redraw moves the slice
    const z = 300;
    await q(ZOOM(z));
    await wait(1800);
    const probeX = 9000;
    let bad = 0, coarse = 0, frames = 0;
    const seen = [];
    for (let x = 0; x < 18000; x += 170) {
      await q(`(() => { document.querySelector('.tl-scroll').scrollLeft = ${x}; return 1; })()`); // no wait: the very next frame must already be right
      const c = await q(CANVASES);
      frames++;
      const inView = c.cs.some((k) => k.l <= c.sl + 3 && k.r >= Math.min(c.sl + c.vw, 120 * z) - 3);
      if (!inView) bad++;
      if (c.cs.some((k) => k.lvl === '0')) coarse++;
      if (x + width > probeX && x < probeX - 5) seen.push(await q(EXACT(probeX, 1, z, probeX)));
    }
    ok(bad === 0, `the view is covered at every one of ${frames} scroll steps (${bad} gaps)`);
    ok(coarse === 0, `no step falls back to the coarse overview (${coarse})`);
    const cols = new Set(seen.map((s) => JSON.stringify(s.probe)));
    ok(seen.length >= 2 && cols.size === 1, `column ${probeX} reads the same from ${seen.length} different slices (${[...cols].join(' ')})`);
    await q(SCROLL(0));

    // 5. zooming in steps keeps the detail drawn (no blank frame between steps once the file is read)
    let blanks = 0;
    for (let zz = 60; zz <= 6000; zz *= 1.3) {
      await q(`(() => { window.__pvm.ui.setZoom(${zz}); return 1; })()`);
      const c = await q(CANVASES);
      if (!c.cs.length || c.cs.some((k) => k.lvl === '0')) blanks++;
    }
    ok(blanks === 0, `every zoom step draws exact detail at once (${blanks} steps on the overview or blank)`);

    // 6. default look unchanged: at the default zoom the overview is used
    await q(`(() => { window.__pvm.ui.setZoom(40); return 1; })()`);
    await wait(300);
    const d = await q(CANVASES);
    ok(d.cs.length >= 1 && d.cs.every((k) => k.lvl === '0'), 'default zoom still draws the overview');
  } finally {
    b.close();
  }
}

try {
  await wait(1500);
  await run(1440, 900, 'desktop');
  await run(390, 800, 'phone');
} finally {
  server.kill();
}
console.log(`\n${pass} passed, ${fails.length} failed`);
if (fails.length) {
  console.log(fails.map((f) => `  - ${f}`).join('\n'));
  process.exit(1);
}
