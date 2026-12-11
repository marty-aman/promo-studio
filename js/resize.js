// Resizable parts of the page: the pure size rules (clamp, remember, forget) and the drag handle.
// A handle is a thin bar (role=separator) that works with a mouse, a finger or a pen (pointer events), with the arrow
// keys when focused (Shift = bigger steps, Home = smallest, End = largest) and resets on double-click. Sizes are kept
// per area in localStorage (pvm.layout.v1); a project's own row heights live in the project (see rowheights.js).
// Nothing here changes the page until a handle is used: with no saved size every area keeps its CSS default.

export const LAYOUT_KEY = 'pvm.layout.v1';
export const STEP = 16; // px per arrow key press (x4 with Shift)

/** v limited to [min, max] and rounded; a number that is not finite gives `fallback`. A max below min gives min. */
export function clampSize(v, min, max, fallback = min) {
  const n = Number(v);
  const base = Number.isFinite(n) ? n : fallback;
  const hi = Math.max(min, Number.isFinite(max) ? max : min);
  return Math.round(Math.min(hi, Math.max(min, base)));
}

/** The saved sizes: { area: px }, junk and non-positive numbers dropped. Never throws. */
export function readSizes(storage = globalThis.localStorage) {
  try {
    const raw = JSON.parse(storage.getItem(LAYOUT_KEY));
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    const out = {};
    for (const [k, v] of Object.entries(raw)) if (typeof v === 'number' && Number.isFinite(v) && v > 0 && v < 20000) out[k] = Math.round(v);
    return out;
  } catch {
    return {};
  }
}

function write(sizes, storage) {
  try {
    if (Object.keys(sizes).length) storage.setItem(LAYOUT_KEY, JSON.stringify(sizes));
    else storage.removeItem(LAYOUT_KEY);
    return true;
  } catch {
    return false; // storage full or blocked: the size still applies until the page closes
  }
}

/** Remember `px` for `area`; null forgets it (back to the CSS default). */
export function saveSize(area, px, storage = globalThis.localStorage) {
  const sizes = readSizes(storage);
  if (px == null) delete sizes[area];
  else sizes[area] = Math.round(px);
  return write(sizes, storage);
}

/** Forget every saved size (Reset layout). */
export function clearSizes(storage = globalThis.localStorage) {
  return write({}, storage);
}

/** The next size for a key press, or null when the key is not a resize key. dir: +1 grows, -1 shrinks (sign flips arrows). */
export function keySize(key, shift, current, min, max, sign = 1, axis = 'x') {
  const step = STEP * (shift ? 4 : 1);
  const more = axis === 'x' ? 'ArrowRight' : 'ArrowDown';
  const less = axis === 'x' ? 'ArrowLeft' : 'ArrowUp';
  if (key === 'Home') return min;
  if (key === 'End') return max;
  if (key === more) return clampSize(current + sign * step, min, max);
  if (key === less) return clampSize(current - sign * step, min, max);
  return null;
}

const val = (v) => (typeof v === 'function' ? v() : v);

/**
 * Run one drag: pointerdown on `el` (already received as `e`). onMove(px) gets every new size, onEnd(px) the last one.
 * The pointer is captured so the drag continues over iframes and outside the window; the handle stops the event so a
 * clip, a scrub or a scroll under it does not start.
 */
export function startDrag(e, { el: target, axis, sign = 1, start, min, max, onMove, onEnd }) {
  if (e.button != null && e.button > 0) return;
  e.preventDefault();
  e.stopPropagation();
  const el = target || e.currentTarget;
  const origin = axis === 'x' ? e.clientX : e.clientY;
  const lo = val(min);
  const hi = val(max);
  let last = clampSize(start, lo, hi);
  try { el.setPointerCapture(e.pointerId); } catch { /* a synthetic event has no active pointer */ }
  el.classList.add('rz-active');
  document.body.classList.add('rz-dragging', axis === 'x' ? 'rz-dragging-x' : 'rz-dragging-y');
  const move = (ev) => {
    if (ev.pointerId !== e.pointerId) return;
    ev.preventDefault();
    ev.stopPropagation();
    const d = (axis === 'x' ? ev.clientX : ev.clientY) - origin;
    last = clampSize(start + sign * d, lo, hi);
    onMove(last);
  };
  const up = (ev) => {
    if (ev.pointerId !== e.pointerId) return;
    ev.stopPropagation();
    el.removeEventListener('pointermove', move);
    el.removeEventListener('pointerup', up);
    el.removeEventListener('pointercancel', up);
    el.classList.remove('rz-active');
    document.body.classList.remove('rz-dragging', 'rz-dragging-x', 'rz-dragging-y');
    if (onEnd) onEnd(last);
  };
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
}

/** Put the ARIA of a separator on `el`. */
export function setAria(el, { axis, label, now, min, max }) {
  el.setAttribute('role', 'separator');
  el.setAttribute('aria-orientation', axis === 'x' ? 'vertical' : 'horizontal');
  if (label) el.setAttribute('aria-label', label);
  el.setAttribute('aria-valuemin', String(Math.round(min)));
  el.setAttribute('aria-valuemax', String(Math.round(max)));
  el.setAttribute('aria-valuenow', String(Math.round(now)));
}

/**
 * Build a handle element.
 *   axis    'x' (drags left/right, resizes a width) or 'y'
 *   sign    +1 when moving right/down makes the area bigger, -1 when it makes it smaller
 *   get()   the current size in px          set(px)  show a size (live, while dragging)
 *   commit(px|null)  after a drag or key press: keep px (null = reset to the default)
 *   min, max  numbers or functions (the room can change with the window)
 */
export function createHandle({ id, axis, sign = 1, label, get, set, commit, min, max, className = '' }) {
  const el = document.createElement('div');
  el.className = `rz-handle rz-${axis}${className ? ` ${className}` : ''}`;
  el.dataset.rz = id;
  el.tabIndex = 0;
  const sync = () => setAria(el, { axis, label, now: get(), min: val(min), max: val(max) });
  sync();
  el.addEventListener('pointerdown', (e) => {
    startDrag(e, { axis, sign, start: get(), min, max, onMove: (px) => { set(px); sync(); }, onEnd: (px) => { commit(px); sync(); } });
  });
  // a click or tap on the bar alone must not reach what is under it either
  el.addEventListener('click', (e) => e.stopPropagation());
  el.addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const next = keySize(e.key, e.shiftKey, get(), val(min), val(max), sign, axis);
    if (next == null) return;
    e.preventDefault();
    e.stopPropagation();
    set(next);
    commit(next);
    sync();
  });
  el.addEventListener('dblclick', (e) => {
    e.preventDefault();
    e.stopPropagation();
    commit(null);
    sync();
  });
  el.sync = sync;
  return el;
}
