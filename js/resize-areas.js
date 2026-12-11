// Where the page can be resized: the Video Studio's timeline height, names column and side panels, the Manager's page
// list and photo folder tree, the Photo Studio's two panels, and the long lists in the Projects dialog and the other
// dialogs. Every area is an existing split or scroll area; each keeps its CSS size until a handle is used. The sizes
// are kept per area (and per phone / tablet / desktop layout) in localStorage (resize.js). Row heights live in the
// project (rowresize.js).
import { createHandle, readSizes, saveSize, clearSizes, clampSize } from './resize.js';
import { clearRowHeights } from './rowheights.js';

const body = globalThis.document ? document.body : null; // no page when a test imports the Panes menu
let store = null;
let sizes = readSizes();

const mode = () => (body.classList.contains('m-phone') ? 'phone' : body.classList.contains('m-tab') ? 'tab' : body.classList.contains('m-land') ? 'land' : 'desk');
const sheets = () => body.classList.contains('m-sheets');
const q = (s) => document.querySelector(s);
const w = (el) => (el ? el.getBoundingClientRect().width : 0);
const ht = (el) => (el ? el.getBoundingClientRect().height : 0);

/**
 * An area: a size kept in a CSS variable on <body> (--rz-<id>), switched on by the body class `rz-<id>` so that
 * the page is untouched without a saved size. id(): the storage key (it can depend on the layout).
 */
const areas = [
  {
    id: () => (mode() === 'desk' ? 'tl-h' : `tl-h-${mode()}`), css: '--tl-h', cls: 'rz-tl', host: '.timeline', axis: 'y', sign: -1, label: 'Resize the timeline height',
    get: () => ht(q('.timeline')), min: () => 130,
    // the room above the timeline, less a preview that is still usable
    max: () => (q('.timeline') ? q('.timeline').getBoundingClientRect().bottom : 0) - ((q('.topbar') ? q('.topbar').getBoundingClientRect().bottom : 0)) - (sheets() ? 320 : 170), // room kept for the preview (and on a phone its transport bar)
    off: () => mode() === 'land',
  },
  {
    id: () => (sheets() ? 'tl-head-w-sheets' : 'tl-head-w'), css: '--tl-head-w', cls: 'rz-headw', host: '.tl-body', axis: 'x', sign: 1, label: 'Resize the layer names column',
    get: () => w(q('.tl-heads')), min: () => (sheets() ? 60 : 88), max: () => Math.max(120, Math.min(360, w(q('.tl-body')) - 140)),
  },
  {
    id: () => 'ws-left', css: '--rz-ws-left', cls: 'rz-wsl', host: '.workspace', axis: 'x', sign: 1, label: 'Resize the tool panel',
    get: () => w(q('.workspace > .panel.left')), min: () => 220, max: () => Math.max(220, w(q('.workspace')) - w(q('.workspace > .rail')) - w(q('.workspace > .panel.right')) - 380),
    off: () => sheets() || body.classList.contains('pane-off-tools') || body.classList.contains('focus-mode'),
  },
  {
    id: () => 'ws-right', css: '--rz-ws-right', cls: 'rz-wsr', host: '.workspace', axis: 'x', sign: -1, label: 'Resize the settings panel',
    get: () => w(q('.workspace > .panel.right')), min: () => 220, max: () => Math.max(220, w(q('.workspace')) - w(q('.workspace > .rail')) - w(q('.workspace > .panel.left')) - 380),
    off: () => sheets() || body.classList.contains('pane-off-inspector') || body.classList.contains('focus-mode'),
  },
  {
    id: () => 'mgr-nav', css: '--rz-mgr-nav', cls: 'rz-mnav', host: '.manager', axis: 'x', sign: 1, label: 'Resize the page list',
    get: () => w(q('.manager > .mgr-side')), min: () => 150, max: () => Math.max(150, Math.min(460, w(q('.manager')) - 420)),
    off: () => sheets() || innerWidth <= 1100 || body.classList.contains('pane-off-nav'),
  },
  {
    id: () => 'mgr-ftree', css: '--rz-ftree', cls: 'rz-ftree', host: '.mgr-photos-layout', axis: 'x', sign: 1, label: 'Resize the photo folder list',
    get: () => w(q('.mgr-ftree')), min: () => 150, max: () => Math.max(150, Math.min(460, w(q('.mgr-photos-layout')) - 360)),
    off: () => sheets() || innerWidth <= 1100,
  },
  {
    id: () => 'ph-left', css: '--rz-ph-left', cls: 'rz-phl', host: '.photo', axis: 'x', sign: 1, label: 'Resize the Photo Studio add panel',
    get: () => w(q('.photo > .ph-left')), min: () => 200, max: () => Math.max(200, w(q('.photo')) - w(q('.photo > .ph-right')) - 380),
    off: () => sheets() || innerWidth <= 1100 || body.classList.contains('pane-off-left') || body.classList.contains('focus-mode'),
  },
  {
    id: () => 'ph-right', css: '--rz-ph-right', cls: 'rz-phr', host: '.photo', axis: 'x', sign: -1, label: 'Resize the Photo Studio layer panel',
    get: () => w(q('.photo > .ph-right')), min: () => 220, max: () => Math.max(220, w(q('.photo')) - w(q('.photo > .ph-left')) - 380),
    off: () => sheets() || innerWidth <= 1100 || body.classList.contains('pane-off-right') || body.classList.contains('focus-mode'),
  },
];

