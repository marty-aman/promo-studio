// Browser check for the sound layer (sl1): a video with sound added through every path, in every project situation
// (new, old save with a song, opened from a file), gets a separate linked audio row under it, visible in the timeline, with no duplicate strip on the clip.
import { spawn } from 'node:child_process';
import { launchFirefox } from './bidi.mjs';

const PORT = Number(process.env.SL_PORT || 8941);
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


const RESET = (song) => `(() => {
  localStorage.setItem('pvm.settings.v1', JSON.stringify({ autoLyricsOnline: false }));
  const { store } = window.__pvm;
  store.update((d) => { d.duration = 12; d.clips = []; d.layers = []; d.audioTracks = []; d.lyrics = []; d.endCard.enabled = false; d.song = ${song ? `{ mediaId: window.__ids.song, offset: 0, volume: 1, fadeIn: 0, fadeOut: 0 }` : 'null'}; d.layerVis = {}; d.linkAudioSong = true; });
  return 1; })()`;
const STATE = `(() => { const p = window.__pvm.store.get();
  const clips = [...p.clips, ...(p.layers || []).filter((l) => l.type === 'video').flatMap((l) => l.clips || [])];
  const linked = clips.filter((c) => c.linkId && p.audioTracks.some((a) => a.linkId === c.linkId));
  return { clips: clips.length, linked: linked.length, clipVol: clips.map((c) => c.volume), blockVol: p.audioTracks.map((a) => a.volume), desync: p.audioTracks.map((a) => !!a.desync) }; })()`;
const DOM = `(() => { const lr = [...document.querySelectorAll('.tl-track.linkedrow')];
  const lock = document.querySelector('.linkedrow .tl-chain');
  return { rows: lr.length, strips: document.querySelectorAll('.tl-track:not(.linkedrow) .clip-wave').length, lockLabel: lock ? lock.getAttribute('aria-label') : null, lockSvg: lock ? !!lock.querySelector('svg') : false, lockedAttr: (document.querySelector('.linkedrow .tl-block') || {}).dataset ? document.querySelector('.linkedrow .tl-block').dataset.locked : null,
    mute: !!document.querySelector('.tl-head.linkedrow .tl-eye'), own: document.querySelectorAll('.clip-own-sound').length, gaps: (document.querySelector('.tl-sound-gaps') || {}).textContent || null }; })()`;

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
      const S = await addMedia(await window.__mk('song.webm', true), 'song.webm');
      window.__ids = { A: A.id, song: S.id }; return 1; })()`);
    const ids = await q('window.__ids');
    const add = (code) => q(`(async () => { ${code}; await new Promise((r) => setTimeout(r, 600)); return 1; })()`);
    const A = `window.__pvm.media.get('${ids.A}')`;

    // 1. the song's music video lined up with the song (videoPoint) used to stay silent with no layer: now it has one at 100%
    await q(RESET(true));
    await add(`window.__vp = window.__pvm.ui.songSync.videoPoint; window.__pvm.ui.songSync.videoPoint = () => 1; window.__pvm.panels.actions.addClip(${A}); window.__pvm.ui.sendToEdit('${ids.A}', 'overlay')`);
    let s = await q(STATE);
    ok(s.clips === 2 && s.linked === 2, `a music video lined up with the song still gets its sound layers (${s.linked}/${s.clips})`);
    ok(s.clipVol.every((v) => v === 0) && s.blockVol.every((v) => v === 1), `video layers carry no sound, sound layers at 100% (${JSON.stringify([s.clipVol, s.blockVol])})`);
    await q(`(() => { window.__pvm.ui.songSync.videoPoint = window.__vp; return 1; })()`);

    // 2. normal add: separate row, lock icon, locked by default, unlock and lock again
    await q(RESET(false));
    await add(`window.__pvm.panels.actions.addVideoLayer(${A})`);
    await wait(600);
    let d = await q(DOM);
    ok(d.rows === 1 && d.strips === 0, `separate sound row, no strip on the clip (${JSON.stringify(d)})`);
    ok(d.lockSvg && /Unlock/.test(d.lockLabel || '') && d.lockedAttr === 'true', `the lock button is there and locked by default (${d.lockLabel})`);
    await q(`document.querySelector('.linkedrow .tl-chain').click()`);
    await wait(400);
    d = await q(DOM); s = await q(STATE);
    ok(s.desync[0] === true && /Lock the audio/.test(d.lockLabel || '') && d.lockedAttr === 'false', `the lock opens: desynced and labelled to lock again (${d.lockLabel})`);
    await q(`document.querySelector('.linkedrow .tl-chain').click()`);
    await wait(400);
    s = await q(STATE);
    ok(s.desync[0] === false, 'clicking again locks (re-syncs) it');

    // 3. mute on the sound row silences the export plan
    ok(d.mute, 'the sound row has a mute button in its head');
    const heard = `(async () => { const { audioPlan } = await import('/js/exportplan.js'); const p = window.__pvm.store.get(); return audioPlan(p, 0, p.duration).items.filter((i) => i.mediaId === '${ids.A}').length; })()`;
    ok((await q(heard)) === 1, 'before muting: the sound is in the export');
    await q(`document.querySelector('.tl-head.linkedrow .tl-eye').click()`);
    await wait(400);
    ok((await q(heard)) === 0, 'after muting the sound row: nothing of it in the export');

    // 4. an older edit: clips with sound and no layer show the strip with a button, and a count in the ruler head
    await q(RESET(false));
    await q(`(() => { localStorage.setItem('pvm.settings.v1', JSON.stringify({ autoLyricsOnline: false, linkAudio: false })); return 1; })()`);
    await add(`window.__pvm.panels.actions.addVideoLayer(${A}); window.__pvm.panels.actions.addClip(${A})`);
    await q(`(() => { localStorage.setItem('pvm.settings.v1', JSON.stringify({ autoLyricsOnline: false })); return 1; })()`);
    await until(`document.querySelectorAll('.clip-wave').length >= 1`, 'strip drawn on an old clip');
    d = await q(DOM);
    ok(d.rows === 0 && d.own >= 1 && /2/.test(d.gaps || ''), `old edit: strip with its own-layer button and the count in the ruler head (${JSON.stringify(d)})`);
    await q(`document.querySelector('.clip-own-sound').click()`);
    await wait(500);
    s = await q(STATE); d = await q(DOM);
    ok(s.linked === 1 && d.rows === 1, `the strip button gives that one clip its own sound layer (${s.linked})`);
    await q(`document.querySelector('.tl-sound-gaps').click()`);
    await wait(500);
    s = await q(STATE); d = await q(DOM);
    ok(s.linked === 2 && d.gaps === null, `the ruler head button gives the rest theirs and goes away (${s.linked})`);
    await b.screenshot(`/tmp/sl1-check-${width}.png`);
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
