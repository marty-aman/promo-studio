// Browser check for the audio-layer bug (au2): a video with sound added through every path, in every project situation
// (new, old save with a song, opened from a file), gets a separate linked audio row under it, visible in the timeline, with no duplicate strip on the clip.
import { spawn } from 'node:child_process';
import { launchFirefox } from './bidi.mjs';

const PORT = Number(process.env.AU_PORT || 8893);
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


// geometry of the timeline: the row under the video clip's row, is it there, inside the scroller's viewport, and does the video clip draw no strip of its own
const GEO = `(() => { const p = window.__pvm.store.get();
  const rows = [...document.querySelectorAll('.tl-track')];
  const lr = rows.filter((r) => r.classList.contains('linkedrow'));
  const scroller = (el) => { for (let n = el.parentElement; n; n = n.parentElement) { const oy = getComputedStyle(n).overflowY; if ((oy === 'auto' || oy === 'scroll') && n.scrollHeight > n.clientHeight + 1) return n; } return null; };
  const sc = (lr[0] && (scroller(lr[0]) || lr[0].closest('.tl-scroll'))) || null;
  const view = (r) => { const b = r.getBoundingClientRect(); const s = scroller(r); const v = s ? s.getBoundingClientRect() : { top: 0, bottom: innerHeight }; return b.height > 0 && b.top >= v.top - 1 && b.bottom <= v.bottom + 1; };
  const under = lr.every((r) => { const i = rows.indexOf(r); return i > 0 && /video|clips|layer/.test(rows[i - 1].className + (rows[i - 1].dataset.track || '')); });
  const waves = document.querySelectorAll('.tl-track:not(.linkedrow) .clip-wave').length;
  const blocks = lr.map((r) => r.querySelectorAll('.tl-block').length).reduce((a, b) => a + b, 0);
  const wavesOnLinked = lr.reduce((n, r) => n + r.querySelectorAll('canvas').length, 0);
  const lastA = p.audioTracks[p.audioTracks.length - 1]; const lastRow = lastA && document.querySelector('.linkedrow [data-id="' + lastA.id + '"]'); const lastInView = !!lastRow && view(lastRow.closest('.tl-track'));
  return { lastInView, rows: lr.length, blocks, inView: lr.length > 0 && lr.every(view), under, clipWaves: waves, linkedCanvas: wavesOnLinked }; })()`;

