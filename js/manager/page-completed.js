// A song's Completed tab: the finished shorts (exported or uploaded videos) and the Video Studio projects marked
// completed for the song. Shorts live on the song (song.completed.shorts, the file in the media library); a completed
// project is the normal project in the Projects library with a flag, so it is listed here but not copied.
// The data rules are in completed.js (unit tested); the app side (export, Projects, opening) in ../completed-api.js.
import { h, button, iconButton, toast, pickFiles, download } from '../dom.js';
import { projectStore } from '../projectstore.js';
import { askText } from '../asktext.js';
import { SHORT_PLATFORMS, shortsOf, addShorts, updateShort, removeShort, projectsOf, completedCounts, countText, bytesText, cleanLink, formatText } from './completed.js';

const VIDEO_ACCEPT = 'video/*,.mp4,.mov,.webm,.m4v';
const len = (s) => (s && Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}` : '');
const dayOf = (iso) => (iso ? String(iso).slice(0, 10) : '');
const when = (t) => {
  const d = new Date(t || '');
  return Number.isNaN(+d) ? '' : d.toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' });
};

/** Not saved: which upload is running, and whether the Projects library has been read yet. */
const ui = { busy: false, loaded: false };

/** Read the Projects library once, then draw the page again (the counts and the project list need it). */
function whenLoaded(ctx) {
  if (ui.loaded) return;
  projectStore.load().then(() => {
    ui.loaded = true;
    if (ctx.view.page === 'songs') ctx.refresh();
  });
}

/** Counts for a song: { shorts, projects, total }. */
export const completedOf = (ctx, song) => {
  whenLoaded(ctx);
  return completedCounts(song, projectStore.all());
};

/** The small chip in the song's header and the tab's label. */
export const completedLabel = (c) => (c.total ? ` · ${c.total}` : '');
export function completedChip(ctx, song) {
  const c = completedOf(ctx, song);
  return c.total ? h('button', { type: 'button', class: 'mgr-chip ok completed-chip', 'data-k': `completed-chip-${song.id}`, title: 'Finished shorts and completed projects', onclick: () => ctx.setTab('completed') }, `✓ ${countText(c)}`) : null;
}

export function completedTab(ctx, song, S) {
  const st = ctx.studio;
  const k = st.completed;
  whenLoaded(ctx);
  const info = (id) => (id ? st.mediaInfo(id) : null);
  const redo = () => ctx.refresh();

  // ------------------------------------------------------------ shorts
  const edit = (id, fn) => S((s, v) => {
    const x = shortsOf(s).find((y) => y.id === id);
    if (x) updateShort(s, id, fn(x, v));
  });

  /** Add videos picked from the computer (kept in the media library like other media) as finished shorts. */
  const upload = async (files = null) => {
    const picked = files || (await pickFiles(VIDEO_ACCEPT, true));
    if (!picked.length) return;
    ui.busy = true;
    redo();
    try {
      const { added, skipped } = await st.uploadMedia(picked, ['video']);
      if (skipped.length) toast(`Skipped ${skipped.join(', ')}: not a video.`, 'error', 5000);
      if (added.length) {
        const recs = added.map((a) => {
          const m = info(a.id) || {};
          return { title: a.name.replace(/\.[a-z0-9]+$/i, ''), name: a.name, mediaId: a.id, seconds: m.duration || 0, bytes: 0, format: formatText({ w: m.width, h: m.height, ext: (/\.(\w+)$/.exec(a.name) || [])[1] }) };
        });
        ctx.update(S((s) => addShorts(s, recs)));
        toast(`Added ${added.length === 1 ? `“${added[0].name}”` : `${added.length} videos`} to “${song.title}” completed shorts`);
      }
    } finally {
      ui.busy = false;
      redo();
    }
  };
  const used = shortsOf(song).map((x) => x.mediaId);
  const options = st.libraryFiles(['video']).filter((m) => !used.includes(m.id));
  const fromLibrary = options.length
    ? (() => {
        const sel = h('select', { 'data-k': `completed-lib-${song.id}`, 'aria-label': 'Or pick a finished video from the library' }, h('option', { value: '' }, 'Or pick a video from the library'), options.map((m) => h('option', { value: m.id }, m.name)));
        sel.addEventListener('change', () => {
          const m = options.find((x) => x.id === sel.value);
          if (!m) return;
          const mi = info(m.id) || {};
          ctx.update(S((s) => addShorts(s, [{ title: m.name.replace(/\.[a-z0-9]+$/i, ''), name: m.name, mediaId: m.id, seconds: mi.duration || 0, format: formatText({ w: mi.width, h: mi.height }) }])));
        });
        return sel;
      })()
    : null;

  const preview = (x, m) => {
    const thumb = (m && m.thumb) || x.thumb || '';
    const box = h('div', { class: 'completed-thumb' }, thumb ? h('img', { src: thumb, alt: '' }) : h('span', { class: 'muted tiny' }, 'No picture'));
    if (m) {
      const play = h('button', { type: 'button', class: 'completed-play', 'aria-label': `Play ${x.title}`, 'data-k': `short-play-${x.id}` }, '▶');
      play.addEventListener('click', async () => {
        const url = await st.mediaUrl(m.id);
        if (!url) return toast('That file could not be opened.', 'error');
        const v = h('video', { src: url, controls: true, autoplay: true, playsinline: true, 'aria-label': `Playing ${x.title}` });
        box.replaceChildren(v);
      });
      box.append(play);
    }
    return box;
  };

  const shortRow = (x) => {
    const m = info(x.mediaId);
    const gone = x.mediaId && !m;
    const toggle = (p) => ctx.update(edit(x.id, (y) => ({ platforms: y.platforms.includes(p) ? y.platforms.filter((q) => q !== p) : [...y.platforms, p] })));
    const meta = [dayOf(x.at) && `finished ${when(x.at)}`, len(x.seconds), x.format, bytesText(x.bytes || (m && m.size) || 0)].filter(Boolean).join(' · ');
    const link = h('input', { type: 'url', value: x.link, placeholder: 'https://… where it was posted', maxlength: 500, 'data-k': `short-link-${x.id}`, 'aria-label': `Link where ${x.title} was posted` });
    link.addEventListener('change', () => {
      const v = link.value.trim();
      if (v && !cleanLink(v)) return toast('The link must start with http:// or https://.', 'error');
      ctx.update(edit(x.id, () => ({ link: v })));
    });
    return h(
      'article',
      { class: 'mgr-short', 'data-short': x.id },
      preview(x, m),
      h(
        'div',
        { class: 'mgr-short-main' },
        ctx.form.text(`short-title-${x.id}`, '', x.title, edit(x.id, (_, v) => ({ title: v.trim() })), { aria: `Title of ${x.title}` }),
        h('p', { class: 'muted tiny' }, meta || ' '),
        gone ? h('p', { class: 'warn tiny' }, `The file “${x.name}” is not in the media library any more (use Replace missing files). Its details are kept.`) : null,
        !x.mediaId ? h('p', { class: 'muted tiny' }, `Only its details are kept here${x.path ? `: saved at ${x.path}` : ''}.`) : null,
        h('div', { class: 'mgr-chips', role: 'group', 'aria-label': 'Where it goes' }, SHORT_PLATFORMS.map((p) => h('button', { type: 'button', class: `mgr-chip pick${x.platforms.includes(p) ? ' on' : ''}`, 'aria-pressed': x.platforms.includes(p) ? 'true' : 'false', 'data-platform': p, onclick: () => toggle(p) }, p))),
        h('div', { class: 'row wrap' }, link, x.link ? h('a', { class: 'btn sm ghost', href: x.link, target: '_blank', rel: 'noopener noreferrer' }, 'Open link') : null, ctx.form.text(`short-date-${x.id}`, '', dayOf(x.at), edit(x.id, (_, v) => ({ at: v ? new Date(`${v}T12:00:00`).toISOString() : x.at })), { type: 'date', aria: `Date ${x.title} was finished` })),
        ctx.form.text(`short-notes-${x.id}`, '', x.notes, edit(x.id, (_, v) => ({ notes: v })), { rows: 2, placeholder: 'Notes', aria: `Notes for ${x.title}` }),
        h(
          'div',
          { class: 'row' },
          m ? button('Download', async () => {
            const b = await st.mediaBlob(m.id);
            if (b) download(b, x.name || `${x.title}.mp4`);
            else toast('This file is linked on disk and is too big to download here; open it where it is.', 'error', 5000);
          }, { iconName: 'download', variant: 'sm' }) : null,
          iconButton('trash', `Remove ${x.title} from the completed shorts`, () => ctx.update(S((s) => removeShort(s, x.id))), 'ghost danger'),
        ),
      ),
    );
  };
  const shorts = shortsOf(song);
  const shortsSection = h(
    'section',
    { class: 'mgr-sect', 'data-k': 'completed-shorts' },
    h('h2', {}, `Completed shorts · ${shorts.length}`),
    h('p', { class: 'muted small' }, 'Finished videos for this song. After an export in the Video Studio, press “Save to this song’s completed shorts”, or add a finished video here. Removing one only takes it off this list; the file stays in the media library.'),
    shorts.length ? h('div', { class: 'mgr-shorts' }, shorts.map(shortRow)) : h('p', { class: 'muted small' }, 'None yet.'),
    h('div', { class: 'row' }, button(ui.busy ? 'Uploading…' : 'Add a finished video', () => upload(), { iconName: 'upload', variant: 'sm primary', disabled: ui.busy }), fromLibrary),
  );

  // ------------------------------------------------------------ projects
  const entries = projectsOf(projectStore.all(), song.id);
  const run = (fn) => async () => {
    await fn();
    redo();
  };
  const projectRow = (e) => {
    const meta = [e.info && e.info.length ? len(e.info.length) : '', e.info && e.info.what, `completed ${when(e.completed.at)}`, e.updatedAt ? `edited ${when(e.updatedAt)}` : ''].filter(Boolean).join(' · ');
    return h(
      'article',
      { class: 'mgr-short mgr-cproject', 'data-project': e.id },
      h('div', { class: 'completed-thumb' }, e.thumb ? h('img', { src: e.thumb, alt: '' }) : h('span', { class: 'muted tiny' }, 'No picture')),
      h(
        'div',
        { class: 'mgr-short-main' },
        h('strong', { title: e.name }, e.name || 'Untitled'),
        h('p', { class: 'muted tiny' }, meta),
        h(
          'div',
          { class: 'row wrap' },
          button('Open in the editor', () => k.openProject(e.id), { iconName: 'film', variant: 'sm primary' }),
          button('Rename', run(async () => {
            const n = await askText('New name', e.name);
            if (n && n !== e.name) await k.rename(e.id, n);
          }), { iconName: 'type', variant: 'sm' }),
          button('Duplicate', run(async () => {
            await k.duplicate(e.id);
            toast('The copy is a normal project in Projects (it is not marked completed).');
          }), { iconName: 'copy', variant: 'sm' }),
          button('Back to normal projects', run(() => k.setCompleted(e.id, null)), { variant: 'sm', title: 'It stays in Projects and leaves this list' }),
          iconButton('trash', `Delete ${e.name} from Projects`, run(async () => {
            if (!confirm(`Delete “${e.name}” and its versions from Projects? Its media stay in the media library. “Back to normal projects” keeps it instead.`)) return;
            await k.remove(e.id);
            toast(`Deleted “${e.name}”.`);
          }), 'ghost danger'),
        ),
      ),
    );
  };
  const projectsSection = h(
    'section',
    { class: 'mgr-sect', 'data-k': 'completed-projects' },
    h('h2', {}, `Completed projects · ${entries.length}`),
    h('p', { class: 'muted small' }, 'Video Studio projects marked finished for this song. They stay in Projects too (one project, listed in both places). In the Video Studio: Projects → “Mark project as completed for song”.'),
    !ui.loaded ? h('p', { class: 'muted small' }, 'Loading projects…') : entries.length ? h('div', { class: 'mgr-shorts' }, entries.map(projectRow)) : h('p', { class: 'muted small' }, 'None yet.'),
    h('div', { class: 'row' }, button('Open the Video Studio', () => st.openStudio(), { iconName: 'film', variant: 'sm' })),
  );

  return h('div', { class: 'mgr-completed' }, h('p', { class: 'muted small' }, countText(completedCounts(song, projectStore.all()))), h('div', { class: 'mgr-cols' }, shortsSection, projectsSection));
}
