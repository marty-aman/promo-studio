// The editor header's "Import from song" menu: the files of the song you are working on, listed when it opens.
// Each button adds the right layer at the playhead, selected, as one undo step (app.js does the adding, with the
// same code as the "From your songs" list). Items with nothing behind them are shown off with the reason.
import { h, icon } from './dom.js';
import { escLayer } from './closeable.js';

/** env: { groups(): { song, groups } , run(item, action), openSong() }. Returns { el, open, close, openFrom(el) }. */
export function createSongImport(env) {
  const btn = h('button', { type: 'button', class: 'songimp-btn btn ghost', 'aria-label': 'Import from song', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', 'data-songimport': '', title: 'Add the song’s audio, stems, lyrics, tabs, MIDI, cover, playthroughs, music video or footage to the edit' }, icon('download', 16), h('span', {}, 'Import'));
  const pop = h('div', { class: 'songimp-pop', role: 'dialog', 'aria-label': 'Import from song', hidden: true });
  document.body.append(pop);
  const layer = escLayer(() => !pop.hidden, () => setOpen(false));

  function build() {
    const { song, groups } = env.groups();
    const head = h('div', { class: 'songlink-head' }, h('strong', {}, song ? `Import from “${song.title}”` : 'Import from song'), h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Close', onclick: () => layer.close() }, icon('x', 16)));
    if (!song) {
      pop.replaceChildren(head, h('p', { class: 'muted small', 'data-k': 'songimp-none' }, 'Pick the song you are working on first: its files are listed here.'), h('button', { type: 'button', class: 'btn', onclick: () => (setOpen(false), env.openSong()) }, 'Pick a song'));
      return;
    }
    pop.replaceChildren(
      head,
      h('p', { class: 'muted tiny' }, 'Each import goes in at the playhead and is selected. Ctrl+Z undoes it. Changing the song later keeps what you imported.'),
      ...groups.map((g) =>
        h(
          'div',
          { class: `songimp-group${g.items.length ? '' : ' off'}`, 'data-group': g.key },
          h('div', { class: 'songimp-gtitle' }, h('strong', { class: 'small' }, g.label), g.items.length ? h('span', { class: 'muted tiny' }, ` ${g.items.length}`) : null),
          g.items.length
            ? g.items.map((it) =>
                h(
                  'div',
                  { class: 'songimp-item', 'data-item': it.key },
                  h('span', { class: 'songimp-name', title: it.label }, it.label),
                  it.actions.map((a) => h('button', { type: 'button', class: 'btn sm', title: a.title || a.label, 'data-how': a.how, onclick: () => (setOpen(false), env.run(it, a)) }, a.label)),
                ),
              )
            : h('div', { class: 'muted tiny songimp-reason', 'data-reason': g.key, 'aria-disabled': 'true' }, g.reason),
        ),
      ),
    );
  }

  function setOpen(on) {
    if (on && pop.hidden) layer.opened();
    pop.hidden = !on;
    btn.setAttribute('aria-expanded', on ? 'true' : 'false');
    if (!on) return;
    build(); // on demand: the song's files as they are now
    const r = btn.getBoundingClientRect();
    pop.style.top = `${Math.round(r.bottom + 6)}px`;
    pop.style.left = `${Math.max(8, Math.min(Math.round(r.left), window.innerWidth - 348))}px`;
  }
  btn.addEventListener('click', () => setOpen(pop.hidden));
  document.addEventListener('pointerdown', (e) => {
    if (!pop.hidden && !pop.contains(e.target) && !btn.contains(e.target) && !e.target.closest('[data-songimport-open]')) setOpen(false);
  });
  return { el: btn, open: () => setOpen(true), close: () => setOpen(false) };
}