const OLD_SAVE = (withSong) => `(async () => { const { normalizeProject } = await import('/js/state.js');
  const raw = { name: 'old', duration: 12, clips: [], layers: [], audioTracks: [], song: ${withSong ? `{ mediaId: window.__ids.song, offset: 0, volume: 1, fadeIn: 0, fadeOut: 0 }` : 'null'} };
  window.__pvm.store.replace(normalizeProject(JSON.parse(JSON.stringify(raw)))); return 'linkAudioSong' in window.__pvm.store.get() ? window.__pvm.store.get().linkAudioSong : 'absent'; })()`;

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
    await q(MK);
    await q(`(async () => { const { addMedia } = await import('/js/media.js');
      const A = await addMedia(await window.__mk('sound.webm', true), 'sound.webm');
      const B = await addMedia(await window.__mk('silent.webm', false), 'silent.webm');
      const S = await addMedia(await window.__mk('song.webm', true), 'song.webm');
      window.__ids = { A: A.id, B: B.id, song: S.id }; return 1; })()`);
    const ids = await q('window.__ids');
    ok(ids.A && ids.B, 'generated videos are in the library');
    const add = (code) => q(`(async () => { ${code}; await new Promise((r) => setTimeout(r, 500)); return 1; })()`);
    const paths = [
      ['media list Add (new layer)', `window.__pvm.panels.actions.addVideoLayer(window.__pvm.media.get('X'))`],
      ['Add to main track', `window.__pvm.panels.actions.addClip(window.__pvm.media.get('X'))`],
      ['upload / drop / paste (importFiles)', `await window.__pvm.panels.importFiles([window.__file])`],
      ['From your songs / Import from song Add', `window.__pvm.ui.sendToEdit('X', 'layer')`],
      ['From your songs Add to main track', `window.__pvm.ui.sendToEdit('X', 'clip')`],
      ['stock Add (addVideoLayer)', `window.__pvm.panels.actions.addVideoLayer(window.__pvm.media.get('X'), {})`],
      ['picture-in-picture', `window.__pvm.ui.sendToEdit('X', 'overlay')`],
      ['multi-file (three at once)', `const m = window.__pvm.media.get('X'); window.__pvm.panels.actions.addVideoLayer(m); window.__pvm.panels.actions.addVideoLayer(m); window.__pvm.panels.actions.addClip(m)`],
    ];
    // project situations: [name, setup code returning a promise]
    const situations = [
      ['new project, no song', `(async () => { ${RESET(false).slice(0, 0)} })()`, RESET(false)],
      ['new project with a song (field on)', null, RESET(true, {}, true)],
      ['old project with a song (no field)', null, OLD_SAVE(true)],
      ['project opened from a file, with a song', null, OLD_SAVE(true)],
    ];
    for (const [sname, , setup] of situations) {
      for (const [pname, code] of paths) {
        await q(setup);
        await q(`(() => { window.__file = new File([window.__pvm.media.get('${ids.A}').blob], 'sound2.webm', { type: 'video/webm' }); return 1; })()`);
        await add(code.replaceAll('X', ids.A));
        const s = await q(STATE);
        const single = !/multi/.test(pname);
        await wait(300);
        const g = await q(GEO);
        const want = /overlay|picture/.test(pname) ? 1 : s.clips;
        ok(s.clips >= 1 && s.linked === s.clips && s.muted, `[${sname}] ${pname}: every video has a linked audio layer (${s.linked}/${s.clips}), clip muted`);
        ok(g.rows >= 1 && g.blocks === s.linked && g.under && (single ? g.inView : g.lastInView), `[${sname}] ${pname}: audio row drawn under the video and ${single ? 'inside' : 'the newest one inside'} the timeline viewport (rows ${g.rows}, blocks ${g.blocks}, under ${g.under}, inView ${g.inView}, newest ${g.lastInView})`);
        ok(g.clipWaves === 0 && g.linkedCanvas >= g.blocks, `[${sname}] ${pname}: no second strip on the video clip (${g.clipWaves}), waveform on the audio row (${g.linkedCanvas})`);
      }
    }
    // sound known late / unreadable: the layer is still made
    for (const [what, setup] of [['sound not read yet', `delete r.noAudio; delete r.hasSound; delete r.waveError;`], ['waveform skipped (big file)', `r.waveError = 'skipped'; delete r.noAudio;`], ['waveform failed', `r.waveError = 'failed'; delete r.noAudio;`]]) {
      await q(RESET(true, {}, true));
      await add(`const r = window.__pvm.media.get('${ids.A}'); ${setup} window.__pvm.panels.actions.addVideoLayer(r)`);
      const s = await q(STATE);
      ok(s.linked === 1 && s.muted, `${what}: the video still gets its audio layer`);
    }
    // silent video, setting off, field explicitly off
    await q(RESET(true, {}, true));
    await add(`window.__pvm.panels.actions.addVideoLayer(window.__pvm.media.get('${ids.B}'))`);
    let s = await q(STATE);
    ok(s.clips === 1 && s.blocks === 0, 'a video with no sound gets no audio layer');
    await q(RESET(false, { linkAudio: false }));
    await add(`window.__pvm.panels.actions.addVideoLayer(window.__pvm.media.get('${ids.A}'))`);
    s = await q(STATE);
    ok(s.clips === 1 && s.blocks === 0, 'the setting off gives no audio layer');
    await q(RESET(true, {}, false));
    await add(`window.__pvm.panels.actions.addVideoLayer(window.__pvm.media.get('${ids.A}'))`);
    s = await q(STATE);
    ok(s.clips === 1 && s.blocks === 0, 'a project that chose "Also when the edit has a song" off keeps it off (also after save and open)');
    const kept = await q(`(async () => { const { normalizeProject, serializeProject } = await import('/js/state.js'); const p = window.__pvm.store.get(); const back = normalizeProject(JSON.parse(JSON.stringify(p))); return back.linkAudioSong; })()`);
    ok(kept === false, 'the explicit off survives a save and open');

    // old project: clips with sound and no audio layer; Split sound and "Add sound layers for all clips"
    await q(OLD_SAVE(false));
    await q(`(() => { localStorage.setItem('pvm.settings.v1', JSON.stringify({ autoLyricsOnline: false, linkAudio: false })); return 1; })()`);
    await add(`const pm = window.__pvm; pm.panels.actions.addVideoLayer(pm.media.get('${ids.A}')); pm.panels.actions.addClip(pm.media.get('${ids.A}')); pm.panels.actions.addClip(pm.media.get('${ids.B}'));`);
    await q(`(() => { localStorage.setItem('pvm.settings.v1', JSON.stringify({ autoLyricsOnline: false })); return 1; })()`);
    s = await q(STATE);
    ok(s.clips === 3 && s.blocks === 0, 'old-style project: three clips with no audio layers');
    const rows0 = await q(GEO);
    ok(rows0.rows === 0, 'old-style project draws no audio rows');
    await q(`(() => { const p = window.__pvm.store.get(); window.__pvm.ui.select({ type: 'clip', id: p.clips[0].id }); return 1; })()`);
    await wait(500);
    const hasBtn = await q(`(() => !![...document.querySelectorAll('button')].find((x) => /Split sound to its own layer/.test(x.textContent)))()`);
    ok(hasBtn, 'the clip inspector offers "Split sound to its own layer"');
    const hasAll = await q(`(() => !![...document.querySelectorAll('button')].find((x) => /Add sound layers for all clips/.test(x.textContent)))()`);
    ok(hasAll, 'the clip inspector offers "Add sound layers for all clips"');
    await q(`(() => { [...document.querySelectorAll('button')].find((x) => /Add sound layers for all clips/.test(x.textContent))?.click(); return 1; })()`);
    await wait(700);
    s = await q(STATE);
    ok(s.linked === 2 && s.blocks === 2 && s.muted, `"Add sound layers for all clips": the two clips with sound get a layer, the silent one does not (${s.linked} linked)`);
    const g2 = await q(GEO);
    ok(g2.rows >= 1 && g2.blocks === 2 && g2.inView && g2.clipWaves === 0, `after it: rows drawn, in view, no duplicate strips (${JSON.stringify(g2)})`);
    await q(`(() => { window.__pvm.store.undo && window.__pvm.store.undo(); return 1; })()`);
    s = await q(STATE);
    ok(s.blocks === 0, 'one undo step takes them all back');
    await b.screenshot(`/tmp/au2-check-${width}.png`);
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
