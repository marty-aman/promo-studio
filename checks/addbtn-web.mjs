// Browser check: every video row near a song's videos shows its Add button, whatever the file name length.
// node checks/addbtn-web.mjs  (headless Firefox, 1440 and 390 px)
// Rows: Media cards, From your songs (music video, footage, playthroughs), Import from song menu. Names of ~120
// characters with and without spaces. Per row: no horizontal scroll (scrollWidth <= clientWidth, also on every
// ancestor up to the panel), Add is visible, non-zero, fully inside its row, the row is one line,
// 'Add to main track' is visible too; clicking Add puts a layer in the edit with its linked audio layer.
import { spawn } from 'node:child_process';
import { launchFirefox } from './bidi.mjs';

const PORT = Number(process.env.AB_PORT || 8872);
const server = spawn('node', ['server.js'], { env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
let pass = 0;
const fails = [];
const ok = (c, m) => (c ? (pass++, console.log(`  ok  ${m}`)) : (fails.push(m), console.log(`  FAIL ${m}`)));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const NOSPACE = 'N'.repeat(118) + '.webm';
const SPACES = 'a long take of the live show with many words in the file name '.repeat(2).slice(0, 118) + '.webm';
const PT = 'P'.repeat(118);

const MK = `(() => { window.__mk = async (name) => {
  const c = document.createElement('canvas'); c.width = 180; c.height = 320; const g = c.getContext('2d'); const st = c.captureStream(15);
  const ac = new AudioContext(); const dest = ac.createMediaStreamDestination(); const osc = ac.createOscillator(); osc.connect(dest); osc.start(); dest.stream.getAudioTracks().forEach((t) => st.addTrack(t));
  const rec = new MediaRecorder(st, { mimeType: 'video/webm;codecs=vp8,opus' }); const parts = []; rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
  let on = true; (function paint() { if (!on) return; g.fillStyle = 'hsl(' + ((performance.now() / 8) % 360) + ',70%,50%)'; g.fillRect(0, 0, 180, 320); requestAnimationFrame(paint); })();
  const done = new Promise((r) => (rec.onstop = r)); rec.start(200); await new Promise((r) => setTimeout(r, 1500)); on = false; rec.stop(); await done; osc.stop(); ac.close();
  return new File(parts, name, { type: 'video/webm' }); }; return true; })()`;

const RESET = `(() => { const { store } = window.__pvm; store.update((d) => { d.duration = 12; d.clips = []; d.layers = []; d.audioTracks = []; d.lyrics = []; d.endCard.enabled = false; d.song = null; d.layerVis = {}; d.linkAudioSong = false; }); return 1; })()`;
const STATE = `(() => { const p = window.__pvm.store.get(); const L = (p.layers || []).filter((l) => l.type === 'video'); const clips = [...p.clips, ...L.flatMap((l) => l.clips || [])];
  return { layers: L.length, clips: clips.length, linked: clips.filter((c) => c.linkId && p.audioTracks.some((a) => a.linkId === c.linkId)).length }; })()`;

const ROWS = (sel, nameText) => `[...document.querySelectorAll(${JSON.stringify(sel)})].filter((r) => r.getBoundingClientRect().width > 0 && (r.textContent + ' ' + [...r.querySelectorAll('[title]')].map((e) => e.title).join(' ')).includes(${JSON.stringify(nameText)}))`;
const MEASURE = (sel, nameText) => `(() => { const rows = ${ROWS(sel, nameText)};
  return rows.map((row) => { const rr = row.getBoundingClientRect();
    const inside = (el) => { const b = el.getBoundingClientRect(); return b.width > 0 && b.height > 0 && b.left >= rr.left - 1 && b.right <= rr.right + 1 && b.top >= rr.top - 1 && b.bottom <= rr.bottom + 1; };
    const vis = [...row.querySelectorAll('button')].filter((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
    const label = (b) => (b.textContent || '').trim() || b.getAttribute('aria-label') || b.title || '';
    const add = vis.find((b) => (b.textContent || '').trim() === 'Add');
    const main = vis.find((b) => /main track/i.test(label(b)));
    const over = []; for (let e = row; e && !e.classList.contains('panel') && e !== document.body; e = e.parentElement) if (e.scrollWidth > e.clientWidth + 1) over.push(e.className + ' ' + e.scrollWidth + '/' + e.clientWidth);
    const mids = vis.map((b) => { const r = b.getBoundingClientRect(); return r.top + r.height / 2; });
    const clipped = [...row.querySelectorAll('button')].filter((b) => !inside(b) && b.getBoundingClientRect().width > 0).map(label);
    return { addIn: !!add && inside(add), mainIn: !!main && inside(main), over, scroll: row.scrollWidth - row.clientWidth, oneLine: !mids.length || Math.max(...mids) - Math.min(...mids) <= 8, clipped, add: !!add }; }); })()`;
const CLICK_ADD = (sel, nameText) => `(() => { const row = ${ROWS(sel, nameText)}[0]; const b = [...row.querySelectorAll('button')].find((x) => (x.textContent || '').trim() === 'Add'); b.click(); return true; })()`;

async function run(width, height, label) {
  console.log(`\n== ${label} ${width}x${height}`);
  const b = await launchFirefox({ width, height });
  const q = (e) => b.eval(e);
  const until = async (expr, what, ms = 40000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { if (await q(expr)) return true; } catch { /* busy */ } await wait(250); } ok(false, `timeout: ${what}`); return false; };
  const openFold = (text) => q(`(() => { const f = [...document.querySelectorAll('summary,button,.fold-head,h3')].find((e) => e.textContent.trim().startsWith(${JSON.stringify(text)})); if (f) f.click(); return !!f; })()`);
  try {
    await b.navigate(`http://127.0.0.1:${PORT}/#studio`);
    await until(`document.body.classList.contains('ready')`, 'app ready', 60000);
    await q(MK);
    const ids = [];
    for (const n of [NOSPACE, SPACES]) {
      ids.push(await q(`(async () => { const { addMedia } = await import('/js/media.js'); const r = await addMedia(await window.__mk(${JSON.stringify(n)}), ${JSON.stringify(n)}); return r.id; })()`));
    }
    const [A, B] = ids;
    // song data: the real library files under long names, sent to the edit by the real handlers
    await q(`(() => { const u = window.__pvm.ui; const it = (id, n, x) => Object.assign({ id, name: n, thumb: '', duration: 30 }, x);
      u.songFiles = () => [{ id: 's1', title: 'Song One', video: it('${A}', ${JSON.stringify(NOSPACE)}), footage: [it('${B}', ${JSON.stringify(SPACES)})], stems: [], tabs: [],
        playthroughs: [it('${A}', ${JSON.stringify(NOSPACE)}, { ptId: 'pt1', label: ${JSON.stringify(PT)}, section: 'Verse', pairs: 3 }), it('${B}', ${JSON.stringify(SPACES)}, { ptId: 'pt2', label: ${JSON.stringify(SPACES)}, section: 'Verse' })] }];
      const act = (how, label) => ({ how, label, title: label });
      u.songImportGroups = () => ({ song: { id: 's1', title: 'Song One' }, groups: [{ key: 'video', label: 'Music video', reason: '', items: [
        { key: 'a', label: ${JSON.stringify(NOSPACE)}, mediaId: '${A}', actions: [act('layer', 'Add'), act('clip', 'Main track'), act('overlay', 'On top')] },
        { key: 'b', label: ${JSON.stringify(SPACES)}, mediaId: '${B}', actions: [act('layer', 'Add'), act('clip', 'Main track'), act('overlay', 'On top')] }] }] });
      return 1; })()`);

    const cases = [
      { what: 'Media card', sel: '.media-item', names: [NOSPACE, SPACES], tab: 'media' },
      { what: 'From your songs: music video / footage', sel: '.song-files-item:not([data-playthrough])', names: [NOSPACE, SPACES], tab: 'video', fold: 'From your songs' },
      { what: 'From your songs: playthrough', sel: '.song-files-item[data-playthrough]', names: [PT, SPACES.slice(0, 40)], tab: 'video' },
    ];
    for (const c of cases) {
      await q(`(() => { window.__pvm.ui.openTab(${JSON.stringify(c.tab)}); return 1; })()`); await wait(600);
      if (c.fold) { await openFold(c.fold); await wait(600); }
      for (const n of c.names) {
        const tag = `${c.what} (${n.includes(' ') ? 'spaces' : 'no spaces'})`;
        const r = (await q(MEASURE(c.sel, n)))[0];
        ok(!!r, `${tag}: the row is shown`);
        if (!r) continue;
        ok(r.add && r.addIn, `${tag}: Add is visible and inside its row${r.clipped.length ? ' (outside: ' + r.clipped.join(', ') + ')' : ''}`);
        ok(r.mainIn, `${tag}: 'Add to main track' is visible and inside its row`);
        ok(r.scroll <= 0 && r.over.length === 0, `${tag}: no horizontal scroll (${r.scroll}px in the row${r.over.length ? ', ' + r.over.join('; ') : ''})`);
        ok(r.oneLine, `${tag}: the row is one line`);
        await q(RESET);
        await q(CLICK_ADD(c.sel, n)); await wait(500);
        const s = await q(STATE);
        const isPt = c.what.includes('playthrough'); // a playthrough's sound stays off by design
        ok(s.layers === 1 && (isPt || s.linked >= 1), `${tag}: clicking Add adds a layer${isPt ? '' : ' with its linked audio layer'} (${s.layers} layer, ${s.linked} linked)`);
      }
    }
    // Import from song menu
    await q(`(() => { document.querySelector('[data-songimport]').click(); return 1; })()`); await wait(500);
    for (const n of [NOSPACE, SPACES]) {
      const tag = `Import from song (${n.includes(' ') ? 'spaces' : 'no spaces'})`;
      const r = (await q(MEASURE('.songimp-item', n)))[0];
      ok(!!r && r.add && r.addIn && r.scroll <= 0, `${tag}: Add is visible inside its row, no scroll${r ? '' : ' (row missing)'}`);
      ok(!!r && r.mainIn, `${tag}: Main track is visible inside its row`);
    }
    const pop = await q(`(() => { const p = document.querySelector('.songimp-pop'); return p.scrollWidth - p.clientWidth; })()`);
    ok(pop <= 0, `Import from song menu has no horizontal scroll (${pop}px)`);
    await q(RESET);
    await q(CLICK_ADD('.songimp-item', NOSPACE)); await wait(500);
    const s2 = await q(STATE);
    ok(s2.layers === 1 && s2.linked >= 1, `Import from song: Add adds a layer with its linked audio (${s2.layers}, ${s2.linked})`);
    await b.screenshot(`/tmp/ab2-check-${width}.png`);
  } catch (e) { ok(false, `error: ${e.message}`); } finally { b.close(); }
}

try { await wait(1500); await run(1440, 900, 'desktop'); await run(390, 844, 'phone'); } finally { server.kill(); }
console.log(`\n${pass} passed, ${fails.length} failed`);
if (fails.length) { console.log(fails.map((f) => ` - ${f}`).join('\n')); process.exit(1); }
