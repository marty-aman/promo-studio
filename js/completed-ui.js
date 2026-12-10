// The small dialog behind "Save to this song's completed shorts" and "Mark project as completed": which song, and for
// shorts a title, where it goes, where it was posted and notes. Resolves the answers, or null when cancelled.
import { h, button } from './dom.js';
import { guardDialog } from './closeable.js';
import { SHORT_PLATFORMS, cleanLink } from './manager/completed.js';

/**
 * opts: { title, okText, songs: [{ id, title }], songId, items?: [{ title, detail }] (shorts only), platforms?: [..] (preset),
 *         shorts: bool (ask for platforms, link, notes), keepNote?: text under the form }
 * Resolves { songId, titles: [..], platforms, link, notes } or null.
 */
export function askCompleted(opts) {
  return new Promise((resolve) => {
    const dlg = h('dialog', { class: 'projects-dialog completed-dialog', 'aria-label': opts.title });
    let answered = false;
    const done = (v) => {
      if (answered) return;
      answered = true;
      dlg.close();
      dlg.remove();
      resolve(v);
    };
    const songs = opts.songs || [];
    const pick = h('select', { 'aria-label': 'Song', 'data-k': 'completed-song' }, songs.length ? null : h('option', { value: '' }, 'No songs yet: add one in the Manager'), songs.map((s) => h('option', { value: s.id, selected: s.id === opts.songId }, s.title)));
    const titles = (opts.items || []).map((it, i) => h('input', { type: 'text', value: it.title || '', maxlength: 120, 'aria-label': `Title ${opts.items.length > 1 ? i + 1 : ''}`.trim(), 'data-k': `completed-title-${i}` }));
    const chosen = new Set(opts.platforms || []);
    const chips = SHORT_PLATFORMS.map((p) => {
      const b = h('button', { type: 'button', class: `mgr-chip pick${chosen.has(p) ? ' on' : ''}`, 'aria-pressed': chosen.has(p) ? 'true' : 'false', 'data-platform': p }, p);
      b.addEventListener('click', () => {
        if (chosen.has(p)) chosen.delete(p);
        else chosen.add(p);
        b.classList.toggle('on', chosen.has(p));
        b.setAttribute('aria-pressed', chosen.has(p) ? 'true' : 'false');
      });
      return b;
    });
    const link = h('input', { type: 'url', placeholder: 'https://… (where it was posted, optional)', maxlength: 500, 'aria-label': 'Link where it was posted', 'data-k': 'completed-link' });
    const notes = h('textarea', { rows: 2, maxlength: 2000, placeholder: 'Notes (optional)', 'aria-label': 'Notes', 'data-k': 'completed-notes' });
    const err = h('p', { class: 'error-text small', role: 'alert', hidden: true });
    const submit = () => {
      if (!pick.value) return Object.assign(err, { textContent: 'Pick a song first.', hidden: false });
      if (link.value.trim() && !cleanLink(link.value)) return Object.assign(err, { textContent: 'The link must start with http:// or https://.', hidden: false });
      done({ songId: pick.value, titles: titles.map((t) => t.value.trim()), platforms: SHORT_PLATFORMS.filter((p) => chosen.has(p)), link: cleanLink(link.value), notes: notes.value.trim() });
    };
    const requestClose = guardDialog(dlg, () => done(null));
    dlg.append(
      h('div', { class: 'projects-head' }, h('h2', {}, opts.title), button('', () => requestClose(), { iconName: 'x', variant: 'ghost', title: 'Close' })),
      h(
        'div',
        { class: 'projects-body completed-form' },
        h('label', { class: 'mgr-inline' }, h('span', { class: 'muted tiny' }, 'Song'), pick),
        opts.shorts
          ? [
              ...(opts.items || []).map((it, i) => h('label', { class: 'mgr-inline' }, h('span', { class: 'muted tiny' }, `${opts.items.length > 1 ? `Title for ${it.detail || `file ${i + 1}`}` : 'Title'}`), titles[i])),
              h('div', {}, h('span', { class: 'muted tiny' }, 'Where it goes'), h('div', { class: 'mgr-chips' }, chips)),
              opts.items && opts.items.length > 1 ? null : h('label', { class: 'mgr-inline' }, h('span', { class: 'muted tiny' }, 'Link'), link),
              h('label', { class: 'mgr-inline' }, h('span', { class: 'muted tiny' }, 'Notes'), notes),
            ]
          : null,
        opts.note ? h('p', { class: 'muted tiny' }, opts.note) : null,
        err,
        h('div', { class: 'row' }, button(opts.okText || 'Save', submit, { iconName: 'check', variant: 'primary', disabled: !songs.length }), button('Cancel', () => requestClose(), { variant: 'ghost' })),
      ),
    );
    document.body.append(dlg);
    dlg.showModal();
  });
}
