// Browser check for the opening hook in headless Firefox: node checks/hook-web.mjs
// At 1440 and 390 px: None (the default) leaves frames identical, Punch zoom scales the first frames per its curve,
// frames after the hook's seconds equal the no-hook render, an exported range starts the hook at its own start,
// the Look tab control stores the hook with one undo step, and the ruler shows its span.
import { spawn } from 'node:child_process';
import { launchFirefox } from './bidi.mjs';

const PORT = 8793;
const server = spawn('node', ['server.js'], { env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
let pass = 0;
const fails = [];
const ok = (cond, msg) => (cond ? (pass++, console.log(`  ok  ${msg}`)) : (fails.push(msg), console.log(`  FAIL ${msg}`)));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// render the project at t in a fresh canvas; returns { hash, box } where box is the width of the non-background pixels
const RENDER = `(async () => {
  const { renderFrame } = await import('/js/renderer.js');
  const { newText } = await import('/js/state.js');
  const { hookFx, hookOrigin } = await import('/js/openinghook.js');
  const { store, engine } = window.__pvm;
  window.__r = async (t, from = 0, hook) => {
    const p = structuredClone(store.get());
    if (hook === null) delete p.hook;
    else if (hook) p.hook = hook;
    const c = document.createElement('canvas');
    c.width = 360; c.height = 640;
    const g = c.getContext('2d');
    renderFrame(g, c.width, c.height, p, t, { ...engine.env(false), hookFrom: hookOrigin(p, from) });
    const d = g.getImageData(0, 0, c.width, c.height).data;
    let h = 2166136261, minx = 1e9, maxx = -1;
    for (let i = 0; i < d.length; i += 4) {
      h = Math.imul(h ^ (d[i] | (d[i + 1] << 8) | (d[i + 2] << 16)), 16777619) >>> 0;
      if (d[i] > 200 && d[i + 1] > 200 && d[i + 2] > 200) { const x = (i / 4) % c.width; minx = Math.min(minx, x); maxx = Math.max(maxx, x); }
    }
    return { hash: h, w: maxx - minx };
  };
  window.__fx = hookFx;
  return true;
})()`;

async function run(width, height, label) {
  console.log(`\n== ${label} ${width}x${height}`);
  const b = await launchFirefox({ width, height });
  const q = (e) => b.eval(e);
  const until = async (expr, what, ms = 30000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      try { if (await q(expr)) return true; } catch { /* busy */ }
      await wait(250);
    }
    ok(false, `timeout: ${what}`);
    return false;
  };
  try {
    await b.navigate(`http://127.0.0.1:${PORT}/#studio`);
    await until(`document.body.classList.contains('ready')`, 'app ready', 60000);
    await q(RENDER);
    // a project with a big white text on black, 9:16 so the scale shows in the text's width
    await q(`(() => { const { store } = window.__pvm; store.update((d) => { d.aspect = '9:16'; d.background = '#000000'; d.duration = 12; d.endCard.enabled = false; d.texts = [{ id: 'hk', text: 'HOOK', start: 0, end: 12, x: 50, y: 50, size: 12, font: 'Montserrat', color: '#ffffff', outline: '#000000', box: false, anim: 'none' }]; delete d.hook; }); return 1; })()`);
    ok((await q(`'hook' in window.__pvm.store.get()`)) === false, 'a project starts with no hook');

    const base = {};
    for (const t of [0.1, 0.5, 1.5, 2.6, 4, 5.1]) base[t] = await q(`window.__r(${t}, 0, null)`);
    ok(base[0.5].w > 20, `the text is visible in the baseline (${base[0.5].w}px)`);
    const none = await q(`window.__r(0.5, 0, { type: 'none' })`);
    ok(none.hash === base[0.5].hash, 'None leaves the frame identical');

    const punch = await q(`({ type: 'punch', duration: 2.5, intensity: 1, easing: 'smooth', eachRange: true })`);
    for (const t of [0.1, 0.5, 1.5]) {
      const s = await q(`window.__fx(${JSON.stringify(punch)}, ${t}).s`);
      const f = await q(`window.__r(${t}, 0, ${JSON.stringify(punch)})`);
      const ratio = f.w / base[t].w;
      ok(Math.abs(ratio - s) < 0.03, `punch at ${t}s is scaled ${ratio.toFixed(3)} (curve ${s.toFixed(3)})`);
    }
    for (const t of [2.6, 4]) {
      const f = await q(`window.__r(${t}, 0, ${JSON.stringify(punch)})`);
      ok(f.hash === base[t].hash, `after the hook (${t}s) the frame equals the no-hook render`);
    }
    // an exported range starting at 5 plays the hook from 5: frame 5.1 with origin 5 = frame 0.1 with origin 0 (static content)
    const a = await q(`window.__r(0.1, 0, ${JSON.stringify(punch)})`);
    const r2 = await q(`window.__r(5.1, 5, ${JSON.stringify(punch)})`);
    ok(a.hash === r2.hash, 'a range starting at 5 s plays the hook from its own start');
    const off = await q(`window.__r(5.1, 5, ${JSON.stringify({ ...punch, eachRange: false })})`);
    ok(off.hash === base[5.1].hash, 'with the range switch off, a range at 5 s has no hook');
    // the engine hands the export's start to the renderer
    ok((await q(`(() => { const { engine, store } = window.__pvm; store.update((d) => (d.hook = ${JSON.stringify(punch)})); engine.exportFrom = 7; const f = engine.env(false).hookFrom; engine.exportFrom = null; return f; })()`)) === 7, 'exports pass their start as the hook origin');
    await q(`window.__pvm.store.update((d) => { delete d.hook; })`);

    // the Look tab control
    await q(`window.__pvm.ui.openTab('style')`);
    const sel = `[...document.querySelectorAll('section.sect')].find((s) => s.querySelector('h3') && s.querySelector('h3').textContent === 'Opening hook')`;
    await until(`!!(${sel})`, 'Opening hook section shows');
    ok((await q(`(${sel}).querySelector('select').value`)) === 'none', 'the control starts on None');
    ok(await q(`(${sel}).querySelector('.hook-body').hidden`), 'length and intensity are hidden while None');
    await q(`(() => { const s = (${sel}).querySelector('select'); s.value = 'punch'; s.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
    await until(`window.__pvm.store.get().hook && window.__pvm.store.get().hook.type === 'punch'`, 'picking Punch stores it');
    ok(await q(`window.__pvm.store.get().hook.duration === 2.5`), 'default length 2.5 s');
    ok(await q(`!(${sel}).querySelector('.hook-body').hidden`), 'length and intensity show once a hook is picked');
    ok(await q(`!!document.querySelector('.tl-ruler .tl-hook')`), 'the ruler shows the hook span');
    ok(await q(`(${sel}).scrollWidth <= (${sel}).clientWidth + 1`), 'the section does not overflow sideways');
    await q(`window.__pvm.engine.pause()`);
    await q(`window.__pvm.store.undo()`);
    ok(await q(`!('hook' in window.__pvm.store.get())`), 'one undo takes the hook away again');
    await q(`window.__pvm.store.redo()`);
    ok(await q(`window.__pvm.store.get().hook && window.__pvm.store.get().hook.type === 'punch'`), 'redo brings it back');
    ok(await q(`[...(${sel}).querySelectorAll('button')].some((x) => x.textContent.includes('Preview hook'))`), 'a Preview hook button exists');
  } finally {
    await b.close();
  }
}

try {
  await wait(1200);
  await run(1440, 900, 'desktop');
  await run(390, 844, 'phone');
} finally {
  server.kill();
}
console.log(`\n${pass} passed, ${fails.length} failed`);
if (fails.length) {
  console.log(fails.map((f) => ` - ${f}`).join('\n'));
  process.exit(1);
}
