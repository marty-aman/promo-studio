// Export tab: "Several ranges". Pick any parts of the edit (by hand, by dragging on the ruler, at the cuts, every N
// seconds, or the song's marked sections when it has them), then export each as its own file in one go, with an
// optional caption and end card for each. Works with no song. Data and rules: multirange.js; ruler: timeline-ranges.js.
import { h, button, toast, field, section, icon } from './dom.js';
import { clockTime, secFrame, parseSeek } from './timecode.js';
import { ST_POSITIONS, ST_STYLES } from './sectiontext.js';
import { rangeTokenHint } from './rangetoken-ui.js';
import { exportVideo } from './engine.js';
import { ensureLayerAnalyses, media } from './media.js';
import { zipStore } from './batch.js';
import { realtimeNote } from './exportplan.js';
import { writeBlob } from './streamsink.js';
import { desktop } from './desktop.js';
import { resolveRange } from './exportrange.js';
import { numberRepeats, sectionSpans, sectionOnTimeline } from './manager/releases.js';
import { songAudioId } from './playthrough.js';
import { editSong } from './panel-sections.js';
import { RANGE_COLORS } from './timeline-ranges.js';
import { getSet, ensureSet, setTimes, addRange, duplicateRange, removeRange, moveRange, rangesFromCuts, rangesEvery, addMany, enabledRanges, setProblem, planRange, applyPlan, fileNames, slugOf, rangeName, resolve, MAX_RANGES } from './multirange.js';

// progress and the result of the last go; the ranges themselves live in the project
const state = { running: false, done: 0, total: 0, current: '', frac: 0, cancel: false, error: '', notes: [], saved: null, result: null, files: [], every: 10 };

/** The song's marked sections as ranges on this edit's timeline ([] when the edit has no song with sections). */
export function songSectionRanges(p, manager) {
  const found = editSong(p, manager);
  if (!found || !found.song.sections || !found.song.sections.length) return [];
  const song = found.song;
  const soundId = songAudioId(song, (id) => media.has(id));
  const audio = soundId && media.get(soundId);
  const spans = sectionSpans(song.sections, (audio && Number.isFinite(audio.duration) && audio.duration) || (p.song && p.song.duration) || 0).filter((s) => s.end != null);
  const named = numberRepeats(spans);
  return spans
    .map((s, i) => ({ label: named[i].label, at: sectionOnTimeline(s, p.song || 0, p.duration) }))
    .filter((x) => x.at)
    .map((x) => ({ label: x.label, start: x.at.from, end: x.at.to }));
}

const timeBox = (value, label, onSet) => {
  const input = h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', spellcheck: 'false', value: clockTime(value), enterkeyhint: 'go', 'aria-label': label });
  input.addEventListener('change', () => {
    const v = parseSeek(input.value);
    if (!Number.isFinite(v)) {
      toast('Type a time like 1:02.50 or 62.15 (second 62, frame 15).', 'error');
      input.value = clockTime(value);
      return;
    }
    if (!onSet(v)) input.value = clockTime(value);
  });
  input.addEventListener('keydown', (e) => e.key === 'Enter' && (e.preventDefault(), input.blur()));
  return input;
};

const opt = (v, label, cur) => h('option', { value: v, selected: cur === v }, label);

