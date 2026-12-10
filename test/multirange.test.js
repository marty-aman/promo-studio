// Several export ranges: cleaning, validation, quick fills, naming, per-range option inheritance, the plan for a file.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanRangeSet, getSet, defaultSet, addRange, setTimes, duplicateRange, removeRange, moveRange, resolve, enabledRanges, setProblem, rangesFromCuts, rangesEvery, addMany, fileNames, captionWords, planRange, applyPlan, MAX_RANGES } from '../js/multirange.js';
import { normalizeProject, newProject } from '../js/state.js';

const P = (extra = {}) => ({ name: 'My Promo', duration: 60, clips: [], texts: [], endCard: { enabled: false, duration: 4 }, ...extra });
const draft = (extra) => ({ ...P(extra) });

test('a project without ranges is unchanged by loading and has an empty set', () => {
  const old = normalizeProject({ ...newProject(), name: 'Old' });
  assert.equal('rangeExport' in old, false);
  assert.deepEqual(getSet(old).ranges, []);
  assert.equal(cleanRangeSet(null), null);
  assert.equal(cleanRangeSet('x'), null);
});

test('a saved set is cleaned: bad ranges dropped, ids kept and made unique, options in range', () => {
  const s = cleanRangeSet({ ranges: [{ id: 'a', start: 1, end: 5, label: 'One', cap: { mode: 'own', text: 'Hi' }, endCard: true }, { id: 'a', start: 2, end: 6 }, { start: 'x', end: 4 }, { start: -1, end: 3 }, null, { start: 3, end: 9, on: false, cap: { mode: 'weird' }, endCard: 'yes' }], endCard: 1 });
  assert.equal(s.ranges.length, 2);
  assert.deepEqual([s.ranges[0].id, s.ranges[0].cap, s.ranges[0].endCard], ['a', { mode: 'own', text: 'Hi' }, true]);
  assert.deepEqual([s.ranges[1].on, s.ranges[1].cap, s.ranges[1].endCard], [false, null, null]);
  assert.equal(s.endCard, false);
  assert.equal(s.caption.text, '');
  assert.equal('sections' in s.caption, false);
  const many = cleanRangeSet({ ranges: Array.from({ length: 80 }, (_, i) => ({ start: i, end: i + 1 })) });
  assert.equal(many.ranges.length, MAX_RANGES);
});

test('normalizeProject keeps and cleans a project file with ranges', () => {
  const p = normalizeProject({ ...newProject(), rangeExport: { ranges: [{ id: 'z', start: 1, end: 3 }, { start: 5 }] } });
  assert.deepEqual(p.rangeExport.ranges.map((r) => r.id), ['z']);
});

test('resolve clamps to the edit and refuses empty, backwards and too-short ranges', () => {
  assert.equal(resolve(P(), { start: 10, end: 20 }).error, '');
  assert.deepEqual([resolve(P(), { start: -5, end: 99 }).start, resolve(P(), { start: -5, end: 99 }).end], [0, 60]);
  assert.match(resolve(P(), { start: 20, end: 10 }).error, /ends before it starts/);
  assert.match(resolve(P(), { start: 20, end: 20 }).error, /ends before it starts/);
  assert.match(resolve(P(), { start: 10, end: 10.2 }).error, /at least 0.5/);
  assert.match(resolve(P(), { start: 70, end: 80 }).error, /starts at the end/);
});

test('adding, editing, duplicating, moving and removing ranges', () => {
  const d = draft();
  const a = addRange(d, { start: 1, end: 5, label: 'Intro' });
  const b = addRange(d, { start: 10, end: 20 });
  assert.ok(a.id && b.id);
  assert.match(addRange(d, { start: 5, end: 5.1 }).error, /at least 0.5/);
  assert.equal(setTimes(d, a.id, { end: 8 }), '');
  assert.match(setTimes(d, a.id, { start: 7.9 }), /start must be at least/);
  assert.match(setTimes(d, a.id, { end: 1.2 }), /end must be at least/);
  assert.deepEqual([d.rangeExport.ranges[0].start, d.rangeExport.ranges[0].end], [1, 8]);
  const c = duplicateRange(d, a.id);
  assert.deepEqual(d.rangeExport.ranges.map((r) => r.label), ['Intro', 'Intro copy', '']);
  assert.ok(moveRange(d, c.id, 1));
  assert.equal(moveRange(d, d.rangeExport.ranges[2].id, 1), false);
  removeRange(d, a.id);
  assert.equal(d.rangeExport.ranges.length, 2);
  // overlaps are allowed
  assert.equal(addRange(d, { start: 2, end: 15 }).error, undefined);
});

test('the list stops at MAX_RANGES', () => {
  const d = draft();
  for (let i = 0; i < MAX_RANGES; i++) assert.ok(addRange(d, { start: i % 50, end: (i % 50) + 1 }).id);
  assert.match(addRange(d, { start: 1, end: 2 }).error, /most ranges/);
});

test('setProblem names the first range that cannot be exported and ignores turned-off ones', () => {
  const p = P();
  assert.match(setProblem(p), /at least one range/);
  const d = draft();
  addRange(d, { start: 1, end: 5, label: 'Good' });
  d.rangeExport.ranges.push({ id: 'bad', label: 'Bad one', start: 30, end: 30.1, on: true, cap: null, endCard: null });
  assert.match(setProblem(d), /^Bad one is only 0.10 seconds/);
  d.rangeExport.ranges[1].on = false;
  assert.equal(setProblem(d), '');
  assert.equal(enabledRanges(d).length, 1);
});

