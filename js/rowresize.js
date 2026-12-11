// Drag the bottom edge of a timeline row to make it taller or shorter (down to a thin line). The handle sits on the
// row's head, in the names column, which the timeline redraws on every change, so one set of listeners on the column
// serves every handle. The height is saved on the project (rowheights.js).
import { ROW_MIN, ROW_MAX, ROW_THIN, rowHeight, setRowHeight } from './rowheights.js';
import { startDrag, keySize, setAria } from './resize.js';

/** The handle for one row's head. base: the row's usual height; height: what it is drawn at now. */
export function rowHandle(key, name, base, height) {
  const el = document.createElement('div');
  el.className = 'rz-handle rz-y rz-rowh';
  el.tabIndex = 0;
  el.dataset.rowkey = key;
  el.dataset.base = String(base);
  el.title = 'Drag to resize this row. Double-click to reset it';
  setAria(el, { axis: 'y', label: `Resize the ${name} row`, now: height, min: ROW_MIN, max: ROW_MAX });
  return el;
}

const sel = (k) => `[data-rowkey="${CSS.escape(k)}"]`;

/** Wire the handles in `heads` (the names column); `content` holds the tracks. */
export function initRowResize({ heads, content, store }) {
  const rows = (k) => [...heads.querySelectorAll(`.tl-head${sel(k)}`), ...content.querySelectorAll(`.tl-track${sel(k)}`)];
  const show = (k, px) => {
    for (const r of rows(k)) {
      r.style.height = `${px}px`;
      r.classList.toggle('rz-thin', px <= ROW_THIN);
    }
    const hd = heads.querySelector(`.rz-rowh${sel(k)}`);
    if (hd) hd.setAttribute('aria-valuenow', String(px));
  };
  const commit = (k, base, px, refocus = false) => {
    store.update((d) => setRowHeight(d, k, px, base), `rowh:${k}`);
    // the timeline was redrawn, so a handle that had the keyboard is a new element: give it the focus back
    const again = refocus && heads.querySelector(`.rz-rowh${sel(k)}`);
    if (again) again.focus({ preventScroll: true });
  };
  const info = (el) => {
    const key = el.dataset.rowkey;
    const base = Number(el.dataset.base);
    return { key, base, now: rowHeight(store.get(), key, base) };
  };
  heads.addEventListener('pointerdown', (e) => {
    const el = e.target.closest && e.target.closest('.rz-rowh');
    if (!el) return;
    const { key, base, now } = info(el);
    startDrag(e, {
      el, axis: 'y', start: now, min: ROW_MIN, max: ROW_MAX,
      onMove: (px) => show(key, px),
      onEnd: (px) => px !== now && commit(key, base, px), // a plain click redraws nothing, so a double-click still lands on the handle
    });
  });
  heads.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('.rz-rowh')) e.stopPropagation(); }, true);
  heads.addEventListener('keydown', (e) => {
    const el = e.target.closest && e.target.closest('.rz-rowh');
    if (!el || e.altKey || e.ctrlKey || e.metaKey) return;
    const { key, base, now } = info(el);
    const next = keySize(e.key, e.shiftKey, now, ROW_MIN, ROW_MAX, 1, 'y');
    if (next == null) return;
    e.preventDefault();
    e.stopPropagation();
    commit(key, base, next, true);
  });
  heads.addEventListener('dblclick', (e) => {
    const el = e.target.closest && e.target.closest('.rz-rowh');
    if (!el) return;
    e.preventDefault();
    e.stopPropagation();
    const { key, base } = info(el);
    commit(key, base, null, true);
  });
}
