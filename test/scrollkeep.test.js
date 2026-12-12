// keepView finds the control you were using again after a panel rebuild by its name and the words around it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { controlKey, keepView } from '../js/scrollkeep.js';

const el = (tag, attrs, parentText, extra = {}) => ({ tagName: tag, type: attrs.type || '', children: [], textContent: attrs.text || '', title: '', name: '', getAttribute: (k) => attrs[k] ?? null, parentElement: { textContent: parentText }, ...extra });

test('a slider keeps the same key while its value label changes', () => {
  const a = el('INPUT', { type: 'range', 'aria-label': 'Size' }, 'Size 42 px');
  const b = el('INPUT', { type: 'range', 'aria-label': 'Size' }, 'Size 43.5 px');
  assert.equal(controlKey(a), controlKey(b));
});

test('different controls get different keys', () => {
  const a = el('BUTTON', { text: 'Side to side' }, 'All ways Side to side Up and down');
  const b = el('BUTTON', { text: 'Up and down' }, 'All ways Side to side Up and down');
  assert.notEqual(controlKey(a), controlKey(b));
});

test('with no page around, keepView just runs the change', () => {
  assert.equal(keepView(null, () => 7), 7);
});
