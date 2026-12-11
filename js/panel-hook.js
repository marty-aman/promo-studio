// Style tab: the "Opening hook" section (openinghook.js). Default None; picking one plays it in the preview.
import { h, button, section, toast } from './dom.js';
import { resolveRange } from './exportrange.js';
import { enabledRanges } from './multirange.js';
import { hookStarts, HOOKS, HOOK_IDS, MIN_DUR, MAX_DUR, MIN_INT, MAX_INT, EASINGS, newHook, cleanHook } from './openinghook.js';

const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Play the hook from the start of the edit in the preview (a short run, then it pauses). */
export function previewHook(engine, store) {
  const p = store.get();
  const c = cleanHook(p.hook);
  if (!c || engine.exporting) return;
  if (reduced()) {
    toast('Reduced motion is on, so the preview does not move. The export still has the hook.');
    return;
  }
  engine.playRegion(0, Math.min(p.duration, c.duration + 0.6));
}

export function hookSection(b, { store, engine }) {
  const cur = (p) => cleanHook(p.hook);
  const set = (fn) => (d, v) => {
    const c = cleanHook(d.hook);
    if (!c) return;
    fn(c, v);
    d.hook = cleanHook(c);
  };
  const options = [['none', 'None'], ...HOOK_IDS.map((id) => [id, HOOKS[id].label])];
  const type = b.select(
    'Hook',
    (p) => (cur(p) ? p.hook.type : 'none'),
    (d, v) => {
      if (v === 'none') delete d.hook;
      else d.hook = newHook(v, { eachRange: d.hook ? d.hook.eachRange : true });
    },
    options,
  );
  type.querySelector('select').addEventListener('change', () => queueMicrotask(() => previewHook(engine, store)));
  const help = h('p', { class: 'muted tiny', role: 'status' });
  const easing = b.select('Easing', (p) => (cur(p) || {}).easing || 'smooth', set((c, v) => (c.easing = v)), EASINGS);
  const body = h(
    'div',
    { class: 'hook-body' },
    b.range('Length (seconds)', (p) => (cur(p) || {}).duration || 1, set((c, v) => (c.duration = v)), { min: MIN_DUR, max: MAX_DUR, step: 0.1, fmt: (v) => `${(+v).toFixed(1)} s`, key: 'hook:dur' }),
    b.range('Intensity', (p) => (cur(p) || {}).intensity || 1, set((c, v) => (c.intensity = v)), { min: MIN_INT, max: MAX_INT, step: 0.05, fmt: (v) => `${Math.round(v * 100)}%`, key: 'hook:int' }),
    easing,
    b.toggle('Also start it at the start of each exported range or section', (p) => (cur(p) || {}).eachRange !== false, set((c, v) => (c.eachRange = v))),
    button('Preview hook', () => previewHook(engine, store), { iconName: 'play', variant: 'sm', title: 'Play the hook from the start' }),
  );
  b._reg((p) => {
    const c = cur(p);
    body.hidden = !c;
    easing.hidden = !c || !HOOKS[c.type].easing;
    help.textContent = c ? HOOKS[c.type].help : 'No hook: the video starts as it is. Pick one to add a move to the first seconds.';
  });
  return section('Opening hook', type, help, body, h('p', { class: 'muted tiny' }, 'The move covers the whole picture (footage, layers, text and end card if it is within the first seconds). Exports play it too.'));
}

/** Subtle bands on the timeline ruler for the span the hook covers (at the start, and at each exported range's start). */
export function hookBands(p, s) {
  const c = cleanHook(p.hook);
  if (!c) return [];
  const starts = [];
  const rg = resolveRange(p);
  if (rg.set && rg.start > 0) starts.push(rg.start);
  for (const r of p.rangeExport ? enabledRanges(p) : []) starts.push(r.start);
  return hookStarts(p, starts).map((t0) =>
    h('div', { class: 'tl-hook', style: { left: `${t0 * s}px`, width: `${Math.max(2, Math.min(c.duration, p.duration - t0) * s)}px` }, title: `Opening hook: ${HOOKS[c.type].label}, ${c.duration} s`, role: 'img', 'aria-label': `Opening hook ${HOOKS[c.type].label} from ${t0.toFixed(1)} seconds for ${c.duration} seconds` }),
  );
}
