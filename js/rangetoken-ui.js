// The hint and the Insert button under a text or caption field that understands the range-number placeholder (rangetoken.js).
import { h } from './dom.js';
import { RANGE_TOKEN_HINT, RANGE_TOKEN_TEXT } from './rangetoken.js';

/** Put the placeholder at the cursor of `input` (replacing a selection) and tell the field's listeners, so it is one undo step. */
export function insertRangeToken(input, piece = RANGE_TOKEN_TEXT) {
  const a = input.selectionStart ?? input.value.length;
  const b = input.selectionEnd ?? a;
  input.value = input.value.slice(0, a) + piece + input.value.slice(b);
  input.focus();
  input.setSelectionRange(a + piece.length, a + piece.length);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

/** `ctl` is the input/textarea, or a field wrapping it. Returns the hint row; append it under the field. */
export function rangeTokenHint(ctl, disabled = false) {
  const input = /^(INPUT|TEXTAREA)$/.test(ctl.tagName) ? ctl : ctl.querySelector('input,textarea');
  return h(
    'div',
    { class: 'rt-hint row', 'data-testid': 'rt-hint' },
    h('span', { class: 'muted tiny' }, RANGE_TOKEN_HINT),
    h('button', { type: 'button', class: 'btn ghost sm', 'data-testid': 'rt-insert', title: 'Put {x} at the cursor', disabled, onclick: () => input && insertRangeToken(input) }, 'Insert {x}'),
  );
}
