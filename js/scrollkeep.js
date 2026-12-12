// Keep the screen still while a panel is rebuilt. A panel that is drawn again (a button, slider or select changed
// something) used to keep only its scroll number, so anything that changed height ABOVE the control you were using
// moved that control up or down under your hand, and the focused field lost focus. keepView() remembers the control
// you were using (the focused one, else the one you last pressed) and where it sat on screen, runs the rebuild, then
// scrolls the panel so the same control sits in the same spot and gives it focus back without scrolling.

const CONTROLS = 'button, input, select, textarea, summary, [tabindex]';
let pressed = null; // { el, at }: the control last pressed with mouse, finger or pen
if (typeof document !== 'undefined') {
  document.addEventListener(
    'pointerdown',
    (e) => {
      const el = e.target && e.target.closest ? e.target.closest(CONTROLS) : null;
      pressed = el ? { el, at: Date.now() } : null;
    },
    true,
  );
}
const PRESS_MS = 4000;

const own = (el) => (el.getAttribute('aria-label') || el.title || el.name || el.getAttribute('data-k') || (el.children.length ? '' : el.textContent) || '').trim().slice(0, 40);
/** What a control is, so the same one can be found after a rebuild: its own name plus the words around it (no numbers). */
export function controlKey(el) {
  const p = el.parentElement;
  // numbers are left out: a slider's value label changes as you drag it
  const around = p ? (p.textContent || '').replace(/[\d.,:%+\-−]+/g, '').replace(/\s+/g, ' ').trim().slice(0, 40) : '';
  return [el.tagName, el.type || '', el.getAttribute('data-k') || '', own(el), around].join('|');
}
function sameKeyList(root, key) {
  return [...root.querySelectorAll(CONTROLS)].filter((c) => controlKey(c) === key);
}

const scrollParent = (el) => {
  for (let e = el && el.parentElement; e; e = e.parentElement) {
    if (e.scrollHeight > e.clientHeight && /auto|scroll/.test(getComputedStyle(e).overflowY)) return e;
  }
  return null;
};

/** Run `fn` (which rebuilds or refreshes what is inside `scroller`) without the controls moving on screen.
 * With no `scroller`, the one around the control in use is kept (nothing happens when there is none). */
export function keepView(scroller, fn) {
  if (typeof document === 'undefined') return fn();
  if (!scroller) {
    const a = document.activeElement && document.activeElement !== document.body ? document.activeElement : pressed && Date.now() - pressed.at < PRESS_MS ? pressed.el : null;
    scroller = scrollParent(a);
    if (!scroller) return fn();
  }
  const top = scroller.scrollTop;
  const active = document.activeElement;
  const focusIn = active && active !== document.body && scroller.contains(active) ? active : null;
  const press = pressed && Date.now() - pressed.at < PRESS_MS && pressed.el.isConnected && scroller.contains(pressed.el) ? pressed.el : null;
  const anchor = focusIn || press;
  let key = null;
  let nth = 0;
  let y = 0;
  let sel = null;
  if (anchor) {
    key = controlKey(anchor);
    nth = sameKeyList(scroller, key).indexOf(anchor);
    y = anchor.getBoundingClientRect().top;
    if (focusIn && 'selectionStart' in focusIn) {
      try {
        sel = [focusIn.selectionStart, focusIn.selectionEnd];
      } catch {
        sel = null; // a type that has no caret (range, color, number)
      }
    }
  }
  const out = fn();
  scroller.scrollTop = top;
  if (!anchor || nth < 0) return out;
  const found = sameKeyList(scroller, key)[nth];
  if (!found) return out;
  if (focusIn) {
    found.focus({ preventScroll: true });
    if (sel && found.setSelectionRange) {
      try {
        found.setSelectionRange(sel[0], sel[1]);
      } catch {
        /* no caret on this type */
      }
    }
  }
  if (pressed && pressed.el === anchor) pressed = { el: found, at: pressed.at };
  const dy = found.getBoundingClientRect().top - y;
  if (Math.abs(dy) > 1) scroller.scrollTop += dy;
  return out;
}
