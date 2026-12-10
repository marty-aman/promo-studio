// Linked audio stays in line with its clip through every edit, and Desync / Re-sync make "each on its own" an explicit
// choice (js/linkedaudio.js). Each operation is checked linked, then desynced.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newProject, normalizeProject, createStore } from '../js/state.js';
import { layoutClips } from '../js/core.js';
import { linkClipAudio, syncLinked, desyncBlock, resyncBlock, isSynced, offsetWords, blockOf, findLinkedClip } from '../js/linkedaudio.js';
import { splitClipAt, duplicateItem, applyLayerMove } from '../js/studioedit.js';
import { applyMove, planMove, deleteGroup } from '../js/multimove.js';
import { makeProjectFile, parseProjectFile } from '../js/projectfile.js';

let n = 0;
const mk = (p) => `${p}${++n}`;
const clip = (id, o = {}) => ({ id, kind: 'video', mediaId: 'v1', in: 2, duration: 5, speed: 1, volume: 0, ...o });
const mkProject = () => {
  const d = newProject();
  d.clips = [clip('c1'), clip('c2', { mediaId: 'v2', in: 0, duration: 4 })];
  d.layers = [
    { id: 'L1', type: 'video', name: 'V', visible: true, clips: [clip('o1', { start: 3, duration: 2, mediaId: 'v3' })] },
    { id: 'L2', type: 'video', name: 'W', visible: true, clips: [] },
  ];
  for (const id of ['c1', 'c2', 'o1']) linkClipAudio(d, id, mk);
  return d;
};
const allClips = (d) => [...d.clips, ...d.layers.flatMap((l) => l.clips)];
const clipById = (d, id) => allClips(d).find((c) => c.id === id);
const startOf = (d, id) => {
  const l = layoutClips(d.clips).find((x) => x.clip.id === id);
  return l ? l.start : clipById(d, id).start;
};
const block = (d, id) => blockOf(d, clipById(d, id));
const aligned = (d, id) => {
  const c = clipById(d, id);
  const a = block(d, id);
  return a && Math.abs(a.start - startOf(d, id)) < 1e-6 && a.in === (c.in || 0) && Math.abs(a.duration - c.duration) < 1e-6 && (a.speed || 1) === (c.speed || 1);
};
const allAligned = (d) => ['c1', 'c2', 'o1'].every((id) => aligned(d, id));

test('new clips are linked and aligned at creation: the block starts exactly on the video', () => {
  const d = newProject();
  d.clips = [clip('x', { in: 1.25, duration: 3.5, speed: 1.5 })];
  const a = linkClipAudio(d, 'x', mk);
  assert.equal(a.start, 0);
  assert.equal(a.in, 1.25);
  assert.equal(a.duration, 3.5);
  assert.equal(a.speed, 1.5);
  assert.equal(isSynced(d, a), true);
  d.clips.push(clip('y', { duration: 2 }));
  const b = linkClipAudio(d, 'y', mk);
  assert.equal(b.start, 3.5, 'the second clip’s block starts where the clip starts');
});

test('linked: every kind of change keeps all sounds aligned', () => {
  const d = mkProject();
  // reorder + move
  [d.clips[0], d.clips[1]] = [d.clips[1], d.clips[0]];
  syncLinked(d);
  assert.ok(allAligned(d), 'reorder');
  applyMove(d, [{ type: 'clip', id: 'o1' }], { delta: 1.5 });
  assert.ok(allAligned(d), 'drag/nudge a layer clip');
  applyMove(d, [{ type: 'clip', id: 'c1' }, { type: 'clip', id: 'o1' }], planMove(d, [{ type: 'clip', id: 'c1' }, { type: 'clip', id: 'o1' }], 0.2, { slot: 0 }));
  assert.ok(allAligned(d), 'multi-select move');
  // trim either edge (the way the timeline writes it, then syncs)
  const c = clipById(d, 'c1');
  c.duration = 3; syncLinked(d);
  assert.ok(allAligned(d), 'trim right');
  c.in += 1; c.duration -= 1; syncLinked(d);
  assert.ok(allAligned(d), 'trim left');
  // speed change
  c.duration = c.duration / 2; c.speed = 2; syncLinked(d);
  assert.ok(allAligned(d) && block(d, 'c1').speed === 2, 'speed');
  // another layer
  applyLayerMove(d, { moves: [{ id: 'o1', from: 0, to: 1 }], newBelow: 0, newAbove: 0, delta: 0.5 }, mk);
  assert.equal(d.layers[1].clips.length, 1);
  assert.ok(allAligned(d), 'move between video layers');
  // split, duplicate
  splitClipAt(d, 'c2', 1, mk);
  const parts = d.clips.filter((x) => x.mediaId === 'v2');
  assert.ok(parts.every((p) => blockOf(d, p) && Math.abs(blockOf(d, p).start - startOf(d, p.id)) < 1e-6 && blockOf(d, p).in === p.in), 'split halves each aligned');
  duplicateItem(d, { type: 'clip', id: 'c1' }, mk);
  for (const x of d.clips) assert.ok(Math.abs(blockOf(d, x).start - startOf(d, x.id)) < 1e-6, 'duplicate: everything after it moved and its sound with it');
  // delete
  const before = d.audioTracks.length;
  deleteGroup(d, [{ type: 'clip', id: 'c1' }]);
  assert.equal(d.audioTracks.length, before - 1);
  for (const x of d.clips) assert.ok(Math.abs(blockOf(d, x).start - startOf(d, x.id)) < 1e-6, 'delete: ripple, sounds follow');
});

