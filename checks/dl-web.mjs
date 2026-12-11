// Browser check for "Download .gp / .mid" in headless Firefox: node checks/dl-web.mjs   (DL_ROOT=<dir> runs another checkout, DL_PORT=<port>)
// At 1440 and 390 px: Tab Studio's Download menu gives a .gp and a .mid for 4/4, 3/4, 6/8, 9/8, 11/8 and a mid-song change;
// each downloaded file is captured (the anchor click is caught, the Blob read) and re-parsed with the app's own parser
// (parseTabBytes, parseMidi) to compare bars and signatures, tracks and tempo. The media library and the Save button do not change.
// The media list and the song's Files tab download the stored bytes under the stored name. The toolbar stays on one line.
import { spawn } from 'node:child_process';
import { launchFirefox } from './bidi.mjs';

const PORT = Number(process.env.DL_PORT || 8871);
const server = spawn('node', ['server.js'], { cwd: process.env.DL_ROOT || process.cwd(), env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
let pass = 0;
const fails = [];
const ok = (cond, msg) => (cond ? (pass++, console.log(`  ok  ${msg}`)) : (fails.push(msg), console.log(`  FAIL ${msg}`)));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// catch downloads: the app clicks an <a download href=blob:...>; record name + bytes (base64) and do not save anything
const HOOK = `(() => { window.__dl = []; const orig = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (this.hasAttribute('download') && this.href.startsWith('blob:')) {
      const name = this.getAttribute('download'); const href = this.href;
      window.__dlp = fetch(href).then((r) => r.arrayBuffer()).then((b) => { let s = ''; const u = new Uint8Array(b); for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); window.__dl.push({ name, b64: btoa(s) }); });
      return; }
    return orig.apply(this, arguments); };
  return 1; })()`;

// the signatures we build: [label, song ts, bars, changes {bar: [n, d]}, tempos {bar: bpm}]
const CASES = [
  ['4/4', [4, 4], 4, {}, {}], ['3/4', [3, 4], 4, {}, {}], ['6/8', [6, 8], 4, {}, {}], ['9/8', [9, 8], 4, {}, {}], ['11/8', [11, 8], 4, {}, {}],
  ['mid-song 9/8 > 11/8 > 3/4 with a tempo change', [9, 8], 6, { 3: [11, 8], 5: [3, 4] }, { 2: 90 }],
];

const BUILD = `window.__build = async (label, ts, n, changes, tempos) => {
  const E = await import('/js/tabedit.js'); const T = await import('/js/timesig.js'); const { addMedia } = await import('/js/media.js');
  const m = E.newSong({ tempo: 120, ts }); m.title = 'dl ' + label;
  E.insertBars(m, m.tracks[0].bars.length - 1, Math.max(0, n - m.tracks[0].bars.length));
  m.tracks.push(E.newTrack('fretted', { name: 'Bass', ts, tuning: [43, 38, 33, 28] }));
  for (const [bi, sig] of Object.entries(changes)) T.setBarSig(m, +bi, sig, E.emptyBar);
  for (const [bi, v] of Object.entries(tempos)) m.tempos[bi] = v;
  for (const t of m.tracks) for (let bi = 0; bi < n; bi++) E.setFret(t, bi, 0, t.tuning.length, 2 + bi);
  const bytes = await E.toGpBytes(m);
  const rec = await addMedia(new File([bytes], 'dl-' + label.replace(/[^0-9a-z]+/gi, '-') + '.gp', { type: 'application/octet-stream' }), 'dl-' + label.replace(/[^0-9a-z]+/gi, '-') + '.gp');
  return rec.id; };
window.__parse = async (kind, b64) => {
  const u = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  if (kind === 'gp') { const { parseTabBytes } = await import('/js/tab.js'); const s = await parseTabBytes(u);
    return { bars: s.masterBars.map((b) => b.timeSignatureNumerator + '/' + b.timeSignatureDenominator), tracks: s.tracks.length, tempo: Math.round(s.tempo), tempoChanges: s.masterBars.map((b, i) => [i, (b.tempoAutomations || []).map((a) => Math.round(a.value))]).filter((x) => x[1].length) }; }
  const { parseMidi } = await import('/js/midi.js'); const m = parseMidi(u);
  return { bars: m.bars.map((b) => b.num + '/' + b.den), tracks: new Set(m.notes.map((n) => n.track)).size, tempo: Math.round(m.tempo), tempos: m.tempos.map((t) => Math.round(60e6 / t.us)), head: Array.from(u.slice(0, 4)).map((c) => String.fromCharCode(c)).join('') }; };
return 1;`;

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
    await b.navigate(`http://127.0.0.1:${PORT}/#tabstudio`);
    await until(`document.body.classList.contains('ready')`, 'app ready', 60000);
    await q(HOOK);
    await q(`(() => { ${BUILD} })()`);
    await until(`!!document.querySelector('#ws-tabstudio select')`, 'Tab Studio is open');
    const ids = {};
    await q(`new Promise((r) => setTimeout(r, 200))`);
    for (const c of CASES) ids[c[0]] = await q(`window.__build(${JSON.stringify(c[0])}, ${JSON.stringify(c[1])}, ${c[2]}, ${JSON.stringify(c[3])}, ${JSON.stringify(c[4])})`);
    await q(`(() => { window.__pvm.setMode('studio'); window.__pvm.setMode('tabstudio'); return 1; })()`);
    await wait(800);
    const pending = () => q(`(async () => { await window.__dlp; return window.__dl.length; })()`);
    for (const [name, ts, n, changes, tempos] of CASES) {
      await q(`(() => { const s = document.querySelector('#ws-tabstudio select'); s.value = ${JSON.stringify(ids[name])}; s.dispatchEvent(new Event('change')); return 1; })()`);
      await until(`!!document.querySelector('.ts-title') && /^dl /.test(document.querySelector('.ts-title').value) && document.querySelector('.ts-title').value.includes(${JSON.stringify(name.split(' ')[0])}) && document.querySelector('#ws-tabstudio select').value === ${JSON.stringify(ids[name])}`, `opened ${name}`);
      const mediaBefore = await q(`window.__pvm.media.all().length`);
      const saveBefore = await q(`(() => [...document.querySelectorAll('#ws-tabstudio button')].filter((x) => /^(Saved|Save as new)/.test(x.textContent.trim())).map((x) => x.textContent.trim() + (x.disabled ? '!' : '')).join('|'))()`);
      const want = [];
      const [bn, bd] = ts;
      for (let i = 0; i < n; i++) want.push(changes[i] ? `${changes[i][0]}/${changes[i][1]}` : (want[i - 1] || `${bn}/${bd}`));
      for (const kind of ['gp', 'mid']) {
        const before = await q(`window.__dl.length`);
        await q(`(() => { const d = document.querySelector('#ws-tabstudio .ts-dl'); d.open = true; document.querySelector('#ws-tabstudio [data-k=ts-dl-${kind}]').click(); return 1; })()`);
        await pending();
        const dl = await q(`window.__dl[${before}] || null`);
        ok(dl && dl.name.endsWith('.' + kind) && /^dl-/.test(dl.name), `${name}: ${kind} downloaded as ${dl && dl.name}`);
        if (!dl) continue;
        const r = await q(`window.__parse(${JSON.stringify(kind)}, ${JSON.stringify(dl.b64)})`);
        ok(JSON.stringify(r.bars.slice(0, n)) === JSON.stringify(want), `${name}: ${kind} bars ${r.bars.slice(0, n).join(' ')} = ${want.join(' ')}`);
        ok(r.tracks === 2, `${name}: ${kind} has both tracks (${r.tracks})`);
        ok(r.tempo === 120, `${name}: ${kind} starts at 120 BPM (${r.tempo})`);
        if (kind === 'mid') ok(r.head === 'MThd', `${name}: mid is a MIDI file`);
        if (tempos[2]) ok(kind === 'gp' ? r.tempoChanges.some(([i, v]) => i === 2 && v.includes(90)) : r.tempos.join() === '120,90', `${name}: ${kind} keeps the tempo change to 90 at bar 3 (${JSON.stringify(kind === 'gp' ? r.tempoChanges : r.tempos)})`);
      }
      const mediaAfter = await q(`window.__pvm.media.all().length`);
      const saveAfter = await q(`(() => [...document.querySelectorAll('#ws-tabstudio button')].filter((x) => /^(Saved|Save as new)/.test(x.textContent.trim())).map((x) => x.textContent.trim() + (x.disabled ? '!' : '')).join('|'))()`);
      ok(mediaBefore === mediaAfter && saveBefore === saveAfter, `${name}: the media library (${mediaBefore}) and the Save button (${saveAfter}) are unchanged`);
    }
    // the menu: labels, keyboard, one line
    const ui = await q(`(() => { const d = document.querySelector('#ws-tabstudio .ts-dl'); const s = d.querySelector('summary');
      return { label: s.textContent.trim(), title: !!s.title, tag: s.tagName, tabbable: s.tabIndex >= 0, items: [...d.querySelectorAll('.ts-dl-pop button')].map((x) => [x.textContent.trim(), !!x.title]) }; })()`);
    ok(ui.label === 'Download' && ui.title && ui.items.length === 2 && ui.items.every((x) => x[1]), `the menu has a labelled summary and two titled items (${JSON.stringify(ui.items)})`);
    await q(`(() => { const d = document.querySelector('#ws-tabstudio .ts-dl'); d.open = true; d.querySelector('.ts-dl-pop button').focus(); d.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return 1; })()`);
    ok(await q(`!document.querySelector('#ws-tabstudio .ts-dl').open`), 'Escape closes the menu');
    const files = await q(`(() => { const bar = document.querySelector('#ws-tabstudio .ts-files'); const ks = [...bar.children].filter((c) => { const r = c.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(c).display !== 'none'; });
      const tops = ks.map((k) => { const r = k.getBoundingClientRect(); return Math.round(r.top + r.height / 2); }); return { tops, over: bar.scrollWidth - bar.clientWidth, n: ks.length }; })()`);
    if (width >= 1000) ok(Math.max(...files.tops) - Math.min(...files.tops) <= 8, `the Tab Studio file bar is one line (${files.n} items, tops ${[...new Set(files.tops)]})`);
    else ok(files.over <= 1, `the phone file bar does not scroll sideways (${files.over}px)`);
    // open menu on a phone: inside the screen
    await q(`(() => { document.querySelector('#ws-tabstudio .ts-filesong')?.setAttribute('open', ''); document.querySelector('#ws-tabstudio .ts-dl').open = true; return 1; })()`);
    await wait(300);
    const pop = await q(`(() => { const r = document.querySelector('#ws-tabstudio .ts-dl-pop').getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), w: innerWidth }; })()`);
    ok(pop.l >= 0 && pop.r <= pop.w, `the open menu is inside the screen (${pop.l}..${pop.r} of ${pop.w})`);
    await b.screenshot(`/tmp/dl1-tabstudio-${width}.png`);
    await q(`(() => { document.querySelector('#ws-tabstudio .ts-dl').open = false; return 1; })()`);

    // ---- media list: original bytes under the original name
    await q(`(async () => { const { addMedia } = await import('/js/media.js'); const { writeMidi } = await import('/js/midi.js');
      const mid = writeMidi([{ name: 'x', ch: 0, notes: [{ tick: 0, note: 60, len: 240 }, { tick: 480, note: 62, len: 240 }] }], { bpm: 100 });
      const r = await addMedia(new File([mid], 'my riff.mid', { type: 'audio/midi' }), 'my riff.mid'); window.__midId = r.id; window.__midBytes = Array.from(mid); return 1; })()`);
    await q(`(() => { window.__pvm.setMode('studio'); window.__pvm.ui.openTab('media'); return 1; })()`);
    await wait(800);
    const cards = await q(`[...document.querySelectorAll('.media-item')].filter((c) => c.querySelector('.thumb.kind-tab, .thumb.kind-midi')).map((c) => ({ name: c.querySelector('.media-name').textContent, dl: !!c.querySelector('.media-acts [aria-label^="Download "]') }))`);
    ok(cards.length >= 2 && cards.every((c) => c.dl), `every Guitar Pro and MIDI card in the media list has a Download button (${cards.length} cards)`);
    const nonTab = await q(`[...document.querySelectorAll('.media-item')].filter((c) => !c.querySelector('.thumb.kind-tab, .thumb.kind-midi') && c.querySelector('.media-acts [aria-label^="Download "]')).length`);
    ok(nonTab === 0, 'no other kind of file got a Download button');
    for (const nm of ['my riff.mid', 'dl-4-4.gp']) {
      const before = await q(`window.__dl.length`);
      await q(`(() => { const c = [...document.querySelectorAll('.media-item')].find((c) => c.querySelector('.media-name').textContent === ${JSON.stringify(nm)}); c.querySelector('.media-acts [aria-label^="Download "]').click(); return 1; })()`);
      await pending();
      const got = await q(`window.__dl[${before}] || null`);
      const orig = await q(`(async () => { const b = await window.__pvm.media.blob([...window.__pvm.media.all()].find((m) => m.name === ${JSON.stringify(nm)}).id); const u = new Uint8Array(await b.arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); })()`);
      ok(got && got.name === nm && got.b64 === orig, `media list: “${nm}” downloads byte for byte under its own name`);
    }
    const cardFit = await q(`(() => [...document.querySelectorAll('.media-item')].filter((c) => c.querySelector('.thumb.kind-tab, .thumb.kind-midi')).map((c) => { const a = c.querySelector('.media-acts'); const cr = c.getBoundingClientRect(); const ar = [...a.children].reduce((m, k) => Math.max(m, k.getBoundingClientRect().right), 0); return Math.round(ar - cr.right); }))()`);
    ok(cardFit.every((x) => x <= 1), `the buttons stay inside the card (overflow ${cardFit.join(',')} px)`);
    const acts = await q(`(() => { const bad = []; document.querySelectorAll('.media-acts:not(.wrap)').forEach((e) => { const ks = [...e.children]; const t = ks.map((k) => k.getBoundingClientRect().top); if (Math.max(...t) - Math.min(...t) > 8) bad.push(1); }); return bad.length; })()`);
    ok(acts === 0, 'the media card button rows are one line');

    // ---- the song's Files tab
    await q(`(async () => { const { newSong } = await import('/js/manager/model.js'); const { addTabs } = await import('/js/manager/files.js'); const pv = window.__pvm; pv.setMode('manager');
      const song = newSong('Download song'); const rec = [...pv.media.all()].find((m) => m.name === 'dl-4-4.gp'); addTabs(song, [rec]);
      pv.manager.store.update((d) => { d.songs.push(Object.assign(song, { artistId: pv.manager.currentArtist() })); }); window.__songId = song.id; return 1; })()`);
    await q(`(() => { window.__pvm.manager.go('songs', window.__songId, 'files'); return 1; })()`);
    await until(`!!document.querySelector('.mgr-file.tab')`, 'the Files tab shows the tab');
    const fb = await q(`(() => { const a = document.querySelector('.mgr-file.tab [aria-label^="Download "]'); return a ? a.getAttribute('aria-label') : null; })()`);
    ok(fb === 'Download dl-4-4.gp', `the song's Files tab has a Download button on the tab (${fb})`);
    const before = await q(`window.__dl.length`);
    await q(`(() => { document.querySelector('.mgr-file.tab [aria-label^="Download "]').click(); return 1; })()`);
    await pending();
    const got = await q(`window.__dl[${before}] || null`);
    const orig = await q(`(async () => { const b = await window.__pvm.media.blob([...window.__pvm.media.all()].find((m) => m.name === 'dl-4-4.gp').id); const u = new Uint8Array(await b.arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); })()`);
    ok(got && got.name === 'dl-4-4.gp' && got.b64 === orig, 'Files tab: the tab downloads byte for byte under its own name');
    const rowLine = await q(`(() => { const r = document.querySelector('.mgr-file.tab > .row'); const t = [...r.children].map((k) => k.getBoundingClientRect().top); return Math.max(...t) - Math.min(...t); })()`);
    if (width >= 1000) ok(rowLine <= 8, `the Files tab button row is one line (${rowLine}px)`);
    await b.screenshot(`/tmp/dl1-files-${width}.png`);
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
