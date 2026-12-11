import test from 'node:test';
import assert from 'node:assert/strict';
import { clampSize, readSizes, saveSize, clearSizes, keySize, LAYOUT_KEY, STEP } from '../js/resize.js';
import { rowHeight, setRowHeight, clearRowHeights, ROW_MIN, ROW_MAX } from '../js/rowheights.js';
import { newProject, normalizeProject } from '../js/state.js';

const mem = () => {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m };
};

test('clampSize keeps a size inside its limits and survives junk', () => {
  assert.equal(clampSize(50, 100, 300), 100);
  assert.equal(clampSize(900, 100, 300), 300);
  assert.equal(clampSize(150.6, 100, 300), 151);
  assert.equal(clampSize(NaN, 100, 300), 100);
  assert.equal(clampSize('abc', 100, 300, 200), 200);
  assert.equal(clampSize(500, 100, 40), 100, 'a max below the min gives the min');
});

test('sizes are saved per area, read back, forgotten one by one and all at once', () => {
  const s = mem();
  assert.deepEqual(readSizes(s), {});
  saveSize('tl-h', 412.4, s);
  saveSize('ws-left', 280, s);
  assert.deepEqual(readSizes(s), { 'tl-h': 412, 'ws-left': 280 });
  saveSize('tl-h', null, s);
  assert.deepEqual(readSizes(s), { 'ws-left': 280 });
  clearSizes(s);
  assert.equal(s.m.has(LAYOUT_KEY), false);
});

test('readSizes drops junk and never throws', () => {
  const s = mem();
  s.setItem(LAYOUT_KEY, '{"a":10,"b":"x","c":-5,"d":null,"e":1e9}');
  assert.deepEqual(readSizes(s), { a: 10 });
  s.setItem(LAYOUT_KEY, 'not json');
  assert.deepEqual(readSizes(s), {});
  s.setItem(LAYOUT_KEY, '[1,2]');
  assert.deepEqual(readSizes(s), {});
  assert.deepEqual(readSizes({ getItem() { throw new Error('blocked'); } }), {});
});

test('keySize: arrows step (Shift x4), flip with sign, stop at the limits; Home and End jump', () => {
  assert.equal(keySize('ArrowRight', false, 200, 100, 400, 1, 'x'), 200 + STEP);
  assert.equal(keySize('ArrowLeft', true, 200, 100, 400, 1, 'x'), 200 - STEP * 4);
  assert.equal(keySize('ArrowRight', false, 200, 100, 400, -1, 'x'), 200 - STEP);
  assert.equal(keySize('ArrowUp', false, 200, 100, 400, -1, 'y'), 200 + STEP, 'up grows a bottom panel (sign -1)');
  assert.equal(keySize('ArrowRight', false, 395, 100, 400, 1, 'x'), 400);
  assert.equal(keySize('ArrowDown', false, 200, 100, 400, 1, 'x'), null, 'a vertical key does nothing on a width');
  assert.equal(keySize('Home', false, 200, 100, 400), 100);
  assert.equal(keySize('End', false, 200, 100, 400), 400);
  assert.equal(keySize('a', false, 200, 100, 400), null);
});

test('row heights: default until set, clamped, dropped when back at the usual height, absent when empty', () => {
  const p = newProject();
  assert.equal(rowHeight(p, 'video', 52), 52);
  setRowHeight(p, 'video', 90, 52);
  assert.deepEqual(p.rowH, { video: 90 });
  assert.equal(rowHeight(p, 'video', 52), 90);
  setRowHeight(p, 'L1', 5, 46);
  assert.equal(p.rowH.L1, ROW_MIN);
  setRowHeight(p, 'L1', 9999, 46);
  assert.equal(p.rowH.L1, ROW_MAX);
  setRowHeight(p, 'L1', 46, 46);
  assert.equal('L1' in p.rowH, false);
  setRowHeight(p, 'video', null, 52);
  assert.equal('rowH' in p, false, 'no entries left: no field');
  setRowHeight(p, null, 80, 52);
  assert.equal('rowH' in p, false);
});

test('rowHeight ignores junk in a saved project; clearRowHeights reports what it did', () => {
  assert.equal(rowHeight({ rowH: { a: 'x' } }, 'a', 40), 40);
  assert.equal(rowHeight({ rowH: { a: 4000 } }, 'a', 40), ROW_MAX);
  const p = { rowH: { a: 60 } };
  assert.equal(clearRowHeights(p), true);
  assert.equal(clearRowHeights(p), false);
});

test('a project never resized has no rowH, an old save stays as it was, and rowH survives loading', () => {
  assert.equal('rowH' in newProject(), false);
  assert.equal('rowH' in normalizeProject({}), false);
  assert.deepEqual(normalizeProject({ rowH: { video: 80 } }).rowH, { video: 80 });
});
