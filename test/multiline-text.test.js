import test from 'node:test';
import assert from 'node:assert/strict';
import { wordsWithBreaks, lineHeightOf, alignOf, LINE_HEIGHT } from '../js/textlines.js';
import { newProject } from '../js/state.js';
import { renderFrame } from '../js/renderer.js';
import { draggablesAt } from '../js/previewdrag.js';

globalThis.HTMLVideoElement ??= class {};
globalThis.HTMLImageElement ??= class {};

/** A recording 2D context: every call is kept, in order. */
function fakeCtx() {
  const calls = [];
  const grad = { addColorStop() {} };
  const target = {
    canvas: { width: 1000, height: 1000 },
    calls,
    measureText: (s) => ({ width: String(s).length * 10, actualBoundingBoxAscent: 5, actualBoundingBoxDescent: 2 }),
    createLinearGradient: () => grad,
    createRadialGradient: () => grad,
    createPattern: () => ({}),
    getImageData: () => ({ data: new Uint8ClampedArray(4) }),
    getTransform: () => ({ a: 1, d: 1 }),
  };
  return new Proxy(target, {
    get: (t, k) => (k in t ? t[k] : (...args) => calls.push([k, args])),
    set: (t, k, v) => ((t[k] = v), true),
  });
}

/** Drawn words: for each fillText, the translate right before it gives the word's [x, y] inside the block. */
function rows(project, t = 1) {
  const ctx = fakeCtx();
  renderFrame(ctx, 1000, 1000, project, t, { preview: false, sourceFor: () => null, image: () => null });
  const out = [];
  let last = null;
  for (const [k, a] of ctx.calls) {
    if (k === 'translate') last = a;
    if (k === 'fillText' && /^[A-Za-z0-9]+$/.test(a[0]) && last) out.push({ text: a[0], x: last[0], y: last[1] });
  }
  return out;
}
const withText = (text, extra = {}) => {
  const p = newProject();
  p.duration = 5;
  p.endCard.enabled = false;
  p.texts = [{ id: 't1', text, start: 0, end: 4, x: 50, y: 50, size: 8, font: 'Inter', color: '#fff', outline: '#000', box: false, animation: 'none', ...extra }];
  return p;
};
const ys = (r) => [...new Set(r.map((w) => w.y))].sort((a, b) => a - b);

test('wordsWithBreaks: typed breaks mark where a new row starts, plain text has none', () => {
  assert.deepEqual(wordsWithBreaks('A B  C'), { words: ['A', 'B', 'C'], brk: new Set() });
  const r = wordsWithBreaks('ONE TWO\nTHREE\r\n\r\n  FOUR FIVE ');
  assert.deepEqual(r.words, ['ONE', 'TWO', 'THREE', 'FOUR', 'FIVE']);
  assert.deepEqual([...r.brk], [2, 3]);
  assert.deepEqual(wordsWithBreaks('').words, []);
  assert.deepEqual(wordsWithBreaks(null).words, []);
});

test('lineHeightOf and alignOf fall back to the old look for missing or odd values', () => {
  assert.equal(lineHeightOf(undefined), LINE_HEIGHT);
  assert.equal(lineHeightOf(5), LINE_HEIGHT);
  assert.equal(lineHeightOf(1.5), 1.5);
  assert.equal(alignOf(undefined), 'center');
  assert.equal(alignOf('right'), 'right');
  assert.equal(alignOf('diagonal'), 'center');
});

test('a 3-line text layer draws three rows, in order, centred on its point', () => {
  const r = rows(withText('AAA\nBBB\nCCC'));
  assert.deepEqual(r.map((w) => w.text), ['AAA', 'BBB', 'CCC']);
  assert.equal(ys(r).length, 3);
  const [a, b, c] = ys(r);
  assert.ok(Math.abs(c - b - (b - a)) < 1e-6, 'even spacing');
  assert.ok(Math.abs(a + c) < 1e-6, 'block centred on y');
  assert.equal(ys(rows(withText('AAA BBB CCC'))).length, 1, 'no breaks: one row as before');
});

test('line spacing moves the rows apart; tokens fill in on every row', () => {
  const tight = ys(rows(withText('AAA\nBBB', { lineHeight: 1 })));
  const wide = ys(rows(withText('AAA\nBBB', { lineHeight: 2 })));
  assert.ok(wide[1] - wide[0] > (tight[1] - tight[0]) * 1.9);
  const r = rows(withText('Day {x}\nof {x}'));
  assert.ok(r.length >= 2);
  assert.ok(!r.some((w) => /[{}]/.test(w.text)), 'tokens filled');
});

test('alignment: left and right rows share an edge inside the block', () => {
  const edge = (r, y, side) => {
    const ws = r.filter((w) => w.y === y);
    return side === 'left' ? Math.min(...ws.map((w) => w.x - w.text.length * 5)) : Math.max(...ws.map((w) => w.x + w.text.length * 5));
  };
  for (const side of ['left', 'right']) {
    const r = rows(withText('AAAAAAAA\nBB', { align: side }));
    const [y1, y2] = ys(r);
    assert.ok(Math.abs(edge(r, y1, side) - edge(r, y2, side)) < 1e-6, side);
  }
  const c = rows(withText('AAAAAAAA\nBB', { align: 'center' }));
  const [y1, y2] = ys(c);
  const mid = (y) => c.filter((w) => w.y === y).reduce((s, w) => s + w.x, 0);
  assert.ok(Math.abs(mid(y1) - mid(y2)) < 1e-6);
});

test('the drag box grows with the typed rows', () => {
  const box = (text) => draggablesAt(withText(text), 1, { W: 1000, H: 1000 }).find((d) => d.sel.type === 'text').box;
  assert.ok(box('AAA\nBBB\nCCC').h > box('AAA BBB CCC').h * 2);
});
