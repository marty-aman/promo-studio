// The "Template options" step on every template card (Start > Templates and themes): length, which clips are used
// (and their order), cut speed and the template's own texts. What a card offers comes from tplopts.js (schemaFor);
// the settings are remembered per template on the project (project.templateOptions) and used the next time the
// template is applied. The step opens on demand, so the cards stay light.
import { h, button } from './dom.js';
import { schemaFor, savedOptions, saveOptions, cleanOptions } from './tplopts.js';

const open = new Set(); // cards left open, by template id, across panel rebuilds

/**
 * deps: {
 *   store,
 *   tpl: { id, name },
 *   pool: () => [{ id, name, kind }]   the clips to choose from (the song's footage, or the library's pictures and videos)
 *   current: () => { length, clips: [id], beats, texts: { key: text } }   what the template makes with no options: shown as the defaults
 *   maxLen: () => number | null        the longest the song allows
 *   onChange?: () => void
 * }
 */
export function tplOptionsBox({ store, tpl, pool, current, maxLen = () => null, onChange = () => {} }) {
  const s = schemaFor(tpl.id);
  const saved = () => savedOptions(store.get(), tpl.id, { maxLen: maxLen() });
  const box = h('details', { class: 'tpl-opts', 'data-k': `tplopts-${tpl.id}` });
  const sum = h('summary', {}, 'Template options');
  box.append(sum);
  const body = h('div', { class: 'tpl-opts-body' });
  box.append(body);
  const paintSummary = () => {
    const n = Object.keys(saved()).length;
    sum.textContent = n ? 'Template options · changed' : 'Template options';
  };
  paintSummary();

  const write = (next) => {
    store.patch((d) => saveOptions(d, tpl.id, next));
    paintSummary();
    onChange();
  };

  function fill() {
    body.replaceChildren();
    const cur = current() || {};
    const o = saved();
    const set = (k, v) => {
      const next = { ...saved() };
      if (v === null || v === undefined || (Array.isArray(v) && !v.length)) delete next[k];
      else next[k] = v;
      write(next);
    };

    if (s.length) {
      const max = Math.min(s.length.max, maxLen() || Infinity);
      const dflt = Math.round(Math.min(max, Math.max(s.length.min, cur.length || 15)));
      const own = h('input', { type: 'checkbox', checked: o.length != null, 'data-k': `tplopt-${tpl.id}-length-on`, 'aria-label': 'Set the length myself' });
      const range = h('input', { type: 'range', min: s.length.min, max, step: 1, value: o.length != null ? o.length : dflt, 'aria-label': 'Length in seconds', 'data-k': `tplopt-${tpl.id}-length` });
      const out = h('strong', {}, '');
      const show = () => {
        range.disabled = !own.checked;
        out.textContent = own.checked ? `${Math.round(+range.value)} s` : `Its own: ${Math.round(cur.length || dflt)} s`;
      };
      show();
      own.addEventListener('change', () => (show(), set('length', own.checked ? +range.value : null)));
      range.addEventListener('input', () => (show(), own.checked && set('length', +range.value)));
      body.append(h('div', { class: 'tpl-opt' }, h('label', { class: 'row' }, own, h('span', {}, 'Length (plus the end card)')), h('div', { class: 'row' }, range, out)));
    }

    if (s.clips) {
      const items = pool() || [];
      if (items.length > 1 || (items.length && o.clips)) {
        const auto = h('input', { type: 'radio', name: `tplclips-${tpl.id}`, checked: !o.clips, 'data-k': `tplopt-${tpl.id}-clips-auto` });
        const pick = h('input', { type: 'radio', name: `tplclips-${tpl.id}`, checked: !!o.clips, 'data-k': `tplopt-${tpl.id}-clips-pick` });
        const list = h('div', { class: 'tpl-clips' });
        const order = () => {
          const ids = (saved().clips || cur.clips || items.map((x) => x.id)).filter((id) => items.some((x) => x.id === id));
          return ids;
        };
        const paint = () => {
          list.replaceChildren();
          list.hidden = !pick.checked;
          if (!pick.checked) return;
          const on = order();
          const rows = [...on, ...items.map((x) => x.id).filter((id) => !on.includes(id))];
          rows.forEach((id) => {
            const it = items.find((x) => x.id === id);
            if (!it) return;
            const i = on.indexOf(id);
            const cb = h('input', { type: 'checkbox', checked: i >= 0, 'aria-label': `Use ${it.name}`, 'data-k': `tplopt-${tpl.id}-clip` });
            cb.addEventListener('change', () => {
              const ids = order().filter((x) => x !== id);
              if (cb.checked) ids.push(id);
              if (!ids.length) return (cb.checked = true);
              set('clips', ids);
              paint();
            });
            const move = (dir) => () => {
              const ids = order();
              const j = ids.indexOf(id);
              const k = j + dir;
              if (j < 0 || k < 0 || k >= ids.length) return;
              [ids[j], ids[k]] = [ids[k], ids[j]];
              set('clips', ids);
              paint();
            };
            list.append(
              h('div', { class: 'row tpl-clip' }, h('label', { class: 'row' }, cb, h('span', { class: 'tpl-clip-name' }, `${i >= 0 ? `${i + 1}. ` : ''}${it.name}${it.kind === 'image' ? ' (picture)' : ''}`)),
                i >= 0 ? button('↑', move(-1), { variant: 'sm ghost', title: 'Earlier' }) : null,
                i >= 0 ? button('↓', move(1), { variant: 'sm ghost', title: 'Later' }) : null),
            );
          });
        };
        auto.addEventListener('change', () => (set('clips', null), paint()));
        pick.addEventListener('change', () => (set('clips', order()), paint()));
        paint();
        body.append(
          h('div', { class: 'tpl-opt' }, h('strong', { class: 'tiny' }, 'Clips used'),
            h('label', { class: 'row' }, auto, h('span', {}, s.clips === 'footage' ? 'Auto: all of the song’s footage' : 'Auto: the clips in the edit')),
            h('label', { class: 'row' }, pick, h('span', {}, 'Pick which clips, and their order')), list),
        );
      }
    }

    if (s.beats) {
      const sel = h('select', { 'aria-label': 'Beats per cut', 'data-k': `tplopt-${tpl.id}-beats` }, [h('option', { value: '' }, `Auto (every ${s.beats.def} beats)`), ...Array.from({ length: s.beats.max - s.beats.min + 1 }, (_, i) => h('option', { value: s.beats.min + i, selected: o.beats === s.beats.min + i }, `Every ${s.beats.min + i} beat${s.beats.min + i === 1 ? '' : 's'}`))]);
      sel.addEventListener('change', () => set('beats', sel.value ? +sel.value : null));
      body.append(h('div', { class: 'tpl-opt' }, h('label', { class: 'row' }, h('span', {}, 'Cut speed'), sel)));
    }

    for (const f of s.texts || []) {
      const inp = h('input', { type: 'text', maxlength: 80, value: (o.texts && o.texts[f.key]) || '', placeholder: (cur.texts && cur.texts[f.key]) || '', 'aria-label': f.label, 'data-k': `tplopt-${tpl.id}-text-${f.key}` });
      inp.addEventListener('change', () => set('texts', { ...(saved().texts || {}), [f.key]: inp.value.trim() }));
      body.append(h('div', { class: 'tpl-opt' }, h('label', {}, h('span', { class: 'tiny muted' }, f.label), inp)));
    }

    body.append(
      h('p', { class: 'muted tiny' }, 'The part of the song is set under “Part of the song” above. Options are remembered for this template and used when you press the button; Undo (Ctrl+Z) goes back after applying.'),
      Object.keys(o).length ? button('Back to the template’s own settings', () => (write({}), fill()), { variant: 'sm ghost' }) : null,
    );
  }

  box.addEventListener('toggle', () => {
    if (box.open) {
      open.add(tpl.id);
      fill();
    } else open.delete(tpl.id);
  });
  if (open.has(tpl.id)) {
    box.open = true;
    fill();
  }
  return box;
}

export { cleanOptions };
