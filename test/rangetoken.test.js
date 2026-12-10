import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveRangeTokens, hasRangeToken, previewRangeCtx, exportState } from '../js/rangetoken.js';
import { defaultSet, addRange, captionWords, planRange, applyPlan, enabledRanges, rangeName } from '../js/multirange.js';

const ctx = { x: 2, total: 3, label: 'Verse' };

test('x, n and number all give the range number; twice works', () => {
  assert.equal(resolveRangeTokens('day {x} of {x}', ctx), 'day 2 of 2');
  assert.equal(resolveRangeTokens('{X} {n} {Number}', ctx), '2 2 2');
});

test('total and label; {range} is the name, as in captions before', () => {
  assert.equal(resolveRangeTokens('{label}/{range} {x}/{total}', ctx), 'Verse/Verse 2/3');
});

test('unknown braces, other tokens and empty text stay as typed', () => {
  assert.equal(resolveRangeTokens('{song} {foo} {} { x } {{x}', ctx), '{song} {foo} {} { x } {2');
  assert.equal(resolveRangeTokens('', ctx), '');
  assert.equal(resolveRangeTokens(undefined, ctx), '');
  assert.equal(hasRangeToken('no tokens {date}'), false);
});

test('a missing context field leaves its token alone', () => {
  assert.equal(resolveRangeTokens('{x} {total} {label}', {}), '{x} {total} {label}');
});

function project() {
  const p = { duration: 20, endCard: {}, texts: [{ id: 't1', text: 'day {x}', start: 0, end: 20 }, { id: 't2', text: 'plain {date}', start: 0, end: 20 }] };
  addRange(p, { start: 0, end: 4 });
  addRange(p, { start: 5, end: 9 });
  addRange(p, { start: 10, end: 14, label: 'Last' });
  return p;
}

test('disabled ranges are skipped in the numbering', () => {
  const p = project();
  p.rangeExport.ranges[1].on = false;
  const items = enabledRanges(p);
  const set = p.rangeExport;
  const plans = items.map((it, k) => planRange(p, set, it, k + 1, items.length));
  assert.deepEqual(plans.map((x) => x.rangeCtx.x), [1, 2]);
  const d = structuredClone(p);
  applyPlan(d, plans[1]);
  assert.equal(d.texts[0].text, 'day 2');
  assert.equal(d.texts[1].text, 'plain {date}');
  assert.equal(p.texts[0].text, 'day {x}'); // the edit itself is untouched
});

test('captions use the same resolver', () => {
  const p = project();
  p.rangeExport.caption.text = 'Day {x} of {total} {label}';
  assert.equal(captionWords(p.rangeExport, p.rangeExport.ranges[2], 2, 3, 3), 'Day 3 of 3 Last');
  assert.equal(captionWords(defaultSet(), { cap: { mode: 'own', text: 'n{n}' } }, 0, 4, 5), 'n4');
});

test('preview: the range under the playhead, else 1; exports show 1', () => {
  const p = project();
  const items = enabledRanges(p);
  assert.equal(previewRangeCtx(items, 11, rangeName).x, 3);
  assert.equal(previewRangeCtx(items, 4.5, rangeName).x, 1);
  assert.equal(previewRangeCtx([], 3, rangeName).x, 1);
  exportState.running++;
  assert.equal(previewRangeCtx(items, 11, rangeName).x, 1);
  exportState.running--;
});
