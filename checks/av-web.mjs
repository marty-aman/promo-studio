// Browser check for "audio on every video add" and the one-line button rows, in headless Firefox: node checks/av-web.mjs
// At 1440 and 390 px: a video WITH sound added through each path (Add on a file, Add to main track, upload and drop,
// From your songs / Import from song, picture-in-picture, the layer's Add at the playhead, the opener hook) gets a
// linked audio block (clip muted, block carries the sound); a silent video gets none; the setting off gives none;
// a song as the soundtrack gives one unless the project's "Also when the edit has a song" was turned off (on for new projects and for old saves). Then the button rows
// (header, timeline toolbar, file cards and song file rows) measure as one line by element tops.
import { spawn } from 'node:child_process';
import { launchFirefox } from './bidi.mjs';

const PORT = Number(process.env.AV_PORT || 8861);
const server = spawn('node', ['server.js'], { env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
let pass = 0;
const fails = [];
const ok = (cond, msg) => (cond ? (pass++, console.log(`  ok  ${msg}`)) : (fails.push(msg), console.log(`  FAIL ${msg}`)));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// a 2 s webm made in the page; with sound it mixes a tone in
const MK = `(() => { window.__mk = async (name, withSound) => {
  const c = document.createElement('canvas'); c.width = 180; c.height = 320; const g = c.getContext('2d');
  const st = c.captureStream(15); let ac = null, osc = null;
  if (withSound) { ac = new AudioContext(); const dest = ac.createMediaStreamDestination(); osc = ac.createOscillator(); osc.frequency.value = 440; osc.connect(dest); osc.start(); dest.stream.getAudioTracks().forEach((t) => st.addTrack(t)); }
  const rec = new MediaRecorder(st, { mimeType: withSound ? 'video/webm;codecs=vp8,opus' : 'video/webm;codecs=vp8' });
  const parts = []; rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
  let on = true; (function paint() { if (!on) return; g.fillStyle = 'hsl(' + ((performance.now() / 8) % 360) + ',70%,50%)'; g.fillRect(0, 0, 180, 320); requestAnimationFrame(paint); })();
  const done = new Promise((r) => (rec.onstop = r)); rec.start(200); await new Promise((r) => setTimeout(r, 2000)); on = false; rec.stop(); await done;
  if (ac) { osc.stop(); ac.close(); }
  return new File(parts, name, { type: 'video/webm' });
};
return true; })()`;

const RESET = (song, settings, withSong = false) => `(() => {
  localStorage.setItem('pvm.settings.v1', JSON.stringify(Object.assign({ autoLyricsOnline: false }, ${JSON.stringify(settings || {})})));
  const { store } = window.__pvm;
  store.update((d) => { d.duration = 12; d.clips = []; d.layers = []; d.audioTracks = []; d.lyrics = []; d.endCard.enabled = false; d.song = ${song ? `{ mediaId: window.__ids.song, offset: 0, volume: 1, fadeIn: 0, fadeOut: 0 }` : 'null'}; d.layerVis = {}; d.linkAudioSong = ${withSong ? 'true' : 'false'}; });
  return 1; })()`;

// how many clips (main + layers) there are, and how many are linked to a block whose clip is muted
const STATE = `(() => { const p = window.__pvm.store.get();
  const clips = [...p.clips, ...(p.layers || []).filter((l) => l.type === 'video').flatMap((l) => l.clips || [])];
  const linked = clips.filter((c) => c.linkId && p.audioTracks.some((a) => a.linkId === c.linkId));
  return { clips: clips.length, linked: linked.length, muted: linked.every((c) => c.volume === 0), blocks: p.audioTracks.filter((a) => a.linkId).length }; })()`;

// the visible direct children of `sel` elements that sit on more than one line (by their tops), as text
const WRAPS = (sel) => `(() => { const bad = []; document.querySelectorAll(${JSON.stringify(sel)}).forEach((e) => {
  const r = e.getBoundingClientRect(); if (!r.width || !r.height) return;
  const ks = [...e.children].filter((c) => { const b = c.getBoundingClientRect(); return b.width > 0 && b.height > 0 && getComputedStyle(c).position !== 'absolute'; });
  if (ks.length < 2) return; const tops = ks.map((k) => { const b = k.getBoundingClientRect(); return b.top + b.height / 2; }); // the middle of each, so a taller neighbour is not a second line
  if (Math.max(...tops) - Math.min(...tops) > 8) bad.push(e.className + ': ' + ks.map((k) => (k.textContent || k.getAttribute('aria-label') || '').trim().slice(0, 12)).join(' / ')); });
  return bad; })()`;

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
    await q(MK);
    await q(`(async () => { const { addMedia } = await import('/js/media.js');
      const A = await addMedia(await window.__mk('sound.webm', true), 'sound.webm');
      const B = await addMedia(await window.__mk('silent.webm', false), 'silent.webm');
      const S = await addMedia(await window.__mk('song.webm', true), 'song.webm');
      window.__ids = { A: A.id, B: B.id, song: S.id }; return 1; })()`);
    const ids = await q('window.__ids');
    ok(ids.A && ids.B, 'two generated videos (with and without sound) are in the library');
    const add = (code) => q(`(async () => { ${code}; await new Promise((r) => setTimeout(r, 400)); return 1; })()`);
    const act = (name, code) => ({ name, code });
    const paths = [
      act('Add (new full-length layer)', `window.__pvm.panels.actions.addVideoLayer(window.__pvm.media.get('X'))`),
      act('Add to main track', `window.__pvm.panels.actions.addClip(window.__pvm.media.get('X'))`),
      act('upload / drop (importFiles)', `await window.__pvm.panels.importFiles([window.__file])`),
      act('From your songs / Import from song: Add', `window.__pvm.ui.sendToEdit('X', 'layer')`),
      act('From your songs: Add to main track', `window.__pvm.ui.sendToEdit('X', 'clip')`),
      act('picture-in-picture', `window.__pvm.ui.sendToEdit('X', 'overlay')`),
      act('opener hook (Add as intro)', `const { hookOpeners } = await import('/js/page-tools.js'); const { HOOK_OPENERS } = await import('/js/hooks.js');
        const pm = window.__pvm; const el = hookOpeners({ store: pm.store, engine: pm.engine, ui: pm.ui, settings: {}, panels: pm.panels });
        const card = [...el.querySelectorAll('article')].find((a) => ![...a.querySelectorAll('p')].some((p) => /happens in the app/.test(p.textContent))) || el.querySelector('article');
        const sel = card.querySelector('select'); sel.value = 'X'; [...card.querySelectorAll('button')].find((x) => /intro/i.test(x.textContent)).click()`),
    ];
    for (const p of paths) {
      await q(RESET(false));
      await q(`(() => { window.__file = new File([window.__pvm.media.get('${ids.A}').blob], 'sound2.webm', { type: 'video/webm' }); return 1; })()`);
      await add(p.code.replaceAll('X', ids.A));
      const s = await q(STATE);
      ok(s.clips >= 1 && s.linked >= 1 && s.blocks >= 1 && s.muted, `${p.name}: the video gets a linked audio layer (${s.linked}/${s.clips} clips linked, clip muted)`);
    }
    // silent file through the plain paths
    await q(RESET(false));
    await add(`window.__pvm.panels.actions.addVideoLayer(window.__pvm.media.get('${ids.B}')); window.__pvm.panels.actions.addClip(window.__pvm.media.get('${ids.B}'))`);
    let s = await q(STATE);
    ok(s.clips === 2 && s.linked === 0 && s.blocks === 0, 'a video with no sound gets no audio layer');
    // the setting off
    await q(RESET(false, { linkAudio: false }));
    await add(`window.__pvm.panels.actions.addVideoLayer(window.__pvm.media.get('${ids.A}'))`);
    s = await q(STATE);
    ok(s.clips === 1 && s.blocks === 0, 'with the setting off no audio layer is added');
    // a song as the soundtrack: on by default for a new project, off for a save that has no value
    await q(`(async () => { const { newProject, normalizeProject } = await import('/js/state.js'); const old = normalizeProject({ name: 'old', clips: [], song: null }); window.__dflt = { fresh: newProject().linkAudioSong, old: 'linkAudioSong' in old }; return 1; })()`);
    const dflt = await q('window.__dflt');
    ok(dflt.fresh === true && dflt.old === false, 'a new project has "Also when the edit has a song" on; a save from before has none (treated as on when adding)');
    await q(RESET(true, {}, true));
    await add(`window.__pvm.panels.actions.addVideoLayer(window.__pvm.media.get('${ids.A}'))`);
    s = await q(STATE);
    ok(s.linked === 1 && s.muted, 'with a song and the project setting on (the new default) the sound is added next to the song');
    await q(RESET(true, {}, false));
    await add(`window.__pvm.panels.actions.addVideoLayer(window.__pvm.media.get('${ids.A}'))`);
    s = await q(STATE);
    ok(s.clips === 1 && s.blocks === 0, 'with a song and the project setting turned off the sound stays off');
    await q(RESET(true, {}, true));
    await q(`(() => { delete window.__pvm.store.get().linkAudioSong; window.__pvm.store.update((d) => { delete d.linkAudioSong; }); return 1; })()`);
    await add(`window.__pvm.panels.actions.addVideoLayer(window.__pvm.media.get('${ids.A}'))`);
    s = await q(STATE);
    ok(s.linked === 1 && s.muted, 'with a song and no project setting at all (an old save) the sound is added too');
    // the timeline shows it
    await q(RESET(true, {}, true));
    await add(`window.__pvm.panels.actions.addVideoLayer(window.__pvm.media.get('${ids.A}'))`);
    await until(`document.querySelectorAll('.tl-track.linkedrow').length >= 1`, 'a linked audio row is drawn');

    // ---- button rows: one line
    await q(RESET(false));
    await add(`window.__pvm.panels.actions.addVideoLayer(window.__pvm.media.get('${ids.A}'))`);
    await q(`(() => { window.__pvm.ui.openTab('media'); return 1; })()`);
    await wait(700);
    for (const sel of ['.topbar', '.studio-only', '.tl-toolbar', '.media-acts']) {
      const bad = await q(WRAPS(sel));
      ok(bad.length === 0, `${sel} is one line${bad.length ? ': ' + JSON.stringify(bad) : ''}`);
    }
    const hdr = await q(`(() => { const t = document.querySelector('.topbar'); const ks = [...t.querySelectorAll(':scope > *, :scope > .studio-only > *')].map((k) => k.getBoundingClientRect()).filter((r) => r.width > 0); ks.sort((a, b) => a.left - b.left);
      let overlap = 0; for (let i = 1; i < ks.length; i++) if (ks[i].left < ks[i - 1].right - 1) overlap++; const pw = document.querySelector('.panes-wrap'); return { overlap, panes: pw ? Math.round(pw.getBoundingClientRect().width) : 99, over: t.scrollWidth - t.clientWidth }; })()`);
    ok(hdr.overlap === 0 && (hdr.panes === 0 || hdr.panes >= 30), `header buttons do not overlap or squash (overlaps ${hdr.overlap}, Panes ${hdr.panes}px wide)`);
    const tl = await q(`(() => { const t = document.querySelector('.tl-toolbar'); return { over: t.scrollWidth - t.clientWidth }; })()`);
    ok(tl.over <= 1, `the timeline toolbar fits without scrolling (${tl.over}px over)`);
    // the song file rows: build one the way the Video tab does (a row with a thumb, a name and the Add buttons)
    const rows = await q(`(() => { const row = document.createElement('div'); row.className = 'song-files-item'; row.style.width = '300px';
      row.innerHTML = '<span class="song-files-noimg"></span><span class="song-files-name">A long footage name that must shrink</span><button class="btn sm primary">Add</button><button class="icon-btn ghost">x</button><button class="icon-btn ghost">y</button>';
      const host = document.createElement('div'); host.style.cssText = 'position:fixed;left:0;top:0;width:300px;z-index:99999'; host.append(row); document.body.append(host);
      const tops = [...row.children].map((c) => Math.round(c.getBoundingClientRect().top)); host.remove(); return tops; })()`);
    ok(Math.max(...rows) - Math.min(...rows) <= 6, `a song file row (name + Add + 2 icon buttons) is one line (${rows.join(',')})`);
    await b.screenshot(`/tmp/av1-check-${width}.png`);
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
