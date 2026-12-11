// Browser check for the resizable layout in headless Firefox: node checks/resize-web.mjs
// At 1440 and 390 px, with real pointer input (mouse at 1440, touch at 390): drag every handle that exists in that layout
// (timeline height, names column, tool and settings panels, a layer row's bottom edge), use the arrow keys, Home/End and
// double-click on handles, reload and see the sizes come back, Reset layout puts everything back, and the clip drag,
// the layer reorder grip and scrubbing the ruler still work next to the handles. A fresh page has no rz classes and
// no row heights (nothing changes until a handle is used).
import { spawn } from 'node:child_process';
import { launchFirefox } from './bidi.mjs';

const PORT = Number(process.env.RZ_PORT || 8957);
const HOST = process.env.RZ_HOST || 'localhost';
const BASE = `http://${HOST}:${PORT}`;
const server = process.env.RZ_NO_SERVER ? null : spawn('node', ['server.js'], { env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
let pass = 0;
const fails = [];
const ok = (cond, msg) => (cond ? (pass++, console.log(`  ok  ${msg}`)) : (fails.push(msg), console.log(`  FAIL ${msg}`)));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const SETUP = `(() => { const { store } = window.__pvm; store.update((d) => {
  d.duration = 20; d.endCard.enabled = true;
  d.layers = [{ id: 'LA', type: 'video', name: 'Layer A', visible: true, clips: [] }, { id: 'LB', type: 'video', name: 'Layer B', visible: true, clips: [] }];
  d.texts = [{ id: 'tx1', text: 'HELLO', start: 2, end: 5, x: 50, y: 50, size: 9, font: 'Bebas Neue', color: '#fff', outline: '#000', box: false, anim: 'none' }];
}); return 1; })()`;

async function run(width, height, label, pointer) {
  console.log(`\n== ${label} ${width}x${height} (${pointer})`);
  const b = await launchFirefox({ width, height });
  const q = (e) => b.eval(e);
  const phone = width < 700;
  const until = async (expr, what, ms = 30000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) { try { if (await q(expr)) return true; } catch { /* busy */ } await wait(200); }
    ok(false, `timeout: ${what}`);
    return false;
  };
  const rect = (sel) => q(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })()`);
  const size = async (sel, dim) => Math.round((await rect(sel))[dim]);
  const act = (type, steps) => b.call('input.performActions', { context: b.context, actions: [{ type: 'pointer', id: 'p', parameters: { pointerType: type }, actions: steps }] });
  const drag = async (x0, y0, x1, y1, type = pointer) => {
    x1 = Math.min(width - 2, Math.max(1, x1));
    y1 = Math.min(height - 2, Math.max(1, y1));
    await act(type, [
      { type: 'pointerMove', x: Math.round(x0), y: Math.round(y0) }, { type: 'pointerDown', button: 0 },
      { type: 'pointerMove', x: Math.round((x0 + x1) / 2), y: Math.round((y0 + y1) / 2), duration: 60 },
      { type: 'pointerMove', x: Math.round(x1), y: Math.round(y1), duration: 60 }, { type: 'pointerUp', button: 0 },
    ]);
    await wait(250);
  };
  const center = async (sel) => { const r = await rect(sel); return { x: r.x + r.w / 2, y: r.y + r.h / 2, r }; };
  const key = async (k, shift = false) => {
    const seq = [];
    if (shift) seq.push({ type: 'keyDown', value: '\uE008' });
    seq.push({ type: 'keyDown', value: k }, { type: 'keyUp', value: k });
    if (shift) seq.push({ type: 'keyUp', value: '\uE008' });
    await b.call('input.performActions', { context: b.context, actions: [{ type: 'key', id: 'k', actions: seq }] });
    await wait(200);
  };
  const dbl = async (x, y) => {
    await act('mouse', [{ type: 'pointerMove', x: Math.round(x), y: Math.round(y) }, { type: 'pointerDown', button: 0 }, { type: 'pointerUp', button: 0 }, { type: 'pointerDown', button: 0 }, { type: 'pointerUp', button: 0 }]);
    await wait(250);
  };
  const reload = async (n) => {
    await b.navigate(`${BASE}/?x=${n}#studio`);
    await until(`document.body.classList.contains('ready')`, `app ready ${n}`, 60000);
    await wait(500);
  };
  const H = (id) => `.rz-handle[data-rz="${id}"]`;
  try {
    await b.navigate(`${BASE}/#studio`);
    await q(`localStorage.clear()`);
    await reload(1);
    await q(SETUP);
    await wait(500);

    // ---- nothing changes until a handle is used
    ok((await q(`[...document.body.classList].filter((c) => c.startsWith('rz-')).length`)) === 0, 'a fresh page has no rz- classes');
    ok((await q(`document.body.style.cssText`)) === '', 'a fresh page has no inline layout variables');
    ok((await q(`'rowH' in window.__pvm.store.get()`)) === false, 'a project has no rowH until a row is resized');
    const t0 = await size('.timeline', 'h');
    const hw0 = await size('.tl-heads', 'w');
    const vid0 = await size('.tl-head[data-rowkey="video"]', 'h');
    const wsl0 = phone ? 0 : await size('.workspace > .panel.left', 'w');
    const wsr0 = phone ? 0 : await size('.workspace > .panel.right', 'w');
    ok(!!(await rect(H('--tl-h'))), 'the timeline has its height handle');

    // ---- aria
    const aria = await q(`(() => { const e = document.querySelector('${H('--tl-h')}'); return [e.getAttribute('role'), e.getAttribute('aria-orientation'), e.getAttribute('aria-valuenow'), e.tabIndex]; })()`);
    ok(aria[0] === 'separator' && aria[1] === 'horizontal' && Number(aria[2]) === t0 && aria[3] === 0, `handle has role=separator, orientation and aria-valuenow=${t0}`);
    const hit = await rect(H('--tl-h'));
    ok(hit.h >= 12, `touch target is ${hit.h}px (>= 12)`);

    // ---- timeline height by drag (up grows)
    let c = await center(H('--tl-h'));
    await drag(c.x + 40, c.y, c.x + 40, c.y - 80);
    const t1 = await size('.timeline', 'h');
    ok(t1 > t0 + 60, `dragging the top edge up grows the timeline (${t0} -> ${t1})`);
    c = await center(H('--tl-h'));
    await drag(c.x + 40, c.y, c.x + 40, c.y + 600);
    const t2 = await size('.timeline', 'h');
    ok(t2 >= 125 && t2 < t0, `dragging far down stops at the minimum (${t2})`);
    c = await center(H('--tl-h'));
    await drag(c.x + 40, c.y, c.x + 40, 5);
    const t3 = await size('.timeline', 'h');
    const stageH = await size('.stage', 'h');
    ok(t3 > t1 && stageH >= 100, `dragging far up stops short of hiding the preview (timeline ${t3}, preview ${stageH})`);
    // keyboard
    await q(`document.querySelector('${H('--tl-h')}').focus()`);
    await key('\uE013'); // ArrowUp
    const t4 = await size('.timeline', 'h');
    await key('\uE015'); // ArrowDown
    const t5 = await size('.timeline', 'h');
    ok(t4 >= t3 && t5 <= t4, `arrow keys step the timeline (${t3} -> ${t4} -> ${t5})`);
    await key('\uE011'); // Home
    const t6 = await size('.timeline', 'h');
    ok(t6 <= 135, `Home makes it the smallest (${t6})`);
    ok(Number(await q(`document.querySelector('${H('--tl-h')}').getAttribute('aria-valuenow')`)) === t6, 'aria-valuenow follows the size');
    // persistence
    await key('\uE010'); // End
    const tEnd = await size('.timeline', 'h');
    await reload(2);
    ok(Math.abs((await size('.timeline', 'h')) - tEnd) <= 1, `the timeline height is back after a reload (${tEnd})`);
    // double-click resets
    c = await center(H('--tl-h'));
    await dbl(c.x + 40, c.y);
    ok((await size('.timeline', 'h')) === t0, `double-click puts the timeline back to ${t0}`);
    ok((await q(`localStorage.getItem('pvm.layout.v1')`)) === null, 'and forgets the saved size');

    // ---- names column
    await q(SETUP);
    await wait(400);
    c = await center(H('--tl-head-w'));
    await drag(c.x, c.y, c.x + 60, c.y);
    const hw1 = await size('.tl-heads', 'w');
    ok(hw1 > hw0 + 40, `names column wider by dragging (${hw0} -> ${hw1})`);
    await q(`document.querySelector('${H('--tl-head-w')}').focus()`);
    await key('\uE012'); // ArrowLeft
    ok((await size('.tl-heads', 'w')) === hw1 - 16, 'ArrowLeft narrows the names column by 16');
    c = await center(H('--tl-head-w'));
    await drag(c.x, c.y, c.x - 400, c.y);
    ok((await size('.tl-heads', 'w')) >= 55, `the names column stops at its minimum (${await size('.tl-heads', 'w')})`);
    ok(!(await q(`document.querySelector('.tl-body').scrollWidth > document.querySelector('.tl-body').clientWidth + 1`)), 'no horizontal scrollbar in the timeline body');

    // ---- side panels (desktop only: on a phone they are sheets and have no handles)
    if (!phone) {
      c = await center(H('--rz-ws-left'));
      await drag(c.x, c.y, c.x + 70, c.y);
      const wl1 = await size('.workspace > .panel.left', 'w');
      ok(wl1 > wsl0 + 50, `tool panel wider (${wsl0} -> ${wl1})`);
      ok(Math.abs((await rect('.workspace > .center')).x - (76 + wl1)) < 2, 'the preview moves with it');
      c = await center(H('--rz-ws-right'));
      await drag(c.x, c.y, c.x - 60, c.y);
      const wr1 = await size('.workspace > .panel.right', 'w');
      ok(wr1 > wsr0 + 40, `settings panel wider by dragging left (${wsr0} -> ${wr1})`);
      await q(`document.querySelector('${H('--rz-ws-right')}').focus()`);
      await key('\uE011');
      ok((await size('.workspace > .panel.right', 'w')) === 220, 'Home makes the settings panel its minimum (220)');
      await reload(3);
      ok((await size('.workspace > .panel.left', 'w')) === wl1 && (await size('.workspace > .panel.right', 'w')) === 220, 'both panel widths persist over a reload');
      await q(`document.body.classList.add('pane-off-tools')`);
      await wait(250);
      ok((await q(`getComputedStyle(document.querySelector('.workspace > .panel.left')).visibility`)) === 'hidden', 'a hidden tool panel stays hidden');
      ok((await q(`document.querySelector('${H('--rz-ws-left')}').hidden`)) === true, 'and its handle is hidden');
      await q(`document.body.classList.remove('pane-off-tools')`);
      await wait(250);
    } else {
      ok(!(await q(`!!document.querySelector('${H('--rz-ws-left')}') && !document.querySelector('${H('--rz-ws-left')}').hidden`)), 'no side-panel handles on the phone (the panels are sheets)');
    }

    // ---- a layer row: drag its bottom edge, keys, thin, reset, persists in the project
    await q(SETUP);
    await wait(500);
    const rowSel = '.tl-head[data-rowkey="LA"]';
    const rh0 = await size(rowSel, 'h');
    let rb = await rect('.rz-rowh[data-rowkey="LA"]');
    await drag(rb.x + rb.w / 2, rb.y + rb.h / 2, rb.x + rb.w / 2, rb.y + rb.h / 2 + 40);
    const rh1 = await size(rowSel, 'h');
    ok(rh1 > rh0 + 30, `the layer row is taller after dragging its bottom edge (${rh0} -> ${rh1})`);
    ok((await size('.tl-track[data-rowkey="LA"]', 'h')) === rh1, 'its track row has the same height');
    ok((await q(`window.__pvm.store.get().rowH.LA`)) === rh1, 'the height is saved in the project (rowH)');
    ok((await q(`window.__pvm.store.get().layers.length`)) === 2, 'the layers themselves are untouched');
    await q(`document.querySelector('.rz-rowh[data-rowkey="LA"]').focus()`);
    await key('\uE015'); // ArrowDown
    ok((await size(rowSel, 'h')) === rh1 + 16, 'ArrowDown makes the row 16px taller');
    ok(await q(`!!(document.activeElement && document.activeElement.classList.contains('rz-rowh'))`), 'the handle keeps the keyboard focus after the timeline redraws');
    await key('\uE011'); // Home -> thin line
    const thin = await size(rowSel, 'h');
    ok(thin <= 12 && (await q(`document.querySelector('${rowSel}').classList.contains('rz-thin')`)), `Home collapses the row to a thin line (${thin}px)`);
    ok((await q(`getComputedStyle(document.querySelector('${rowSel} .tl-head-name')).display`)) === 'none', 'a collapsed row hides its name');
    const saved = await q(`JSON.stringify(window.__pvm.store.get().rowH)`);
    // the open project is kept by the app; a reload brings it back
    await wait(1500);
    await reload(4);
    ok((await q(`JSON.stringify(window.__pvm.store.get().rowH || null)`)) === saved && (await size(rowSel, 'h')) === thin, 'row heights come back with the project after a reload');
    rb = await rect('.rz-rowh[data-rowkey="LA"]');
    await dbl(rb.x + rb.w / 2, rb.y + rb.h / 2);
    ok((await size(rowSel, 'h')) === rh0, `double-click resets the row (${rh0})`);
    ok((await q(`'rowH' in window.__pvm.store.get()`)) === false, 'and the project has no rowH field again');

    // ---- the main rows
    const vb = await rect('.rz-rowh[data-rowkey="video"]');
    await drag(vb.x + vb.w / 2, vb.y + vb.h / 2, vb.x + vb.w / 2, vb.y + vb.h / 2 + 30);
    ok((await size('.tl-head[data-rowkey="video"]', 'h')) > vid0 + 20, 'the main Video row can be resized too');
    ok(!(await q(`!!document.querySelector('.tl-heads > .rz-rowh[data-rowkey=""]')`)), 'the temporary drop zones have no handle');

    // ---- Reset layout (the Panes menu on desktop)
    if (!phone) {
      await q(`document.querySelector('.panes-btn').click()`);
      await wait(200);
      ok(await q(`!document.querySelector('.rz-reset').disabled`), 'the Panes menu offers Reset layout sizes once something is resized');
      await q(`document.querySelector('.rz-reset').click()`);
      await wait(400);
      ok((await size('.workspace > .panel.left', 'w')) === wsl0 && (await size('.timeline', 'h')) === t0 && (await size('.tl-heads', 'w')) === hw0, 'Reset layout sizes restores the panels, timeline and names column');
      ok((await size('.tl-head[data-rowkey="video"]', 'h')) === vid0 && (await q(`'rowH' in window.__pvm.store.get()`)) === false, 'and the row heights');
      ok((await q(`[...document.body.classList].filter((c) => /^rz-(tl|headw|wsl|wsr|mnav|ftree|phl|phr)$/.test(c)).length`)) === 0 && (await q(`localStorage.getItem('pvm.layout.v1')`)) === null, 'and leaves no saved sizes');
    } else {
      await q(`import('/js/resize-areas.js').then((m) => m.resetLayout())`); // the Panes menu is a desktop control; phones reset per handle (double-tap)
      await wait(400);
      ok((await size('.timeline', 'h')) === t0 && (await size('.tl-heads', 'w')) === hw0 && (await q(`'rowH' in window.__pvm.store.get()`)) === false, 'phone: resetLayout() restores the timeline, names column and row heights');
    }

    // ---- the existing gestures still work with the handles beside them
    await q(SETUP);
    await wait(500);
    const ruler = await rect('.tl-ruler');
    const t = await q(`window.__pvm.engine.t`);
    await drag(ruler.x + 220, ruler.y + 14, ruler.x + 260, ruler.y + 14);
    const tScrub = await q(`window.__pvm.engine.t`);
    ok(Math.abs(tScrub - t) > 0.3, `scrubbing the ruler still moves the playhead (${t} -> ${tScrub})`);
    const blk = await rect('.tl-block[data-id="tx1"]');
    const s0 = await q(`window.__pvm.store.get().texts[0].start`);
    if (blk) {
      await drag(blk.x + blk.w / 2, blk.y + blk.h / 2, blk.x + blk.w / 2 + 70, blk.y + blk.h / 2);
      const s1 = await q(`window.__pvm.store.get().texts[0].start`);
      ok(s1 > s0 + 0.3, `dragging a block still moves it (${s0} -> ${s1})`);
    } else ok(false, 'the text block is drawn');
    const g = await center('.tl-grip[data-layer="LA"]');
    const target = await rect('.tl-head[data-rowkey="LB"]');
    const before = await q(`window.__pvm.store.get().layers.map((l) => l.id).join()`);
    await drag(g.x, g.y, g.x + 4, target.y + 4, 'mouse');
    const after = await q(`window.__pvm.store.get().layers.map((l) => l.id).join()`);
    ok(before === 'LA,LB' && after === 'LB,LA', `dragging a layer grip still reorders layers (${before} -> ${after})`);
    const sel0 = await q(`window.__pvm.store.get().layers.map((l) => l.id).join()`);
    const rb2 = await rect('.rz-rowh[data-rowkey="LA"]');
    const tt = await q(`window.__pvm.engine.t`);
    await drag(rb2.x + rb2.w / 2, rb2.y + rb2.h / 2, rb2.x + rb2.w / 2, rb2.y + rb2.h / 2 + 20);
    ok((await q(`window.__pvm.engine.t`)) === tt && (await q(`window.__pvm.store.get().layers.map((l) => l.id).join()`)) === sel0, 'pressing a row handle does not move the playhead or the layers');
    ok(!(await q(`document.documentElement.scrollWidth > document.documentElement.clientWidth + 1`)), 'the page has no horizontal scrollbar');
  } catch (e) {
    ok(false, `exception: ${e.message}`);
  } finally {
    b.close();
  }
}