// the class and variable that put an area's saved size on the page (none while it has no saved size)
function paint(a) {
  const px = sizes[a.id()];
  if (px == null) {
    body.classList.remove(a.cls);
    body.style.removeProperty(a.css);
  } else {
    body.classList.add(a.cls);
    body.style.setProperty(a.css, `${px}px`);
  }
}

function paintAll() {
  for (const a of areas) paint(a);
  for (const el of document.querySelectorAll('.rz-handle[data-rz]')) {
    const a = areas.find((x) => x.handleId === el.dataset.rz);
    if (a) {
      el.hidden = !!(a.off && a.off());
      if (!el.hidden) el.sync();
    }
  }
}

function makeHandle(a, host) {
  a.handleId = a.css;
  const place = a.id; // the storage key can change with the layout, so it is read each time
  const apply = (px) => {
    sizes = { ...sizes, [place()]: px };
    paint(a);
  };
  const el = createHandle({
    id: a.css, axis: a.axis, sign: a.sign, label: a.label, get: a.get, min: a.min, max: a.max,
    set: apply,
    commit: (px) => {
      if (px == null) {
        sizes = { ...sizes };
        delete sizes[place()];
        saveSize(place(), null);
        paint(a);
      } else {
        apply(px);
        saveSize(place(), px);
      }
      window.dispatchEvent(new Event('resize')); // the preview and the timeline refit
    },
  });
  el.hidden = !!(a.off && a.off());
  host.append(el);
  return el;
}

// the handles live inside their areas, which the app redraws (the Manager, the Photo Studio): put back any that went
let ensureQueued = false;
function ensure() {
  ensureQueued = false;
  for (const a of areas) {
    for (const host of document.querySelectorAll(a.host)) {
      if (!host.querySelector(`:scope > .rz-handle[data-rz="${a.css}"]`)) makeHandle(a, host);
    }
  }
  wrapLists();
}

// the long lists of the Projects dialog and the other dialogs: the height of the scrolling list
const LISTS = ['.projects-list', '.deleted-list', '.backups-list', '.lib-list', '.storage-list', '.relink-list', '.swap-list'];
function wrapLists() {
  for (const sel of LISTS) {
    for (const list of document.querySelectorAll(sel)) {
      if (list.parentNode && list.parentNode.classList && list.parentNode.classList.contains('rz-listwrap')) continue;
      if (!list.parentNode) continue;
      const key = `list${sel.replace(/[^a-z-]/g, '')}`; // e.g. list-projects-list
      const wrap = document.createElement('div');
      wrap.className = 'rz-listwrap';
      list.replaceWith(wrap);
      wrap.append(list);
      const max = () => Math.max(120, innerHeight - 160);
      const paintList = () => {
        const px = sizes[key];
        const l = wrap.querySelector(sel); // the app may swap the list for a new one
        if (!l) return;
        l.style.maxHeight = px == null ? '' : `${px}px`;
        l.classList.toggle('rz-sized', px != null);
      };
      paintList();
      wrap.append(createHandle({
        id: key, axis: 'y', label: 'Resize this list', className: 'rz-list',
        get: () => ht(wrap.querySelector(sel)), min: 80, max,
        set: (px) => { sizes = { ...sizes, [key]: px }; paintList(); },
        commit: (px) => {
          if (px == null) { sizes = { ...sizes }; delete sizes[key]; saveSize(key, null); } else saveSize(key, px);
          paintList();
        },
      }));
    }
  }
}

/** Forget every saved size, including the open project's row heights (one undo step). */
export function resetLayout() {
  sizes = {};
  clearSizes();
  for (const a of areas) paint(a);
  for (const el of document.querySelectorAll('.rz-listwrap > .rz-list')) {
    const list = el.previousElementSibling;
    if (list) { list.style.maxHeight = ''; list.classList.remove('rz-sized'); }
  }
  if (store && store.get().rowH) store.update((d) => clearRowHeights(d), 'rz-reset');
  window.dispatchEvent(new Event('resize'));
  paintAll();
}

/** Whether anything is resized right now (to enable a Reset layout item). */
export const isResized = () => Object.keys(sizes).length > 0 || !!(store && store.get().rowH);

export function initResizeAreas({ store: s }) {
  store = s;
  paintAll();
  ensure();
  let queued = 0;
  new MutationObserver(() => {
    if (ensureQueued) return;
    ensureQueued = true;
    queued = requestAnimationFrame(ensure);
  }).observe(document.body, { childList: true, subtree: true });
  // a different layout (phone, tablet, desktop) or panes shown or hidden: show that layout's sizes and handles
  let paintQueued = 0;
  const later = () => { cancelAnimationFrame(paintQueued); paintQueued = requestAnimationFrame(paintAll); };
  addEventListener('resize', later);
  new MutationObserver(later).observe(body, { attributes: true, attributeFilter: ['class'] });
  void queued;
}

export { clampSize };
