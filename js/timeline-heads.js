// The row heads of the layers on the timeline: a grip to drag a layer up or down the stack (or click for its menu),
// and a name you can double-click to rename. Kept out of timeline.js, which only asks for the two parts (see layerHead).
import { h } from './dom.js';
import { reorderLayer, stepLayer, renameLayer, dropTarget, defaultLayerName, cleanName, NAME_MAX } from './layerorder.js';

const MOVE_PX = 4; // a press that moves less than this is a click (the layer menu)
const DBL_MS = 450; // two clicks on a name this close are a double-click
const EDGE_PX = 26; // a drag this close to the top or bottom of the rows scrolls them

/**
 * store, ui: the app's. heads: the column of row heads. scroller: the scrolling rows (the heads scroll with it).
 * rerender: redraws the timeline.
 */
export function createLayerHeads({ store, ui, heads, scroller, rerender }) {
  let renaming = null; // { id, text } while a name is being typed
  let line = null; // the drop line while a layer is dragged

  const layerOf = (id) => (store.get().layers || []).find((l) => l.id === id);
  const focusGrip = (id) =>
    requestAnimationFrame(() => {
      const g = heads.querySelector(`.tl-grip[data-layer="${id}"]`);
      if (g) g.focus({ preventScroll: true });
    });

  /** The layer rows top first, each with the sound row under it: { id, top, bottom } in screen pixels. */
  function groups() {
    const out = [];
    let cur = null;
    for (const el of heads.children) {
      const r = el.getBoundingClientRect();
      if (el.dataset.layer) out.push((cur = { id: el.dataset.layer, top: r.top, bottom: r.bottom }));
      else if (cur && el.classList.contains('linkedrow')) cur.bottom = r.bottom;
      else cur = null;
    }
    return out;
  }

  const dryRun = (id, target) => reorderLayer({ layers: [...(store.get().layers || [])] }, id, target.id, target.where);

  function showLine(target, layerId) {
    if (!line) line = h('div', { class: 'tl-drop-line', 'aria-hidden': 'true' });
    const hr = heads.getBoundingClientRect();
    const sr = scroller.getBoundingClientRect();
    Object.assign(line.style, { left: `${hr.left}px`, width: `${sr.right - hr.left}px`, top: `${target.y}px` });
    line.classList.toggle('same', !dryRun(layerId, target));
    if (!line.isConnected) document.body.append(line);
  }
  const hideLine = () => line && line.remove();

  function startRename(id) {
    const L = layerOf(id);
    if (!L) return;
    renaming = { id, text: L.name || '' };
    rerender();
  }

  /** The layer menu: Rename, Move up, Move down. At (x, y) in the window. */
  function menu(id, x, y) {
    document.querySelector('.kf-menu')?.remove();
    const p = store.get();
    const i = (p.layers || []).findIndex((l) => l.id === id);
    if (i < 0) return;
    const close = () => {
      m.remove();
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', onKey, true);
    };
    const outside = (ev) => !m.contains(ev.target) && close();
    const onKey = (ev) => ev.key === 'Escape' && (ev.stopPropagation(), close(), focusGrip(id));
    const item = (label, fn, off = false) => {
      const b = h('button', { type: 'button', role: 'menuitem', disabled: off, onclick: () => (close(), fn()) }, label);
      return b;
    };
    const move = (dir) => () => {
      store.update((d) => stepLayer(d, id, dir));
      focusGrip(id);
    };
    const m = h(
      'div',
      { class: 'kf-menu layer-menu', role: 'menu', 'aria-label': 'Layer menu', style: { left: `${x}px`, top: `${y}px` } },
      item('Rename', () => startRename(id)),
      item('Move up (show above the next layer)', move(1), i >= p.layers.length - 1),
      item('Move down', move(-1), i <= 0),
    );
    m.querySelectorAll('button').forEach((b, k) => (b.dataset.act = ['rename', 'up', 'down'][k]));
    document.body.append(m);
    const r = m.getBoundingClientRect();
    if (r.bottom > innerHeight) m.style.top = `${Math.max(4, innerHeight - r.height - 4)}px`;
    if (r.right > innerWidth) m.style.left = `${Math.max(4, innerWidth - r.width - 4)}px`;
    setTimeout(() => {
      document.addEventListener('pointerdown', outside, true);
      document.addEventListener('keydown', onKey, true);
      m.querySelector('button:not(:disabled)')?.focus();
    }, 0);
  }

  function drag(e, id) {
    if (e.button !== 0) return;
    const x0 = e.clientX;
    const y0 = e.clientY;
    let moved = false;
    let target = null;
    const el = e.currentTarget.closest('.tl-head');
    const move = (ev) => {
      if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < MOVE_PX) return;
      moved = true;
      const hr = heads.getBoundingClientRect();
      const live = heads.querySelector(`.tl-head[data-layer="${id}"]`) || el;
      live.classList.add('reordering');
      if (ev.clientY < hr.top + EDGE_PX) scroller.scrollTop -= 12;
      else if (ev.clientY > hr.bottom - EDGE_PX) scroller.scrollTop += 12;
      heads.scrollTop = scroller.scrollTop;
      target = dropTarget(groups(), ev.clientY);
      if (target) showLine(target, id);
    };
    const end = (ev) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      hideLine();
      heads.querySelector('.tl-head.reordering')?.classList.remove('reordering');
      if (!moved) return ev.type === 'pointerup' && menu(id, ev.clientX, ev.clientY);
      if (ev.type !== 'pointerup' || !target || !dryRun(id, target)) return;
      store.update((d) => reorderLayer(d, id, target.id, target.where));
      ui.select({ type: 'layer', id });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  }

  function gripKey(e, id) {
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      store.update((d) => stepLayer(d, id, e.key === 'ArrowUp' ? 1 : -1));
      focusGrip(id);
    } else if (e.key === 'F2') {
      e.preventDefault();
      startRename(id);
    } else if (e.key === 'ContextMenu') {
      e.preventDefault();
      const r = e.currentTarget.getBoundingClientRect();
      menu(id, r.right, r.bottom);
    }
  }

  // Double-click (or double-tap) a name to rename it. The first click selects the layer, which draws the heads again, so the
  // browser's own dblclick can miss the new button: two clicks on the same layer's name within DBL_MS count here instead.
  let lastClick = { id: '', at: 0 };
  heads.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('.tl-head-name[data-layer]');
    if (!b) return;
    const now = Date.now();
    const twice = lastClick.id === b.dataset.layer && now - lastClick.at < DBL_MS;
    lastClick = twice ? { id: '', at: 0 } : { id: b.dataset.layer, at: now };
    if (twice) startRename(b.dataset.layer);
  });

  /** The name as an input while it is being typed; Enter saves, Esc cancels, leaving the box saves. */
  function nameInput(L) {
    const input = h('input', { type: 'text', class: 'tl-name-input', value: renaming.text, maxlength: String(NAME_MAX * 2), 'aria-label': `Name of ${L.name}`, placeholder: defaultLayerName(store.get().layers, L), dataset: { layer: L.id } });
    let done = false;
    const finish = (save) => {
      if (done) return;
      done = true;
      renaming = null;
      const text = input.value;
      const cur = layerOf(L.id);
      if (save && cur && cleanName(text) !== cur.name) store.update((d) => renameLayer(d, L.id, text));
      else rerender();
      focusGrip(L.id);
    };
    input.addEventListener('input', () => ((renaming.text = input.value), (renaming.touched = true)));
    input.addEventListener('keydown', (e) => {
      e.stopPropagation(); // the editor's single-key shortcuts must not fire while typing
      if (e.key === 'Enter') finish(true);
      else if (e.key === 'Escape') finish(false);
    });
    input.addEventListener('blur', () => input.isConnected && finish(true)); // a redraw that removes the box is not a save
    input.addEventListener('pointerdown', (e) => e.stopPropagation());
    requestAnimationFrame(() => {
      if (!input.isConnected || done) return;
      input.focus({ preventScroll: true });
      if (!renaming || !renaming.touched) input.select();
    });
    return input;
  }

  /** The grip and the name for the row head of layer L (its name button or, while renaming, its input). */
  function layerHead(L, name, onSelect) {
    const grip = h('button', { type: 'button', class: 'tl-grip', title: 'Drag to move this layer above or below another. Click for its menu', 'aria-label': `${name}: drag to reorder, or press Up and Down. Enter opens its menu`, 'aria-haspopup': 'menu', dataset: { layer: L.id } }, h('span', { class: 'tl-grip-dots', 'aria-hidden': 'true' }));
    grip.addEventListener('pointerdown', (e) => drag(e, L.id));
    grip.addEventListener('keydown', (e) => gripKey(e, L.id));
    grip.addEventListener('click', (e) => {
      if (e.detail !== 0) return; // a pointer press is handled in drag(); only Enter and Space come here
      const r = grip.getBoundingClientRect();
      menu(L.id, r.right, r.bottom);
    });
    const label = renaming && renaming.id === L.id
      ? nameInput(L)
      : h('button', { type: 'button', class: 'tl-head-name', title: `${name}: open its settings. Double-click to rename`, dataset: { layer: L.id }, onclick: onSelect }, name);
    return { grip, label };
  }

  return { layerHead, startRename };
}