export function multiRangePanel({ store, engine, ui, manager, opts, refresh }) {
  const p = store.get();
  const set = getSet(p);
  const problem = set.ranges.length ? setProblem(p) : '';
  const busy = state.running;
  const upd = (fn, key = null) => store.update((d) => fn(ensureSet(d), d), key);
  /** Run a change that may be refused: its message goes to a toast and nothing changes. */
  const tryDo = (fn) => {
    let err = '';
    const probe = structuredClone(store.get());
    err = fn(probe);
    if (err) return toast(err, 'error'), false;
    store.update((d) => void fn(d));
    return true;
  };
  const select = (id) => ((ui.rangeSel = id), ui.renderTimeline && ui.renderTimeline(), refresh());

  // ------------------------------------------------------------ adding
  const pickBtn = button(ui.rangePick ? 'Drawing on the ruler: on' : 'Draw ranges on the ruler', () => ((ui.rangePick = !ui.rangePick), ui.renderTimeline && ui.renderTimeline(), refresh()), { iconName: 'plus', variant: `sm${ui.rangePick ? ' primary' : ''}`, title: 'Then drag across the timeline ruler to make a range. Holding Alt while you drag does the same.' });
  pickBtn.setAttribute('aria-pressed', ui.rangePick ? 'true' : 'false');
  pickBtn.dataset.testid = 'mr-pick';
  const addAt = () => {
    const t = engine.t;
    const r = { start: t, end: Math.min(p.duration, t + 5) };
    const res = (() => {
      const probe = structuredClone(store.get());
      return addRange(probe, r);
    })();
    if (res.error) return toast(res.error, 'error');
    let id = null;
    store.update((d) => (id = addRange(d, r).id));
    ui.rangeSel = id;
    ui.renderTimeline && ui.renderTimeline();
  };
  const single = resolveRange(p);
  const addInOut = () => {
    if (!single.set || single.error) return;
    let id = null;
    const res = addRange(structuredClone(store.get()), { start: single.start, end: single.end, label: '' });
    if (res.error) return toast(res.error, 'error');
    store.update((d) => (id = addRange(d, { start: single.start, end: single.end }).id));
    ui.rangeSel = id;
    ui.renderTimeline && ui.renderTimeline();
  };
  const fill = (list, what) => {
    if (!list.length) return toast(`There is nothing to split by: ${what}.`, 'error');
    let n = 0;
    store.update((d) => (n = addMany(d, list)));
    toast(`Added ${n} range${n === 1 ? '' : 's'}.`);
  };
  const everyInput = h('input', { type: 'number', min: 1, max: 600, step: 1, value: state.every, 'aria-label': 'Seconds per part', 'data-testid': 'mr-every' });
  everyInput.addEventListener('change', () => (state.every = Math.max(1, +everyInput.value || 10)));
  const songRanges = ui.songSectionRanges ? ui.songSectionRanges() : [];

  // ------------------------------------------------------------ the list
  const rows = set.ranges.map((r, i) => {
    const v = resolve(p, r);
    const color = RANGE_COLORS[i % RANGE_COLORS.length];
    const on = h('input', { type: 'checkbox', checked: r.on, 'aria-label': `Export ${rangeName(r, i)}`, disabled: busy });
    on.addEventListener('change', () => upd((s) => (s.ranges.find((x) => x.id === r.id).on = on.checked)));
    const label = h('input', { type: 'text', class: 'mr-label', value: r.label, placeholder: `Range ${i + 1}`, maxlength: 60, 'aria-label': `Name of range ${i + 1}`, disabled: busy });
    label.addEventListener('change', () => upd((s) => (s.ranges.find((x) => x.id === r.id).label = label.value.trim())));
    const side = (which) => timeBox(v[which], `Range ${i + 1} ${which}. Type 1:02.50 or 62.15 and press Enter`, (t) => tryDo((d) => setTimes(d, r.id, { [which]: t })));
    const capMode = r.cap ? r.cap.mode : 'same';
    const capSel = h('select', { 'aria-label': `Caption for ${rangeName(r, i)}`, disabled: busy }, opt('same', 'Caption: as default', capMode), opt('own', 'Caption: its own', capMode), opt('none', 'Caption: none', capMode));
    capSel.addEventListener('change', () =>
      upd((s) => {
        const x = s.ranges.find((q) => q.id === r.id);
        x.cap = capSel.value === 'same' ? null : capSel.value === 'none' ? { mode: 'none' } : { mode: 'own', text: (r.cap && r.cap.text) || set.caption.text };
      }),
    );
    const capText = r.cap && r.cap.mode === 'own' ? h('input', { type: 'text', value: r.cap.text, placeholder: 'Caption text', 'aria-label': `Caption text for ${rangeName(r, i)}`, disabled: busy }) : null;
    if (capText) capText.addEventListener('change', () => upd((s) => (s.ranges.find((x) => x.id === r.id).cap = { mode: 'own', text: capText.value })));
    const ecMode = r.endCard === null ? 'same' : r.endCard ? 'on' : 'off';
    const ecSel = h('select', { 'aria-label': `End card for ${rangeName(r, i)}`, disabled: busy }, opt('same', 'End card: as default', ecMode), opt('on', 'End card: add', ecMode), opt('off', 'End card: none', ecMode));
    ecSel.addEventListener('change', () => upd((s) => (s.ranges.find((x) => x.id === r.id).endCard = ecSel.value === 'same' ? null : ecSel.value === 'on')));
    const sel = ui.rangeSel === r.id;
    const rowEl = h(
      'li',
      { class: `mr-item${sel ? ' sel' : ''}${r.on ? '' : ' off'}`, style: { '--mr': color }, dataset: { id: r.id, testid: 'mr-item' } },
      h(
        'div',
        { class: 'mr-head' },
        on,
        h('strong', { class: 'tiny' }, `${i + 1}`),
        label,
        button('', () => (v.error ? toast(`${rangeName(r, i)} ${v.error}`, 'error') : engine.playRegion(v.start, v.end, false)), { iconName: 'play', variant: 'sm ghost', title: 'Play this range in the preview' }),
        button('', () => moveRange2(r.id, -1), { iconName: 'arrowUp', variant: 'sm ghost', title: 'Move up', disabled: i === 0 || busy }),
        button('', () => moveRange2(r.id, 1), { iconName: 'arrowUp', variant: 'sm ghost flip', title: 'Move down', disabled: i === set.ranges.length - 1 || busy }),
        button('', () => dup(r.id), { iconName: 'copy', variant: 'sm ghost', title: 'Duplicate', disabled: busy }),
        button('', () => (ui.rangeSel === r.id && (ui.rangeSel = null), store.update((d) => removeRange(d, r.id))), { iconName: 'trash', variant: 'sm ghost', title: 'Remove', disabled: busy }),
      ),
      h('div', { class: 'mr-times' }, field('Start', side('start'), h('span', { class: 'muted tiny' }, `${secFrame(v.start)} (seconds.frame)`)), field('End', side('end'), h('span', { class: 'muted tiny' }, `${secFrame(v.end)} (seconds.frame)`))),
      h('div', { class: 'mr-opts' }, capSel, ecSel),
      capText,
      capText ? rangeTokenHint(capText, busy) : null,
      v.error ? h('p', { class: 'mr-bad', role: 'alert' }, `${rangeName(r, i)} ${v.error}`) : h('p', { class: 'muted tiny' }, `${clockTime(v.length)} long`),
    );
    rowEl.addEventListener('click', (e) => {
      if (e.target.closest('input,select,button')) return;
      select(r.id);
    });
    return rowEl;
  });
  const moveRange2 = (id, dir) => store.update((d) => void moveRange(d, id, dir));
  const dup = (id) => {
    const probe = structuredClone(store.get());
    const res = duplicateRange(probe, id);
    if (res.error) return toast(res.error, 'error');
    store.update((d) => void duplicateRange(d, id));
  };

  // ------------------------------------------------------------ for every range
  const cap = set.caption;
  const capText = h('input', { type: 'text', value: cap.text, placeholder: 'e.g. {label} · {artist}', maxlength: 300, 'aria-label': 'Caption for every range', 'data-testid': 'mr-caption' });
  capText.addEventListener('change', () => upd((s) => (s.caption.text = capText.value)));
  const pos = h('select', { 'aria-label': 'Caption position' }, ST_POSITIONS.map(([k, l]) => opt(k, l, cap.pos)));
  pos.addEventListener('change', () => upd((s) => (s.caption.pos = pos.value)));
  const style = h('select', { 'aria-label': 'Caption style' }, ST_STYLES.map(([k, l]) => opt(k, l, cap.style)));
  style.addEventListener('change', () =>
    upd((s) => {
      const look = ST_STYLES.find(([k]) => k === style.value);
      s.caption.style = style.value;
      if (look) Object.assign(s.caption, { color: look[2].color, boxColor: look[2].boxColor });
    }),
  );
  const shows = h('select', { 'aria-label': 'How long the caption shows' }, opt('whole', 'The whole range', cap.length > 0 ? 'first' : 'whole'), opt('first', 'The first 3 seconds', cap.length > 0 ? 'first' : 'whole'));
  shows.addEventListener('change', () => upd((s) => (s.caption.length = shows.value === 'first' ? 3 : 0)));
  const ecDefault = h('input', { type: 'checkbox', checked: set.endCard, 'data-testid': 'mr-endcard-default', disabled: busy });
  ecDefault.addEventListener('change', () => upd((s) => (s.endCard = ecDefault.checked)));

  // ------------------------------------------------------------ export
  const items = enabledRanges(p);
  const toFolder = () => !!(desktop && desktop.files && desktop.files.pickFolder) && opts().format === 'mp4' && engine.exportMode !== 'realtime';
  const run = () => runAll({ store, engine, opts, refresh, toFolder: toFolder() });
  const names = fileNames(p.name, items);
  const exportBtn = state.running
    ? h(
        'div',
        {},
        h('div', { class: 'export-progress' }, h('div', { 'data-testid': 'mr-bar', style: { width: `${Math.round(((state.done + state.frac) / Math.max(1, state.total)) * 100)}%` } })),
        h('div', { class: 'row' }, h('span', { class: 'small', 'data-testid': 'mr-progress', role: 'status' }, progressText()), button('Cancel', () => ((state.cancel = true), exportVideo.cancel && exportVideo.cancel()), { variant: 'ghost sm' })),
      )
    : button(items.length > 1 ? `Export ${items.length} ranges` : items.length ? 'Export 1 range' : 'Export ranges', run, { iconName: 'download', variant: 'primary wide', disabled: !items.length || !!problem, title: problem || '' });

  return section(
    'Several ranges',
    h('p', { class: 'muted small' }, 'Pick as many parts of the edit as you like and export each as its own video in one go. It works with or without a song. Overlaps are fine.'),
    h(
      'div',
      { class: 'row wrap' },
      pickBtn,
      button('Add from playhead', addAt, { variant: 'sm', title: 'A 5 second range starting at the playhead. Change its end after', disabled: busy }),
      button('Add from In–Out', addInOut, { variant: 'sm', title: 'Copy the single export range above', disabled: busy || !single.set || !!single.error }),
    ),
    h(
      'div',
      { class: 'mr-fill' },
      h('span', { class: 'muted tiny' }, 'Quick fill:'),
      button('Split at cuts', () => fill(rangesFromCuts(store.get()), 'the main track has no clips'), { variant: 'sm ghost', title: 'One range for each clip on the main track', disabled: busy }),
      h('span', { class: 'row' }, button('Split every', () => fill(rangesEvery(store.get(), state.every), 'the edit is empty'), { variant: 'sm ghost', disabled: busy }), everyInput, h('span', { class: 'muted tiny' }, 'seconds')),
      songRanges.length ? button(`Use song sections (${songRanges.length})`, () => fill(songRanges, 'the song has no sections here'), { variant: 'sm ghost', title: 'One range for each section marked on the song', disabled: busy }) : null,
      set.ranges.length ? button('Remove all', () => (ui.rangeSel = null, upd((s) => (s.ranges = []))), { variant: 'sm ghost', disabled: busy }) : null,
    ),
    set.ranges.length ? h('ul', { class: 'mr-list', 'data-testid': 'mr-list' }, rows) : h('p', { class: 'muted small' }, ui.rangePick ? 'Drag across the timeline ruler to make the first range.' : 'No ranges yet. Add one, drag on the ruler, or use a quick fill.'),
    set.ranges.length >= MAX_RANGES ? h('p', { class: 'muted tiny' }, `That is the most ranges (${MAX_RANGES}).`) : null,
    h(
      'div',
      { class: 'mr-defaults' },
      h('h4', {}, 'For every range'),
      field('Caption', capText, h('span', { class: 'muted tiny' }, '{x} (the range number), {label}, {total}, {song} (the project name), {artist}, {date} and {countdown} are filled in. Empty: no caption.')),
      rangeTokenHint(capText),
      h('div', { class: 'grid2' }, field('Position', pos), field('Style', style)),
      field('Shows for', shows),
      h('label', { class: 'toggle' }, ecDefault, h('span', {}, 'Add the end card after each range')),
      h('p', { class: 'muted tiny' }, 'Each range can use these or its own. The end card is the one set up in the End card tab.'),
    ),
    items.length ? h('p', { class: 'muted tiny', 'data-testid': 'mr-names' }, `Files: ${names.map((n) => n + '.' + (opts().format || 'mp4')).join(', ')}`) : null,
    problem ? h('p', { class: 'mr-bad', role: 'alert', 'data-testid': 'mr-problem' }, problem) : null,
    exportBtn,
    toFolder() && !state.running && items.length ? h('p', { class: 'muted tiny' }, 'Asks once for a folder, then writes each file there as it is made.') : null,
    state.notes.length
      ? h('div', { class: 'warn-list small', role: 'status', 'data-testid': 'mr-realtime' }, h('ul', {}, state.notes.map((n) => h('li', {}, h('strong', {}, `${n.label}: `), n.text))))
      : null,
    state.error ? h('p', { class: 'error-text', 'data-testid': 'mr-error' }, state.error) : null,
    !state.running && state.saved && state.saved.files.length
      ? h('div', { 'data-testid': 'mr-saved' }, h('p', { class: 'small' }, `Saved ${state.saved.files.length} video${state.saved.files.length === 1 ? '' : 's'} to ${state.saved.folder.path}:`), h('ul', { class: 'mr-files muted' }, state.saved.files.map((f) => h('li', {}, `${f.name} (${(f.bytes / 1e6).toFixed(1)} MB)`))), state.saved.files[0].reveal ? button('Show in Finder', () => state.saved.files[0].reveal(), { variant: 'sm' }) : null)
      : null,
    !state.running && state.files.length
      ? h(
          'div',
          { 'data-testid': 'mr-result' },
          state.result ? h('a', { class: 'btn wide primary', href: state.result.url, download: state.result.name, 'data-testid': 'mr-zip' }, icon('download', 16), h('span', {}, `Download ${state.result.name} (${(state.result.size / 1e6).toFixed(1)} MB, ${state.files.length} videos)`)) : null,
          h('ul', { class: 'mr-files' }, state.files.map((f) => h('li', {}, h('a', { href: f.url, download: f.name }, f.name), h('span', { class: 'muted tiny' }, ` ${clockTime(f.seconds)} · ${(f.size / 1e6).toFixed(1)} MB`)))),
        )
      : null,
  );
}