// the Manager's page list and photo folder list, the Photo Studio's two panels, and a dialog list (desktop widths)
async function runOther() {
  console.log('\n== manager, photo studio and dialog lists 1440x900 (mouse)');
  const b = await launchFirefox({ width: 1440, height: 900 });
  const q = (e) => b.eval(e);
  const rect = (sel) => q(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })()`);
  const wid = async (sel) => Math.round((await rect(sel)).w);
  const drag = async (x0, y0, x1, y1) => {
    await b.call('input.performActions', { context: b.context, actions: [{ type: 'pointer', id: 'p', parameters: { pointerType: 'mouse' }, actions: [
      { type: 'pointerMove', x: Math.round(x0), y: Math.round(y0) }, { type: 'pointerDown', button: 0 }, { type: 'pointerMove', x: Math.round((x0 + x1) / 2), y: Math.round(y1), duration: 60 }, { type: 'pointerMove', x: Math.round(x1), y: Math.round(y1), duration: 60 }, { type: 'pointerUp', button: 0 }] }] });
    await wait(300);
  };
  const ready = async (hash, n) => {
    await b.navigate(`${BASE}/?o=${n}${hash}`);
    for (let i = 0; i < 100 && !(await q(`document.body.classList.contains('ready')`).catch(() => false)); i++) await wait(300);
    await wait(500);
  };
  try {
    await b.navigate(`${BASE}/#studio`);
    await q(`localStorage.clear()`);
    // Manager page list
    await ready('', 1);
    const n0 = await wid('.manager > .mgr-side');
    let r = await rect('.rz-handle[data-rz="--rz-mgr-nav"]');
    ok(!!r && r.w >= 12, 'the Manager page list has a handle');
    await drag(r.x + r.w / 2, 300, r.x + r.w / 2 + 60, 300);
    const n1 = await wid('.manager > .mgr-side');
    ok(n1 > n0 + 40, `the Manager page list is wider (${n0} -> ${n1})`);
    await ready('', 2);
    ok((await wid('.manager > .mgr-side')) === n1, 'and stays so after a reload');
    r = await rect('.rz-handle[data-rz="--rz-mgr-nav"]');
    await b.call('input.performActions', { context: b.context, actions: [{ type: 'pointer', id: 'p', parameters: { pointerType: 'mouse' }, actions: [{ type: 'pointerMove', x: Math.round(r.x + r.w / 2), y: 300 }, { type: 'pointerDown', button: 0 }, { type: 'pointerUp', button: 0 }, { type: 'pointerDown', button: 0 }, { type: 'pointerUp', button: 0 }] }] });
    await wait(300);
    ok((await wid('.manager > .mgr-side')) === n0, 'double-click puts the page list back');
    // Photo Studio
    await ready('#photo', 3);
    const l0 = await wid('.photo > .ph-left');
    const rr0 = await wid('.photo > .ph-right');
    r = await rect('.rz-handle[data-rz="--rz-ph-left"]');
    await drag(r.x + r.w / 2, 400, r.x + r.w / 2 + 50, 400);
    const l1 = await wid('.photo > .ph-left');
    r = await rect('.rz-handle[data-rz="--rz-ph-right"]');
    await drag(r.x + r.w / 2, 400, r.x + r.w / 2 - 50, 400);
    const rr1 = await wid('.photo > .ph-right');
    ok(l1 > l0 + 40 && rr1 > rr0 + 40, `Photo Studio panels resize (${l0} -> ${l1}, ${rr0} -> ${rr1})`);
    await ready('#photo', 4);
    ok((await wid('.photo > .ph-left')) === l1 && (await wid('.photo > .ph-right')) === rr1, 'and keep their sizes after a reload');
    await q(`import('/js/resize-areas.js').then((m) => m.resetLayout())`);
    await wait(300);
    ok((await wid('.photo > .ph-left')) === l0 && (await wid('.photo > .ph-right')) === rr0, 'Reset layout puts them back');
    // a long list in a dialog: the Projects list
    await ready('#studio', 5);
    await q(`document.querySelector('.topbar [title*="Projects"], .topbar button:nth-last-child(3)') && 0`);
    const has = await q(`(() => { const btn = [...document.querySelectorAll('button')].find((x) => /^\s*Projects\s*$/.test(x.textContent)); if (!btn) return false; btn.click(); return true; })()`);
    await wait(600);
    r = await rect('.rz-listwrap > .rz-handle.rz-list');
    ok(has && !!r && r.h >= 12, 'the Projects dialog list has a resize handle');
    if (r) {
      await q(`(() => { const l = document.querySelector('.projects-list'); for (let i = 0; i < 5; i++) { const li = document.createElement('li'); li.style.height = '40px'; l.append(li); } return 1; })()`); // enough rows to need a limit
      await wait(200);
      r = await rect('.rz-listwrap > .rz-handle.rz-list');
      const before = (await rect('.projects-list')).h;
      ok(!(await q(`document.querySelector('.projects-list').classList.contains('rz-sized')`)), 'the list keeps its natural height until resized');
      await drag(r.x + r.w / 2, r.y + 6, r.x + r.w / 2, r.y + 6 - 100);
      const after = (await rect('.projects-list')).h;
      ok(after < before - 60, `the list is shorter when dragged up (${Math.round(before)} -> ${Math.round(after)})`);
    }
  } catch (e) {
    ok(false, `exception: ${e.message}`);
  } finally {
    b.close();
  }
}

try {
  await wait(800);
  await run(1440, 900, 'desktop', 'mouse');
  await run(390, 844, 'phone', 'touch');
  await runOther();
} finally {
  if (server) server.kill();
}
console.log(`\n${pass} passed, ${fails.length} failed`);
if (fails.length) { console.log(fails.map((f) => ` - ${f}`).join('\n')); process.exit(1); }