test('split at cuts gives one range per main-track clip; split every N keeps a short tail with the last part', () => {
  const clip = (id, dur) => ({ id, mediaId: 'm', kind: 'video', in: 0, duration: dur, speed: 1, transition: { type: 'none', duration: 0.3 } });
  const cuts = rangesFromCuts(P({ clips: [clip('a', 5), clip('b', 7), clip('c', 0.2)] }));
  assert.deepEqual(cuts.map((c) => [c.start, c.end, c.label]), [[0, 5, 'Clip 1'], [5, 12, 'Clip 2']]);
  const ev = rangesEvery(P({ duration: 25 }), 10);
  assert.deepEqual(ev.map((c) => [c.start, c.end]), [[0, 10], [10, 20], [20, 25]]);
  assert.deepEqual(rangesEvery(P({ duration: 20.2 }), 10).map((c) => [c.start, c.end]), [[0, 10], [10, 20.2]]);
  // the end card is not split
  assert.deepEqual(rangesEvery(P({ duration: 24, endCard: { enabled: true, duration: 4 } }), 10).map((c) => c.end), [10, 20]);
  const d = draft();
  assert.equal(addMany(d, ev), 3);
});

test('file names: label or number, repeats numbered, project name slugged', () => {
  const items = [{ r: { label: 'Verse 1' }, index: 0 }, { r: { label: '' }, index: 1 }, { r: { label: 'Verse 1' }, index: 2 }, { r: { label: ' !! ' }, index: 3 }];
  assert.deepEqual(fileNames('My Promo!', items), ['my-promo-verse-1', 'my-promo-02', 'my-promo-verse-1-2', 'my-promo-04']);
  assert.deepEqual(fileNames('', [{ r: { label: 'x' }, index: 0 }]), ['promo-x']);
});

test('caption: inherit the project text, own text, or none; tokens filled in', () => {
  const set = { ...defaultSet(), caption: { ...defaultSet().caption, text: '{label} {n}/{total} {song}' } };
  const inherit = { label: 'Chorus', cap: null };
  const own = { label: 'Chorus', cap: { mode: 'own', text: 'Only {range}' } };
  const none = { label: 'Chorus', cap: { mode: 'none' } };
  assert.equal(captionWords(set, inherit, 1, 2, 5), 'Chorus 2/5 {song}');
  assert.equal(captionWords(set, own, 1, 2, 5), 'Only Chorus');
  assert.equal(captionWords(set, none, 1, 2, 5), '');
  assert.equal(captionWords(set, { label: '', cap: null }, 3, 1, 1), 'Range 4 1/1 {song}');
  assert.equal(captionWords(defaultSet(), inherit, 0, 1, 1), '');
});

test('end card: a range inherits the project choice or overrides it; the card follows the range', () => {
  const p = P({ endCard: { enabled: false, duration: 4 } });
  const mk = (endCard) => ({ r: { id: 'r', label: 'A', start: 10, end: 20, on: true, cap: null, endCard }, index: 0 });
  const off = { ...defaultSet(), endCard: false };
  const on = { ...defaultSet(), endCard: true };
  let plan = planRange(p, off, mk(null), 1, 1);
  assert.deepEqual([plan.start, plan.end, plan.duration, plan.endCard], [10, 20, 60, 'keep']);
  plan = planRange(p, on, mk(null), 1, 1);
  assert.deepEqual([plan.start, plan.end, plan.duration, plan.endCard], [10, 24, 24, true]);
  plan = planRange(p, on, mk(false), 1, 1);
  assert.deepEqual([plan.end, plan.endCard], [20, 'keep']);
  plan = planRange(p, off, mk(true), 1, 1);
  assert.deepEqual([plan.end, plan.duration, plan.endCard], [24, 24, true]);
});

test('a range that runs into the edit\'s own end card is cut at the card, then the card is added or not', () => {
  const p = P({ duration: 60, endCard: { enabled: true, duration: 6 } }); // the picture ends at 54
  const item = (endCard) => ({ r: { id: 'r', label: 'A', start: 40, end: 60, on: true, cap: null, endCard }, index: 0 });
  let plan = planRange(p, defaultSet(), item(true), 1, 1);
  assert.deepEqual([plan.end, plan.duration, plan.endCard], [60, 60, true]); // 54 + the 6 s card
  plan = planRange(p, defaultSet(), item(false), 1, 1);
  assert.deepEqual([plan.end, plan.duration, plan.endCard], [54, 60, false]);
  // wholly inside the card: exported as it is
  const inCard = { r: { id: 'r', label: 'C', start: 55, end: 60, on: true, cap: null, endCard: false }, index: 0 };
  plan = planRange(p, defaultSet(), inCard, 1, 1);
  assert.deepEqual([plan.start, plan.end, plan.endCard], [55, 60, 'keep']);
});

test('the plan carries the caption timed from the range start, and applying it changes only a draft', () => {
  const set = { ...defaultSet(), caption: { ...defaultSet().caption, text: '{label}' } };
  const p = P({ texts: [{ id: 't1', text: 'mine', start: 0, end: 5 }] });
  const item = { r: { id: 'r', label: 'Verse', start: 12, end: 30, on: true, cap: null, endCard: null }, index: 0 };
  const plan = planRange(p, set, item, 1, 1, { song: 'S' });
  assert.ok(plan.caption);
  const before = JSON.stringify(p);
  const d = structuredClone(p);
  applyPlan(d, plan);
  assert.equal(JSON.stringify(p), before);
  const t = d.texts.find((x) => x.id === 'section-text');
  assert.deepEqual([t.text, t.start, t.end], ['Verse', 12, 30]);
  assert.equal(d.texts.length, 2);
  // no words, no text layer
  const none = planRange(p, defaultSet(), item, 1, 1);
  assert.equal(none.caption, null);
  assert.equal(planRange(p, set, { ...item, r: { ...item.r, start: 50, end: 50.1 } }, 1, 1).error.includes('only'), true);
});
