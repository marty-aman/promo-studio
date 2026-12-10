import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore, newProject, normalizeProject } from '../js/state.js';
import { freshProject, isNewProject, applyAutoLength, firstClipSeconds, songSeconds, pickLength, batchItems, batchLabel, watchLengthEdits, clampLength } from '../js/projectlength.js';

const video = (d, name = 'v.mp4') => ({ id: name, name, kind: 'video', duration: d });
const audio = (d, name = 's.wav') => ({ id: name, name, kind: 'audio', duration: d });

test('a fresh project is new; a plain newProject() and old saves are not', () => {
  assert.equal(isNewProject(freshProject()), true);
  assert.equal(isNewProject(newProject()), false);
  assert.equal(isNewProject(normalizeProject({ duration: 20, clips: [] })), false); // a save from before this feature
  assert.equal(JSON.stringify(normalizeProject(JSON.parse(JSON.stringify(newProject())))).includes('durationAuto'), false);
});

test('a project with a clip, a soundtrack, an overlay video, or another length is not new', () => {
  const a = freshProject();
  a.clips.push({ id: 'c' });
  assert.equal(isNewProject(a), false);
  const b = freshProject();
  b.song = { mediaId: 's' };
  assert.equal(isNewProject(b), false);
  const c = freshProject();
  c.layers = [{ type: 'video', clips: [{ id: 'o' }] }];
  assert.equal(isNewProject(c), false);
  const e = freshProject();
  e.duration = 30;
  assert.equal(isNewProject(e), false);
});

test('a video fills the project: whole length, from an in point, or the trimmed length', () => {
  assert.equal(firstClipSeconds(video(42.5)), 42.5);
  assert.equal(firstClipSeconds(video(42.5), { from: 10 }), 32.5);
  assert.equal(firstClipSeconds(video(42.5), { from: 10, len: 4 }), 4);
});

test('a song gives its length from its offset', () => {
  assert.equal(songSeconds(audio(185.2)), 185.2);
  assert.equal(songSeconds(audio(185.2), 5), 180.2);
});

test('applyAutoLength sets the length, marks it chosen and says where it came from', () => {
  const d = freshProject();
  const msg = applyAutoLength(d, 75.4, 'tone.wav');
  assert.equal(d.duration, 75.4);
  assert.equal(d.durationAuto, false);
  assert.equal(msg, 'Project length set to 1:15 from tone.wav');
  assert.equal(applyAutoLength(freshProject(), 0, 'x'), null);
});

test('lengths stay between 3 s and an hour', () => {
  assert.equal(clampLength(1), 3);
  assert.equal(clampLength(99999), 3600);
});

test('several at once: longest, first, sum and a custom length', () => {
  const items = batchItems([video(10, 'a'), audio(30, 'b'), video(20, 'c')]);
  assert.deepEqual(items.map((i) => i.seconds), [10, 30, 20]);
  assert.equal(pickLength(items), 30);
  assert.equal(pickLength(items, 'first'), 10);
  assert.equal(pickLength(items, 'sum'), 60);
  assert.equal(pickLength(items, 'custom', 45), 45);
  assert.equal(pickLength(items, 'custom', 1), 3);
  assert.equal(batchLabel('sum', 3), 'all 3 files together');
});

test('only videos and the first song count in a multi-add', () => {
  const items = batchItems([{ kind: 'image', name: 'i', duration: 0 }, audio(50, 'one'), audio(90, 'two'), video(8, 'v'), { kind: 'tab', name: 't' }]);
  assert.deepEqual(items.map((i) => i.name), ['one', 'v']);
});

test('the add and its length are one undo step, and the next add leaves the length alone', () => {
  const store = createStore(freshProject());
  watchLengthEdits(store);
  const add = (rec) =>
    store.update((d) => {
      const first = isNewProject(d);
      d.clips.push({ id: rec.name, duration: rec.duration });
      if (first) applyAutoLength(d, rec.duration, rec.name);
    });
  add(video(33, 'a'));
  assert.equal(store.get().duration, 33);
  add(video(50, 'b'));
  assert.equal(store.get().duration, 33);
  store.undo();
  store.undo();
  assert.equal(store.get().duration, 20);
  assert.equal(store.get().durationAuto, true);
  assert.equal(store.get().clips.length, 0);
});

test('a length the user types or drags (or a template sets) is never replaced', () => {
  const store = createStore(freshProject());
  watchLengthEdits(store);
  store.update((d) => (d.duration = 45), 'dur');
  assert.equal(store.get().durationAuto, false);
  assert.equal(isNewProject(store.get()), false);
  // undo brings the automatic state back with the old length
  store.undo();
  assert.equal(store.get().durationAuto, true);
  assert.equal(store.get().duration, 20);
});

test('swapping in another project is not a length edit', () => {
  const store = createStore(freshProject());
  watchLengthEdits(store);
  store.update((d) => { d.duration = 45; });
  store.update((d) => { for (const k of Object.keys(d)) delete d[k]; Object.assign(d, freshProject()); });
  assert.equal(store.get().durationAuto, true);
  assert.equal(isNewProject(store.get()), true);
});

test('changing something other than the length keeps the project new', () => {
  const store = createStore(freshProject());
  watchLengthEdits(store);
  store.update((d) => (d.name = 'x'));
  assert.equal(isNewProject(store.get()), true);
});
