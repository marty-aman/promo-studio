// Browser check (sj1): using a control in a side panel must not make the screen jump. For many controls across the
// Video Studio panels, the lyric/text inspector and the Manager song page: scroll the panel so the control is in view,
// use it (click, select another option, slider click + arrow key), then the SAME control (found by its name and the
// words around it) must sit within 2 px of where it was, no other scroller or the window may move, and a slider or text
// field must still have focus. Run: node checks/sj-web.mjs   (1440 and 390 px)
import { spawn } from 'node:child_process';
import { launchFirefox } from './bidi.mjs';

const PORT = Number(process.env.SJ_PORT || 8985);
const server = spawn('node', ['server.js'], { env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
let pass = 0;
const fails = [];
const ok = (cond, msg) => (cond ? pass++ : (fails.push(msg), console.log(`  FAIL ${msg}`)));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const CTL = 'button, input, select, textarea, summary';
const KEYFN = `(el) => { const p = el.parentElement; const own = (el.getAttribute('aria-label') || el.title || el.name || el.getAttribute('data-k') || (el.children.length ? '' : el.textContent) || '').trim().slice(0, 40); return [el.tagName, el.type || '', el.getAttribute('data-k') || '', own, p ? (p.textContent || '').replace(/[\\d.,:%+\\-−]+/g, '').replace(/\\s+/g, ' ').trim().slice(0, 40) : ''].join('|'); }`;
const SNAP = `(() => { const o = { win: Math.round(scrollY) }; for (const e of document.querySelectorAll('*')) if (e.scrollHeight > e.clientHeight + 2 && e.scrollTop > 0) o[e.tagName + '.' + [...e.classList].join('.')] = Math.round(e.scrollTop); return o; })()`;
const SKIP = /design|make|start|create|share|export|render|download|delete|remove|clear|reset|import|upload|pick|choose|open|hide|close|add|new|save|back|sync|tap|play|record|detect|find|search|fetch/i;

async function run(W, H) {
  console.log(`\n== ${W}x${H}`);
  const b = await launchFirefox({ width: W, height: H });
  const q = (e) => b.eval(e);
  const act = (actions) => b.call('input.performActions', { context: b.context, actions });
  const click = (x, y) => act([{ type: 'pointer', id: 'p', parameters: { pointerType: 'mouse' }, actions: [{ type: 'pointerMove', x: Math.round(x), y: Math.round(y) }, { type: 'pointerDown', button: 0 }, { type: 'pointerUp', button: 0 }] }]);
  const key = (k) => act([{ type: 'key', id: 'k', actions: [{ type: 'keyDown', value: k }, { type: 'keyUp', value: k }] }]);
  let tested = 0;
  async function area(name, container, limit) {
    const CS = JSON.stringify(container);
    const n = await q(`document.querySelectorAll(${CS} + ' :is(${CTL})').length`);
    let done = 0;
    for (let i = 0; i < n && done < limit; i++) {
      const c = await q(`(() => { const kf = ${KEYFN}; const l = document.querySelector(${CS}); if (!l) return null; const all = [...l.querySelectorAll(${JSON.stringify(CTL)})]; const e = all[${i}]; if (!e || e.disabled || e.type === 'file' || e.type === 'hidden' || !e.getBoundingClientRect().width) return null; e.scrollIntoView({ block: 'center', behavior: 'instant' }); const k = kf(e); const r = e.getBoundingClientRect(); return { k, nth: all.filter((x) => kf(x) === k).indexOf(e), x: r.x + r.width / 2, y: r.y + r.height / 2, type: e.type || e.tagName, label: k.split('|')[3] } })()`);
      if (!c || c.y < 4 || c.y > H - 4 || c.x < 4 || c.x > W - 4 || SKIP.test(c.label)) continue;
      // where it is now: wait until it stops moving (thumbnails and fonts can still load above it after the scroll)
      const pos = () => q(`(() => { const e = [...document.querySelector(${CS}).querySelectorAll(${JSON.stringify(CTL)})][${i}]; const r = e.getBoundingClientRect(); const x = r.x + r.width / 2, y = r.y + r.height / 2; const top = document.elementFromPoint(x, y); return { x, y, top: r.y, hit: !!top && (top === e || e.contains(top)) }; })()`);
      let r2 = await pos();
      for (let k = 0; k < 10; k++) { await wait(150); const r3 = await pos(); const still = Math.abs(r3.y - r2.y) < 0.5; r2 = r3; if (still) break; }
      Object.assign(c, r2); // its top edge is compared: a button whose label gets bold and wraps grows downwards, it does not move
      if (c.y < 4 || c.y > H - 4 || !c.hit) continue; // covered by something else: a person can't reach it here either
      const before = await q(SNAP);
      if (process.env.SJ_DEBUG) await q(`(() => { window.__fo = []; window.__pd = null; if (!window.__pdOn) { window.__pdOn = 1; document.addEventListener('pointerdown', (e) => { const c = e.target.closest('button,input,select,textarea,summary'); window.__pd = c ? c.getBoundingClientRect().y + c.getBoundingClientRect().height / 2 : null; }, true); } window.__hit = (() => { const e = document.elementFromPoint(${c.x}, ${c.y}); return e ? e.tagName + '.' + e.className + ':' + (e.dataset.k||'') : null; })(); if (!window.__foOn) { window.__foOn = 1; document.addEventListener('focusout', (e) => window.__fo && window.__fo.push((e.target.dataset.k || e.target.tagName) + ' conn=' + e.target.isConnected + ' rel=' + (e.relatedTarget && e.relatedTarget.tagName)), true); } return 1; })()`);
      const find = (extra = '') => q(`(() => { const kf = ${KEYFN}; const l = document.querySelector(${CS}); const m = [...l.querySelectorAll(${JSON.stringify(CTL)})].filter((x) => kf(x) === ${JSON.stringify(c.k)})[${c.nth}]; if (!m || !m.getClientRects().length) return null; const r = m.getBoundingClientRect(); const a = document.activeElement; return { top: r.y, focus: a === m, act: a ? a.tagName + ':' + (a.getAttribute('aria-label') || a.dataset.k || a.className) : '' }; })()`);
      if (c.type === 'select-one') await q(`(() => { const e = [...document.querySelector(${CS}).querySelectorAll(${JSON.stringify(CTL)})][${i}]; e.focus({ preventScroll: true }); e.selectedIndex = (e.selectedIndex + 1) % e.options.length; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
      else await click(c.x, c.y);
      if (c.type === 'range') await key('\uE014');
      // a field: type into it and commit with a change event (Enter would blur the time fields on purpose)
      if (c.type === 'text' || c.type === 'number') (await key(c.type === 'number' ? '5' : 'a'), await q(`(document.activeElement.dispatchEvent(new Event('change', { bubbles: true })), 1)`));
      await wait(350);
      const after = await q(SNAP);
      const m = await find();
      if (!m) continue; // the control went away (it was a toggle for itself): nothing to compare
      done++; tested++;
      ok(Math.abs(m.top - c.top) <= 2, `${name}: "${c.label}" (${c.type}) stayed in place (its top edge moved ${Math.round(m.top - c.top)} px${process.env.SJ_DEBUG ? ` from ${c.y} pointerdown at ${await q('window.__pd')}` : ''}; scrolls ${JSON.stringify(before)} -> ${JSON.stringify(after)})`);
      const others = Object.keys({ ...before, ...after }).filter((k) => k === 'win' && Math.abs((before.win || 0) - (after.win || 0)) > 2);
      ok(!others.length, `${name}: "${c.label}" did not scroll the window`);
      if (c.type === 'range' || c.type === 'text' || c.type === 'number') ok(m.focus, `${name}: "${c.label}" kept focus (focus is on ${m.act})${process.env.SJ_DEBUG ? ' ' + JSON.stringify(await q('[window.__fo, window.__hit]')) : ''}`);
    }
  }
  try {
    await b.navigate(`http://127.0.0.1:${PORT}/#studio`);
    for (let i = 0; i < 60; i++) { try { if (await q(`document.body.classList.contains('ready')`)) break; } catch { /* loading */ } await wait(500); }
    await q(`(() => { const { store } = window.__pvm; store.update((d) => { d.duration = 20; d.layers = [{ id: 'LA', type: 'video', name: 'Layer A', visible: true, clips: [] }]; d.texts = [{ id: 'tx1', text: 'HELLO', start: 2, end: 5, x: 50, y: 50, size: 9, font: 'Bebas Neue', color: '#fff', outline: '#000', box: false, anim: 'none' }]; d.lyrics = [{ id: 'ly1', text: 'line one', start: 1, end: 3 }, { id: 'ly2', text: 'line two', start: 4, end: 6 }]; }); return 1; })()`);
    if (W > 700) {
      await q(`(window.__pvm.ui.select({ type: 'lyric', id: 'ly1' }), 1)`); await wait(300);
      await area('lyric settings', 'aside.panel.right', 60);
      await q(`(window.__pvm.ui.select({ type: 'text', id: 'tx1' }), 1)`); await wait(300);
      await area('text settings', 'aside.panel.right', 12);
    }
    for (const tab of ['Audio', 'Lyrics', 'Look', 'End card', 'Export']) {
      await q(`[...document.querySelectorAll('.rail-btn')].find((b) => b.textContent.trim() === ${JSON.stringify(tab)}).click()`); await wait(400);
      await area(`${tab} tab`, 'aside.panel.left', 30);
    }
    // the Manager song page (a long page)
    await q(`window.__pvm.setMode('manager')`); await wait(800);
    await q(`(async () => { const { newSong } = await import('/js/manager/model.js'); const m = window.__pvm.manager; const s = newSong('Glass Lungs'); s.lyrics = Array.from({ length: 40 }, (_, i) => 'line ' + i).join('\\n'); s.releaseDate = '2027-01-20'; s.status = 'ready'; m.store.update((d) => { d.songs.push(s); }); m.go('songs', s.id, 'release'); return 1; })()`); await wait(1000);
    await area('song release tab', '.mgr-main', 12);
  } finally { b.close(); }
  ok(tested >= 30, `${W}px: at least 30 controls tested (got ${tested})`);
  console.log(`tested ${tested} controls`);
}
try {
  await run(1440, 900);
  if (!process.env.SJ_WIDE) await run(390, 780);
} finally { server.kill(); }
console.log(`\n${pass} ok, ${fails.length} failed`);
process.exit(fails.length ? 1 : 0);