function progressText() {
  return `Range ${Math.min(state.done + 1, state.total)} of ${state.total}: ${state.current} · ${Math.round(state.frac * 100)}%`;
}

/** Export every turned-on range as its own file, one after the other. */
async function runAll({ store, engine, opts, refresh, toFolder }) {
  const p0 = store.get();
  const problem = setProblem(p0);
  if (problem) return toast(problem, 'error');
  if (state.running) return;
  const o = opts();
  const items = enabledRanges(p0);
  const set = getSet(p0);
  const names = fileNames(p0.name, items);
  let folder = null;
  if (toFolder) {
    try {
      folder = await desktop.files.pickFolder(); // the native folder dialog, once for all the files
    } catch (e) {
      return toast(e.message || 'That folder cannot be used', 'error');
    }
    if (!folder) return; // cancelled
  }
  for (const f of state.files) URL.revokeObjectURL(f.url);
  if (state.result) URL.revokeObjectURL(state.result.url);
  const snap = JSON.stringify(store.get());
  const restore = () => {
    const back = JSON.parse(snap);
    store.patch((d) => {
      for (const k of Object.keys(d)) delete d[k];
      Object.assign(d, back);
    });
  };
  Object.assign(state, { running: true, done: 0, total: items.length, current: '', frac: 0, cancel: false, error: '', notes: [], files: [], result: null, saved: folder ? { folder: { name: folder.name, path: folder.path }, files: [] } : null });
  refresh();
  const web = []; // { name, blob } for the download
  try {
    await ensureLayerAnalyses(store.get());
    for (let k = 0; k < items.length; k++) {
      if (state.cancel) break;
      const item = items[k];
      const plan = planRange(p0, set, item, k + 1, items.length, { song: p0.name, artist: (p0.endCard && p0.endCard.artist) || '' });
      if (plan.error) throw new Error(plan.error);
      Object.assign(state, { current: rangeName(item.r, item.index), frac: 0 });
      refresh();
      store.patch((d) => applyPlan(d, plan));
      let res;
      try {
        res = await exportVideo(engine, {
          format: o.format,
          bitrate: o.bitrate,
          fps: o.fps,
          monitor: o.monitor,
          audio: o.audio,
          ...(folder ? { folder, saveAs: `${names[k]}.mp4`, codec: o.codec } : {}),
          start: plan.start,
          end: plan.end,
          onFallback: (why) => (state.notes.push({ label: rangeName(item.r, item.index), text: realtimeNote(why) }), refresh()),
          onProgress: (f) => {
            state.frac = f;
            const bar = document.querySelector('[data-testid=mr-bar]');
            if (bar) bar.style.width = `${Math.round(((state.done + f) / Math.max(1, state.total)) * 100)}%`;
            const t = document.querySelector('[data-testid=mr-progress]');
            if (t) t.textContent = progressText();
          },
        });
      } finally {
        restore();
      }
      const ext = res.mime.includes('mp4') ? 'mp4' : 'webm';
      const seconds = +(plan.end - plan.start).toFixed(2);
      if (res.saved) state.saved.files.push(res.saved);
      else if (folder && ext === 'mp4') {
        // recorded in real time instead: an MP4 still goes into the same folder
        const sink = await folder.saveStream({ name: `${names[k]}.mp4`, ext: 'mp4' });
        state.saved.files.push(await writeBlob(sink, res.blob));
      } else web.push({ name: `${names[k]}.${ext}`, blob: res.blob, seconds });
      state.done++;
      refresh();
    }
  } catch (e) {
    state.error = e.message === 'cancelled' ? '' : e.message || 'Export failed'; // a partial file was already deleted
    try {
      restore();
    } catch {
      /* already restored */
    }
  }
  state.files = web.map((f) => ({ name: f.name, url: URL.createObjectURL(f.blob), size: f.blob.size, seconds: f.seconds }));
  if (web.length > 1) {
    const zip = new Blob([zipStore(await Promise.all(web.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.blob.arrayBuffer()) }))))], { type: 'application/zip' });
    state.result = { url: URL.createObjectURL(zip), name: `${slugOf(p0.name) || 'promo'}-ranges.zip`, size: zip.size };
  }
  state.running = false;
  state.current = '';
  refresh();
}
export const multiRangeState = state;
