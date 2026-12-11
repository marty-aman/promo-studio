// A song's Playthroughs (Files tab): guitar, bass, drum, vocal or band playthrough videos kept on the song, listed under
// instrument sections (Drums, Guitar, Bass, Vocals, Keys, Full band, Other or your own), each with a name,
// one picked as the default, a timestamp sync with the song (matched pairs, a side-by-side comparison) and the option
// to use a video's own sound as the song. The files live in the shared media library like every other song file;
// the maths is in ../playthrough.js (unit tested).
import { h, button, iconButton, toast } from '../dom.js';
import { driveButton } from '../gdrive.js';
import { media as mediaLib, ensureLoaded } from '../media.js';
import { syncStem } from '../autosync.js';
import {
  playthroughsOf, playthroughName, playthroughDefault, setDefaultPlaythrough, removePlaythrough, addPlaythroughs, addPair, setVideoAudio, songAudioChoice, describeSongAudio,
  mappingOf, describeMapping, normalizePairs, SECTIONS, ALWAYS_SECTIONS, groupPlaythroughs, sectionOf, normalizeSection, setPlaythroughSection,
} from '../playthrough.js';

const VIDEO_ACCEPT = 'video/*,.mp4,.mov,.webm,.m4v';
const FPS = 30; // one frame nudge
const len = (s) => (s && Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}` : '');
/** 1:05.250 */
export const fmtMs = (t) => {
  const a = Math.abs(t);
  const m = Math.floor(a / 60);
  return `${t < 0 ? '−' : ''}${m}:${(a - m * 60).toFixed(3).padStart(6, '0')}`;
};

/**
 * The comparison view's state, kept while the page is rebuilt (every edit rebuilds it): T = song playhead (s),
 * delta = how far the playthrough's playhead is from where the pairs put it (s), hear = which sound is on.
 */
export const ptUI = { open: '', songId: '', T: 0, delta: 0, hear: 'both', playing: false, zoom: 1, v0: 0, suggest: null, audio: null, video: null, raf: 0, waves: new Map() };

function stop() {
  ptUI.playing = false;
  cancelAnimationFrame(ptUI.raf);
  ptUI.audio && ptUI.audio.pause();
  ptUI.video && ptUI.video.pause();
}
/** Close the comparison (and silence it). */
export function closeCompare() {
  stop();
  ptUI.open = '';
  ptUI.audio = ptUI.video = null;
}

/** The Playthroughs section of a song's Files tab. `kit` = { upload, fromLibrary, missing, send, busy, withSrc } from page-files.js. */
export function playthroughSection(ctx, song, S, kit) {
  const st = ctx.studio;
  const list = playthroughsOf(song);
  const info = (id) => st.mediaInfo(id);
  const choice = songAudioChoice(song, (id) => !!info(id));
  const songFile = song.audioId && info(song.audioId);
  const def = playthroughDefault(song);
  const attachTo = (section) => (s, added) => addPlaythroughs(s, added, section);
  const followSound = () => st.followSongSound && st.followSongSound(song.id);
  const setSound = (on) => {
    ctx.update(S((s) => setVideoAudio(s, on)));
    followSound();
  };
  const edit = (id, fn) => S((x, v) => {
    const y = playthroughsOf(x).find((z) => z.id === id);
    if (y) fn(y, v);
  });

  // the built-in names plus the section names already in use (your own ones), and `cur` when it is neither
  const used = groupPlaythroughs(list).map((g) => g.section);
  const sectionNames = (cur) => [...new Set([...SECTIONS, ...used, cur])];
  const rowOf = new Map();
  list.forEach((pt) => {
    const m = info(pt.mediaId);
    const drop = () => {
      ctx.update(S((x) => removePlaythrough(x, pt.id)));
      if (ptUI.open === pt.id) closeCompare();
      followSound();
    };
    if (!m) return rowOf.set(pt.id, kit.missing('Playthrough', drop, pt.mediaId));
    const name = playthroughName(pt, m.name);
    const isDef = def && def.id === pt.id;
    const map = mappingOf(pt);
    const open = ptUI.open === pt.id;
    rowOf.set(pt.id, h(
      'div',
      { class: `mgr-file playthrough${open ? ' open' : ''}`, 'data-pt': pt.id },
      h(
        'div',
        { class: 'mgr-stem-head' },
        h('input', {
          type: 'text',
          class: 'mgr-stem-name',
          'data-k': `pt-label-${pt.id}`,
          value: pt.label || '',
          placeholder: m.name.replace(/\.[a-z0-9]+$/i, ''),
          maxlength: 80,
          'aria-label': `Name for ${m.name}`,
          title: `File: ${m.name}`,
          onchange: (e) => ctx.update(edit(pt.id, (y) => (y.label = e.target.value.trim().slice(0, 80)))),
        }),
        h('span', { class: 'muted tiny' }, len(m.duration)),
        isDef ? h('span', { class: 'mgr-chip ok', 'data-k': 'pt-default', title: 'Used first: for the song’s sound when that is on, and when the video studio needs one' }, 'Default') : button('Make default', () => (ctx.update(S((x) => setDefaultPlaythrough(x, pt.id))), followSound()), { variant: 'sm ghost', title: 'Use this playthrough first' }),
      ),
      m.name !== name ? h('span', { class: 'muted tiny', title: m.name }, m.name) : null,
      kit.withSrc(h('video', { controls: true, preload: 'none', playsinline: true, src: m.url || undefined, poster: m.thumb || undefined, 'aria-label': `Play ${name}` }), m),
      h('p', { class: 'small mgr-pt-sum', 'data-k': `pt-sum-${pt.id}` }, pt.pairs.length ? `${pt.pairs.length} sync pair${pt.pairs.length === 1 ? '' : 's'}. ${describeMapping(map)}` : 'Not synced with the song yet.'),
      h(
        'div',
        { class: 'row wrap' },
        h(
          'select',
          {
            class: 'mgr-pt-move',
            'data-k': `pt-section-${pt.id}`,
            'aria-label': `Section for ${name}`,
            title: 'Move to another section',
            onchange: (e) => ctx.update(S((x) => setPlaythroughSection(x, pt.id, e.target.value))),
          },
          sectionNames(sectionOf(pt)).map((n) => h('option', { value: n, selected: n === sectionOf(pt) }, n)),
        ),
        button(open ? 'Close the sync' : 'Sync with the song', () => ((ptUI.open === pt.id ? closeCompare() : openCompare(song, pt)), ctx.refresh ? ctx.refresh() : ctx.setTab('files')), { iconName: 'activity', variant: 'sm primary', title: 'Match moments of the playthrough with the song, side by side' }),
        button('Add', () => kit.send(m.id, 'playthrough-layer'), { iconName: 'plus', variant: 'sm', title: 'Add as a new layer at the playhead, lined up with the song by its pairs (its sound stays off)' }),
        button('Add to main track', () => kit.send(m.id, 'playthrough'), { variant: 'sm ghost', title: 'Add to the end of the main video track, lined up with the song by its pairs (its sound stays off)' }),
        button('Picture-in-picture', () => kit.send(m.id, 'playthrough-pip'), { iconName: 'layers', variant: 'sm', title: 'Add on top of the edit at the playhead, lined up with the song' }),
        iconButton('trash', `Remove ${name} from this song`, drop, 'ghost'),
      ),
      open ? compareView(ctx, song, pt, S, m) : null,
    ));
  });

  // one block per section: built-in ones that have playthroughs, plus Drums/Guitar/Bass/Vocals always as quiet add-targets
  const groups = groupPlaythroughs(list);
  const names = [...new Set([...ALWAYS_SECTIONS, ...groups.map((g) => g.section)])];
  const order = [...SECTIONS, ...names.filter((n) => !SECTIONS.includes(n))].filter((n) => names.includes(n));
  const sectionBlock = (name) => {
    const items = (groups.find((g) => g.section === name) || { items: [] }).items;
    const key = `pt:${name}`;
    const lib = kit.fromLibrary(key, ['video'], list.map((x) => x.mediaId), attachTo(name), `Pick from the library`);
    return h(
      'div',
      { class: `mgr-pt-group${items.length ? '' : ' quiet'}`, 'data-k': `pt-section-${name}`, 'data-count': items.length },
      h(
        'div',
        { class: 'mgr-pt-ghead row wrap' },
        h('h3', {}, `${name} · ${items.length}`),
        button(kit.busy(key) ? 'Uploading…' : `Add ${name.toLowerCase()} video`, () => kit.upload(key, VIDEO_ACCEPT, ['video'], true, attachTo(name), 'video files'), { iconName: 'plus', variant: `sm${items.length ? '' : ' primary'}`, disabled: kit.busy(key), title: `Upload a video into ${name}` }),
        lib,
      ),
      items.length ? h('div', { class: 'mgr-files' }, items.map((x) => rowOf.get(x.id))) : null,
    );
  };
  const custom = h('input', { type: 'text', class: 'mgr-pt-custom', 'data-k': 'pt-custom-section', maxlength: 30, placeholder: 'Keys, Full band, Other or your own section', 'aria-label': 'Section for the next upload' });
  const customSection = () => normalizeSection(custom.value); // '' = each file goes where its name points, else Other

  const noSong = !song.audioId && list.length && !choice.playthroughId;
  const soundBox = list.length
    ? h(
        'div',
        { class: `mgr-pt-sound${noSong ? ' offer' : ''}`, 'data-k': 'pt-sound' },
        h('p', { class: 'small', 'data-k': 'pt-sound-text' }, describeSongAudio(song, info)),
        noSong ? h('p', { class: 'small' }, 'This song has no song file yet. If a playthrough already has the song in it, use its sound as the song.') : null,
        h(
          'label',
          { class: 'mgr-inline' },
          h('input', { type: 'checkbox', checked: !!(song.files && song.files.videoAudio), 'data-k': 'pt-video-audio', onchange: (e) => setSound(e.target.checked) }),
          h('span', { class: 'small' }, 'Use the playthrough’s audio as the song'),
        ),
        song.files && song.files.videoAudio
          ? h('p', { class: 'muted tiny' }, `The default playthrough${def ? ` (“${playthroughName(def, (info(def.mediaId) || {}).name)}”)` : ''} plays as the song in the Video Studio, its waveform, tempo, lyric timing and every export. ${songFile ? 'The song file is left out of the mix, so nothing plays twice. ' : ''}Lyric timing, tab and music video syncs are read against this video’s own timeline.`)
          : h('p', { class: 'muted tiny' }, 'Off: the song file is the song. Turn it on when the video already has the song in it (or the song has no file).'),
      )
    : null;

  return h(
    'section',
    { class: 'mgr-sect', 'data-k': 'playthroughs' },
    h('h2', {}, `Playthroughs · ${list.length}`),
    h('p', { class: 'muted small' }, 'Guitar, bass, drum, vocal or band playthrough videos, listed by instrument. Name each one, pick a default, and match moments of it with the song so it lines up in the Video Studio. It can also stand in as the song when the video already has the song in it.'),
    soundBox,
    order.map(sectionBlock),
    h(
      'div',
      { class: 'row wrap mgr-pt-other' },
      custom,
      button(kit.busy('pt') ? 'Uploading…' : 'Upload to this section', () => kit.upload('pt', VIDEO_ACCEPT, ['video'], true, (s, added) => addPlaythroughs(s, added, customSection()), 'video files'), { iconName: 'upload', variant: 'sm', disabled: kit.busy('pt'), title: 'Type Keys, Full band, Other or a name of your own. Left empty, each video goes where its file name points, else Other' }),
      driveButton(VIDEO_ACCEPT, true, (fs) => kit.upload('pt', VIDEO_ACCEPT, ['video'], true, (s, added) => addPlaythroughs(s, added, customSection()), 'video files', fs)),
    ),
  );
}

// ------------------------------------------------------------ the comparison view

function openCompare(song, pt) {
  closeCompare();
  Object.assign(ptUI, { open: pt.id, songId: song.id, T: 0, delta: 0, hear: 'both', zoom: 1, v0: 0, suggest: null });
}

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

/** Peaks of one file for the comparison, read once ({ url, peaks, perSec, envelope, envRate, duration } or 'loading' / null). */
function waveOf(ctx, id, again) {
  const c = ptUI.waves.get(id);
  if (c) return c.value;
  const entry = { value: 'loading' };
  ptUI.waves.set(id, entry);
  ctx.studio.mediaWave(id).then((w) => {
    entry.value = w;
    again();
  });
  return entry.value;
}

function compareView(ctx, song, pt, S, ptRec) {
  const root = h('div', { class: 'mgr-pt-cmp', 'data-k': 'pt-compare' });
  ptUI.root = root;
  const songRec = song.audioId && ctx.studio.mediaInfo(song.audioId);
  if (!songRec) {
    root.append(h('p', { class: 'small', 'data-k': 'pt-cmp-nosong' }, 'There is no song file to compare with. Add the song file on the Overview tab, or use this playthrough’s sound as the song above (nothing to line up then).'));
    return root;
  }
  let sw = null;
  let pw = null;
  const again = () => root.isConnected && paintAll();
  const map = () => mappingOf(playthroughsOf(song).find((x) => x.id === pt.id) || pt);
  const durS = Math.max(1, songRec.duration || 1);
  const durP = Math.max(1, ptRec.duration || 1);

  const edit = (fn) => ctx.update(S((x) => {
    const y = playthroughsOf(x).find((z) => z.id === pt.id);
    if (y) fn(y);
  }));
  const P = () => map().songToPt(ptUI.T) + ptUI.delta; // the playthrough's playhead
  const viewLen = () => durS / ptUI.zoom;
  const clampView = () => (ptUI.v0 = clamp(ptUI.v0, 0, Math.max(0, durS - viewLen())));

  // ---- the two waveforms, on the song's time axis (the playthrough drawn where the pairs put it)
  const mk = (cls, label) => h('canvas', { class: `pt-wave ${cls}`, width: 800, height: 64, 'aria-label': label, 'data-k': `pt-wave-${cls}` });
  const cS = mk('song', 'Song waveform');
  const cP = mk('pt', 'Playthrough waveform');
  const lineS = h('div', { class: 'pt-line' });
  const lineP = h('div', { class: 'pt-line pt' });
  const wrapS = h('div', { class: 'pt-wrap', 'data-row': 'song' }, h('span', { class: 'pt-tag' }, 'Song'), cS, lineS);
  const wrapP = h('div', { class: 'pt-wrap', 'data-row': 'pt' }, h('span', { class: 'pt-tag' }, 'Playthrough'), cP, lineP);

  function draw(canvas, w, tOf, color) {
    const W = Math.max(50, Math.round(canvas.clientWidth || 800));
    if (canvas.width !== W) canvas.width = W;
    const g = canvas.getContext('2d');
    g.clearRect(0, 0, canvas.width, canvas.height);
    const mid = canvas.height / 2;
    g.fillStyle = 'rgba(255,255,255,0.06)';
    g.fillRect(0, mid - 0.5, W, 1);
    if (!w || w === 'loading' || !w.peaks) return;
    g.fillStyle = color;
    const v1 = ptUI.v0 + viewLen();
    for (let x = 0; x < W; x++) {
      const t = tOf(ptUI.v0 + ((x + 0.5) / W) * (v1 - ptUI.v0));
      const i = Math.floor(t * w.perSec);
      if (i < 0 || i * 2 + 1 >= w.peaks.length) continue;
      const lo = w.peaks[i * 2];
      const hi = w.peaks[i * 2 + 1];
      g.fillRect(x, mid - hi * mid * 0.95, 1, Math.max(1, (hi - lo) * mid * 0.95));
    }
  }
  const xOf = (t) => ((t - ptUI.v0) / viewLen()) * 100;
  function place() {
    const m = map();
    const T = ptUI.T;
    lineS.style.left = `${xOf(T)}%`;
    // the playthrough's playhead sits where its second P falls on the song axis
    lineP.style.left = `${xOf(m.ptToSong(P()))}%`;
    readP.textContent = `Playthrough ${fmtMs(P())}`;
    readS.textContent = `Song ${fmtMs(T)}`;
    readD.textContent = `${ptUI.delta >= 0 ? '+' : '−'}${Math.round(Math.abs(ptUI.delta) * 1000)} ms apart from the pairs`;
  }
  function paint() {
    const m = map();
    draw(cS, sw, (t) => t, '#9aa7ff');
    draw(cP, pw, (t) => m.songToPt(t), '#ff8a65');
    place();
  }

  // ---- playing both together
  const songEl = () => (ptUI.audio ||= Object.assign(new Audio(), { preload: 'auto' }));
  const vidEl = () => ptUI.video || (ptUI.video = Object.assign(document.createElement('video'), { preload: 'auto', playsInline: true }));
  const sounds = () => {
    songEl().muted = ptUI.hear === 'pt';
    vidEl().muted = ptUI.hear === 'song';
  };
  const seekBoth = () => {
    const a = songEl();
    const v = vidEl();
    if (a.src) a.currentTime = clamp(ptUI.T, 0, a.duration || durS);
    if (v.src) v.currentTime = clamp(P(), 0, v.duration || durP);
  };
  function tick() {
    if (!ptUI.playing) return;
    if (ptUI.root !== root) return; // the page was rebuilt: the new view carries on
    if (!root.isConnected) return stop(); // the page moved on
    const a = songEl();
    const v = vidEl();
    ptUI.T = a.currentTime;
    const m = map();
    const want = m.songToPt(ptUI.T) + ptUI.delta;
    const slope = clamp(m.songToPt(ptUI.T + 0.5) - m.songToPt(ptUI.T - 0.5) || 1, 0.25, 4);
    if (Math.abs(v.playbackRate - slope) > 0.002) v.playbackRate = slope;
    if (want >= 0 && want < (v.duration || durP)) {
      if (Math.abs(v.currentTime - want) > 0.12 && !v.seeking) v.currentTime = want;
      if (v.paused) v.play().catch(() => {});
    } else if (!v.paused) v.pause();
    if (a.ended || ptUI.T >= durS) {
      stop();
      playLabel();
    }
    if (ptUI.zoom > 1 && (ptUI.T < ptUI.v0 || ptUI.T > ptUI.v0 + viewLen())) {
      ptUI.v0 = ptUI.T - viewLen() * 0.1;
      clampView();
    }
    paint();
    ptUI.raf = requestAnimationFrame(tick);
  }
  function play() {
    sounds();
    seekBoth();
    ptUI.playing = true;
    songEl().play().catch(() => {});
    vidEl().play().catch(() => {});
    playLabel();
    ptUI.raf = requestAnimationFrame(tick);
  }
  const move = () => {
    if (ptUI.playing) seekBoth();
    else {
      const a = songEl();
      const v = vidEl();
      a.src && (a.currentTime = clamp(ptUI.T, 0, a.duration || durS));
      v.src && (v.currentTime = clamp(P(), 0, v.duration || durP));
    }
    paint();
  };

  // ---- the controls
  const readS = h('span', { class: 'pt-read', 'data-k': 'pt-read-song' });
  const readP = h('span', { class: 'pt-read', 'data-k': 'pt-read-pt' });
  const readD = h('span', { class: 'pt-read muted', 'data-k': 'pt-read-delta' });
  const playBtn = button('Play both', () => (ptUI.playing ? stop() : play(), playLabel()), { iconName: 'play', variant: 'sm primary' });
  playBtn.dataset.k = 'pt-play';
  const playLabel = () => (playBtn.querySelector('span').textContent = ptUI.playing ? 'Pause' : 'Play both');
  const hearBtn = (v, label) => {
    const b = h('button', { type: 'button', class: `btn sm${ptUI.hear === v ? ' primary' : ' ghost'}`, 'data-k': `pt-hear-${v}`, 'aria-pressed': ptUI.hear === v ? 'true' : 'false', onclick: () => {
      ptUI.hear = v;
      sounds();
      hearBox.querySelectorAll('button').forEach((x) => {
        const on = x.dataset.k === `pt-hear-${v}`;
        x.className = `btn sm${on ? ' primary' : ' ghost'}`;
        x.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    } }, label);
    return b;
  };
  const hearBox = h('div', { class: 'row wrap pt-hear', role: 'group', 'aria-label': 'Which sound to hear' }, h('span', { class: 'muted tiny' }, 'Hear'), hearBtn('song', 'Song only'), hearBtn('pt', 'Playthrough only'), hearBtn('both', 'Both'));
  const nudge = (ms) => button(`${ms > 0 ? '+' : '−'}${Math.abs(ms) === 1000 / FPS ? '1 frame' : `${Math.abs(ms)} ms`}`, () => ((ptUI.delta = +(ptUI.delta + ms / 1000).toFixed(4)), move()), { variant: 'sm ghost', title: `Move the playthrough’s playhead ${ms > 0 ? 'later' : 'earlier'} ${Math.abs(ms)} ms` });
  const nudgeBox = h(
    'div',
    { class: 'row wrap pt-nudge', 'data-k': 'pt-nudge' },
    h('span', { class: 'muted tiny' }, 'Playthrough playhead'),
    nudge(-100), nudge(-1000 / FPS), nudge(-10), nudge(10), nudge(1000 / FPS), nudge(100),
    button('Reset', () => ((ptUI.delta = 0), move()), { variant: 'sm ghost' }),
  );
  const setPair = button('Set pair at playheads', () => {
    const at = ptUI.T;
    const ptT = P();
    if (!(ptT >= 0)) return toast('The playthrough’s playhead is before the start of the video.', 'error');
    edit((y) => {
      y.pairs = y.pairs.filter((p) => Math.abs(p.song - at) > 0.05); // a new pair here replaces one on the same moment
      addPair({ files: { playthroughs: [y] } }, y.id, ptT, at);
    });
    ptUI.delta = 0;
    ptUI.suggest = null;
    toast(`Pair set: song ${fmtMs(at)} = playthrough ${fmtMs(ptT)}`);
  }, { iconName: 'check', variant: 'sm primary', title: 'The moment at the song’s playhead is the moment at the playthrough’s playhead' });
  setPair.dataset.k = 'pt-set-pair';

  const zoomBtn = (label, f) => button(label, () => ((ptUI.zoom = clamp(f(ptUI.zoom), 1, 64)), (ptUI.v0 = ptUI.T - viewLen() / 2), clampView(), paint()), { variant: 'sm ghost', title: label === 'Fit' ? 'Show the whole song' : label === '+' ? 'Zoom in' : 'Zoom out' });

  // pointer: the song row moves the song playhead (the playthrough's follows); the playthrough row sets its own playhead
  const timeAt = (wrap, e) => {
    const r = wrap.getBoundingClientRect();
    return clamp(ptUI.v0 + clamp((e.clientX - r.left) / Math.max(1, r.width), 0, 1) * viewLen(), 0, durS);
  };
  const drag = (wrap, row) => {
    const at = (e) => {
      const t = timeAt(wrap, e);
      if (row === 'song') ptUI.T = t;
      else ptUI.delta = +(map().songToPt(t) - map().songToPt(ptUI.T)).toFixed(4);
      move();
    };
    wrap.addEventListener('pointerdown', (e) => {
      wrap.setPointerCapture(e.pointerId);
      wrap.dataset.drag = '1';
      at(e);
    });
    wrap.addEventListener('pointermove', (e) => wrap.dataset.drag && at(e));
    const end = (e) => {
      delete wrap.dataset.drag;
      wrap.hasPointerCapture(e.pointerId) && wrap.releasePointerCapture(e.pointerId);
    };
    wrap.addEventListener('pointerup', end);
    wrap.addEventListener('pointercancel', end);
  };
  drag(wrapS, 'song');
  drag(wrapP, 'pt');

  // ---- the pairs and what they add up to
  const m0 = map();
  const pairRows = pt.pairs.map((p) =>
    h(
      'div',
      { class: 'pt-pair', 'data-pair': p.id },
      h('span', { class: 'small' }, `Song ${fmtMs(p.song)}`, h('span', { class: 'muted' }, ' = '), `playthrough ${fmtMs(p.pt)}`),
      button('Go', () => ((ptUI.T = p.song), (ptUI.delta = 0), (ptUI.v0 = ptUI.T - viewLen() / 2), clampView(), move()), { variant: 'sm ghost', title: 'Put both playheads here' }),
      iconButton('trash', `Delete the pair at song ${fmtMs(p.song)}`, () => edit((y) => (y.pairs = y.pairs.filter((q) => q.id !== p.id))), 'ghost'),
    ),
  );
  const result = h(
    'div',
    { class: 'pt-result', 'data-k': 'pt-result' },
    h('p', { class: 'small', 'data-k': 'pt-result-text' }, describeMapping(m0)),
    m0.kind !== 'none'
      ? h('p', { class: 'small muted', 'data-k': 'pt-result-nums' }, `Offset ${m0.offset >= 0 ? '+' : '−'}${Math.abs(m0.offset).toFixed(3)} s · speed ${(m0.speed * 100).toFixed(3)}%`)
      : null,
    pt.pairs.length >= 3
      ? h('label', { class: 'mgr-inline' }, h('input', { type: 'checkbox', checked: pt.mode === 'piecewise', 'data-k': 'pt-piecewise', onchange: (e) => edit((y) => (e.target.checked ? (y.mode = 'piecewise') : delete y.mode)) }), h('span', { class: 'small' }, 'Follow every pair (a take that drifts and catches up)'))
      : null,
  );

  // ---- listening for the offset
  const suggestBox = h('div', { class: 'row wrap', 'data-k': 'pt-suggest' });
  const suggest = () => {
    const a = sw && sw !== 'loading' ? sw : null;
    const b = pw && pw !== 'loading' ? pw : null;
    if (!a || !a.envelope || !b || !b.envelope) return toast('The sound is still being read. Try again in a moment.', 'error');
    const r = syncStem({ envelope: a.envelope, envRate: a.envRate }, { envelope: b.envelope, envRate: b.envRate }, { maxShift: Math.max(120, durP + 10) });
    if (!r) return toast('The song or the video is too short to compare.', 'error');
    ptUI.suggest = { offset: +(-r.offset).toFixed(3), sure: r.sure };
    paintSuggest();
  };
  function paintSuggest() {
    suggestBox.replaceChildren(
      button('Suggest the offset by listening', suggest, { iconName: 'wand', variant: 'sm ghost', title: 'Compares the two sounds and suggests where the song’s 0:00 is in the playthrough' }),
    );
    if (ptUI.suggest) {
      const s = ptUI.suggest;
      suggestBox.append(
        h('span', { class: 'small', 'data-k': 'pt-suggest-text' }, `Looks like the song’s 0:00 is ${fmtMs(s.offset)} into the playthrough (${s.sure}).`),
        button('Use it', () => {
          const at = Math.max(1, 1 - s.offset);
          edit((y) => (y.pairs = normalizePairs([{ pt: +(at + s.offset).toFixed(3), song: +at.toFixed(3) }])));
          ptUI.suggest = null;
          ptUI.delta = 0;
        }, { variant: 'sm primary', title: 'Replace the pairs with this one offset' }),
      );
    }
  }

  function paintAll() {
    sw = waveOf(ctx, song.audioId, again);
    pw = waveOf(ctx, pt.mediaId, again);
    const ready = sw && sw !== 'loading' && pw && pw !== 'loading';
    status.textContent = !ready ? 'Reading the sound of both files…' : pw && pw.noAudio ? 'This video has no sound to compare.' : '';
    if (ready) {
      const a = songEl();
      const v = vidEl();
      if (sw.url && a.getAttribute('data-id') !== song.audioId) (a.src = sw.url), a.setAttribute('data-id', song.audioId);
      if (pw.url && v.getAttribute('data-id') !== pt.mediaId) (v.src = pw.url), v.setAttribute('data-id', pt.mediaId);
      if (!vidHold.contains(v)) vidHold.append(v);
      sounds();
    }
    paint();
  }
  const status = h('p', { class: 'muted small', 'data-k': 'pt-cmp-status' });
  const vidHold = h('div', { class: 'pt-vid' });
  vidEl().classList.add('pt-video');

  root.append(
    h('h3', { class: 'pt-h' }, 'Compare with the song'),
    h('p', { class: 'muted small' }, 'Click the song waveform at a moment, click the playthrough waveform at the same moment (or play both and nudge), then press “Set pair”. One pair lines up the start; two or more also fix the speed.'),
    status,
    vidHold,
    h('div', { class: 'pt-waves' }, wrapS, wrapP),
    h('div', { class: 'row wrap pt-reads' }, readS, readP, readD),
    h('div', { class: 'row wrap' }, playBtn, hearBox, h('span', { class: 'pt-zoom row' }, zoomBtn('−', (z) => z / 2), zoomBtn('+', (z) => z * 2), zoomBtn('Fit', () => 1))),
    nudgeBox,
    h('div', { class: 'row wrap' }, setPair),
    result,
    pairRows.length ? h('div', { class: 'pt-pairs', 'data-k': 'pt-pairs' }, pairRows) : h('p', { class: 'muted small' }, 'No pairs yet.'),
    suggestBox,
  );
  paintSuggest();
  playLabel();
  if (ptUI.playing) ptUI.raf = requestAnimationFrame(tick); // rebuilt while playing: carry on
  queueMicrotask(() => (root.isConnected ? paintAll() : setTimeout(paintAll, 0)));
  return root;
}
