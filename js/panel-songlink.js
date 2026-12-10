// The editor header's Song control: which song you are working on (any of your songs, with or without a song file)
// and whether its audio is the soundtrack. Picking a song links its lyrics, charts and files; the audio only
// becomes the soundtrack when "Use as soundtrack" is ticked (ticked at first in a brand-new edit, so the one-click
// promo still works). The edit's logic is in songlink.js; app.js supplies the song list and the actions.
import { h, icon } from './dom.js';
import { escLayer } from './closeable.js';
import { songChoices, isEmptyEdit, soundtrackIs, soundtrackHidden, songState } from './songlink.js';

/**
 * env: { store, songs(): Manager songs, audioId(song): media id of its song file or '', byFile(songs, mediaId),
 *        fileName(mediaId), pick(songId, { soundtrack }), setSoundtrack(on), onImport?() }
 * Returns { el (the header button), refresh() }.
 */
export function createSongLink(env) {
  const label = h('span', { class: 'songlink-name' });
  const btn = h('button', { type: 'button', class: 'songlink-btn btn ghost', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', 'data-songlink': '' }, icon('music', 16), label);
  const pop = h('div', { class: 'songlink-pop', role: 'dialog', 'aria-label': 'Song', hidden: true });
  document.body.append(pop);
  const layer = escLayer(() => !pop.hidden, () => setOpen(false));
  const pick = h('select', { 'aria-label': 'Song for this edit', 'data-k': 'songlink-pick' });
  const box = h('input', { type: 'checkbox', 'data-k': 'songlink-soundtrack' });
  const boxText = h('span', {});
  const note = h('p', { class: 'muted tiny songlink-note', 'data-k': 'songlink-note' });
  const track = h('p', { class: 'muted tiny songlink-track', 'data-k': 'songlink-track' });
  const slot = h('div', { class: 'songlink-extra' });
  pop.append(
    h('div', { class: 'songlink-head' }, h('strong', {}, 'Song'), h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Close', onclick: () => layer.close() }, icon('x', 16))),
    h('p', { class: 'muted tiny' }, 'The song you are working on. Its lyrics, charts and files are offered in the editor. Any edit works with no song at all.'),
    h('label', { class: 'songlink-row' }, h('span', { class: 'songlink-lab' }, 'Song'), pick),
    h('label', { class: 'songlink-check' }, box, boxText),
    note,
    track,
    slot,
  );
  let want = true; // the soundtrack box before a song is linked
  let sig = '';

  const state = () => {
    const p = env.store.get();
    const songs = env.songs();
    const choices = songChoices(songs, (s) => env.audioId(s));
    const st = songState(p, songs, env.byFile);
    return { p, songs, choices, st };
  };

  function paint() {
    const { p, choices, st } = state();
    const song = st.song;
    label.textContent = song ? song.title || 'Untitled song' : p.song ? 'Own audio file' : 'No song';
    btn.title = song ? `Song: ${song.title}${st.kind === 'file' ? ' (found from the soundtrack file)' : ''}` : 'Pick the song you are working on (optional)';
    btn.classList.toggle('none', !song);
    pick.replaceChildren(
      h('option', { value: '' }, 'No song'),
      ...choices.map((c) => h('option', { value: c.id, selected: !!(song && song.id === c.id) }, c.hasAudio ? c.title : `${c.title} (no song file)`)),
    );
    pick.value = song ? song.id : '';
    const audio = song ? env.audioId(song) : '';
    const on = song ? soundtrackIs(p, audio) : isEmptyEdit(p) && want;
    box.checked = !!on;
    box.disabled = !!(song && !audio);
    boxText.textContent = 'Use as soundtrack';
    note.textContent = !song
      ? isEmptyEdit(p)
        ? 'Ticked, so picking a song makes its audio the soundtrack. Untick it to only link the song.'
        : 'Unticked: picking a song only links its lyrics, charts and files and keeps the soundtrack you have.'
      : !audio
        ? 'This song has no song file yet (add one on its Overview in the Manager), so there is no audio to use.'
        : on
          ? 'The song’s audio plays as the soundtrack. Untick it to take it off: lyrics, charts and beats stay where they are.'
          : 'The song’s audio is not the soundtrack. Tick the box to use it.';
    track.textContent = p.song ? `Soundtrack: ${env.fileName(p.song.mediaId) || 'an audio file'}${soundtrackHidden(p) ? ' (hidden, so it is silent)' : ''}${song && audio && p.song.mediaId !== audio ? ' (not this song’s file)' : ''}` : 'No soundtrack: the edit is silent unless you add sound.';
    btn.setAttribute('aria-label', `Song: ${label.textContent}. Change`);
  }

  pick.addEventListener('change', () => {
    want = box.checked;
    env.pick(pick.value, { soundtrack: !!pick.value && box.checked });
    paint();
  });
  box.addEventListener('change', () => {
    const { st } = state();
    want = box.checked;
    if (st.song) env.setSoundtrack(box.checked);
    paint();
  });

  function setOpen(on) {
    if (on && pop.hidden) layer.opened();
    pop.hidden = !on;
    btn.setAttribute('aria-expanded', on ? 'true' : 'false');
    if (on) {
      want = isEmptyEdit(env.store.get());
      paint();
      const r = btn.getBoundingClientRect();
      pop.style.top = `${Math.round(r.bottom + 6)}px`;
      pop.style.left = `${Math.max(8, Math.min(Math.round(r.left), window.innerWidth - 348))}px`;
      pick.focus();
    }
  }
  btn.addEventListener('click', () => setOpen(pop.hidden));
  document.addEventListener('pointerdown', (e) => {
    if (!pop.hidden && !pop.contains(e.target) && !btn.contains(e.target)) setOpen(false);
  });

  return {
    el: btn,
    slot,
    /** Keep the button's name current (cheap: repaints only when what it shows changed). */
    refresh() {
      const { p, st } = state();
      const s = `${st.kind}|${st.song ? st.song.id + st.song.title : ''}|${!!p.song}|${soundtrackHidden(p)}|${p.song ? p.song.mediaId : ''}`;
      if (s === sig && pop.hidden) return;
      sig = s;
      paint();
    },
    open: () => setOpen(true),
    close: () => setOpen(false),
  };
}