test('desynced: the sound stays put while the clip moves, trims, speeds up; each on its own', () => {
  const d = mkProject();
  const a = block(d, 'c2');
  assert.equal(desyncBlock(d, a), true);
  assert.equal(isSynced(d, a), false);
  const [s0, i0, d0] = [a.start, a.in, a.duration];
  [d.clips[0], d.clips[1]] = [d.clips[1], d.clips[0]];
  clipById(d, 'c2').duration = 2;
  clipById(d, 'c2').speed = 2;
  syncLinked(d);
  assert.deepEqual([a.start, a.in, a.duration, a.speed], [s0, i0, d0, 1], 'the clip’s changes do not reach it');
  assert.ok(aligned(d, 'c1') && aligned(d, 'o1'), 'the others are still linked');
  // the sound moves alone
  assert.equal(planMove(d, [{ type: 'audio', id: a.id }], 1).error, undefined);
  applyMove(d, [{ type: 'audio', id: a.id }], { delta: 0.5 });
  assert.equal(a.start, s0 + 0.5);
  assert.equal(clipById(d, 'c2').duration, 2, 'the clip did not move');
  // still paired: deleting the clip takes it, and it is the clip's sound for hiding
  d.layers[0].visible = false;
  deleteGroup(d, [{ type: 'clip', id: 'c2' }]);
  assert.ok(!d.audioTracks.includes(a));
});

test('desynced: split leaves the sound whole and loose; copies start in line', () => {
  const d = mkProject();
  const a = block(d, 'c1');
  desyncBlock(d, a);
  splitClipAt(d, 'c1', 2, mk);
  assert.ok(d.audioTracks.includes(a));
  assert.equal(a.linkId, undefined);
  assert.equal(a.desync, undefined);
  assert.deepEqual([a.start, a.duration], [0, 5]);
  const e = mkProject();
  desyncBlock(e, block(e, 'o1'));
  block(e, 'o1').start = 9;
  duplicateItem(e, { type: 'clip', id: 'o1' }, mk);
  const copyClip = e.layers[0].clips[1];
  const b = blockOf(e, copyClip);
  assert.ok(b && !b.desync && Math.abs(b.start - copyClip.start) < 1e-6, 'the copy is linked and aligned');
});

test('Re-sync snaps the sound back and reports what it undid', () => {
  const d = mkProject();
  const a = block(d, 'o1');
  desyncBlock(d, a);
  a.start += 0.4;
  a.in += 0.25;
  a.duration = 1;
  const undone = resyncBlock(d, a);
  assert.deepEqual(undone, { startOff: 0.4, inOff: 0.25 });
  assert.ok(aligned(d, 'o1'));
  assert.equal(a.desync, undefined);
  assert.equal(resyncBlock(d, a), null, 'nothing to undo when it is in line');
  assert.match(offsetWords(0.4, 0.25), /0\.40 s later than the video, 0\.25 s further into the file/);
  assert.match(offsetWords(-1.2), /1\.20 s earlier/);
  assert.equal(offsetWords(0), 'already in line with the video');
});

test('hiding a layer or turning off a clip silences a desynced sound too', async () => {
  const { audioPlan } = await import('../js/exportplan.js');
  const d = mkProject();
  desyncBlock(d, block(d, 'o1'));
  d.duration = 20;
  assert.equal(audioPlan(d, 0, 20).items.filter((i) => i.mediaId === 'v3').length, 1);
  d.layers[0].visible = false;
  assert.equal(audioPlan(d, 0, 20).items.filter((i) => i.mediaId === 'v3').length, 0);
});

test('one undo step per change, and undo restores both', () => {
  const store = createStore(mkProject());
  const startLen = store.get().audioTracks.length;
  store.update((d) => desyncBlock(d, block(d, 'c1')));
  store.update((d) => applyMove(d, [{ type: 'audio', id: block(d, 'c1').id }], { delta: 1 }));
  store.update((d) => resyncBlock(d, block(d, 'c1')));
  assert.ok(aligned(store.get(), 'c1'));
  store.undo();
  assert.equal(block(store.get(), 'c1').desync, true);
  assert.equal(block(store.get(), 'c1').start, 1);
  store.undo();
  store.undo();
  assert.equal(block(store.get(), 'c1').desync, undefined);
  assert.ok(aligned(store.get(), 'c1'));
  assert.equal(store.get().audioTracks.length, startLen);
  store.redo();
  assert.equal(block(store.get(), 'c1').desync, true);
});

test('save and load keep the link, the desync state and the speed; an old project stays as it was', () => {
  const d = mkProject();
  desyncBlock(d, block(d, 'c1'));
  block(d, 'c1').start = 1.5;
  clipById(d, 'c2').speed = 2;
  syncLinked(d);
  const back = normalizeProject(JSON.parse(JSON.stringify(d)));
  assert.equal(block(back, 'c1').desync, true);
  assert.equal(block(back, 'c1').start, 1.5);
  assert.equal(block(back, 'c2').speed, 2);
  assert.ok(findLinkedClip(back, clipById(back, 'o1').linkId));
  const file = parseProjectFile(JSON.parse(JSON.stringify(makeProjectFile(d, []))));
  const proj = file.project || file;
  assert.equal(blockOf(proj, clipById(proj, 'c1')).desync, true);
  const old = newProject();
  old.audioTracks.push({ id: 'a', mediaId: 'm', start: 1, in: 0, duration: 2, volume: 0.8, fadeIn: 0, fadeOut: 0.3 });
  const json = JSON.stringify(normalizeProject(JSON.parse(JSON.stringify(old))));
  assert.ok(!/linkId|desync|"speed"/.test(json));
});
