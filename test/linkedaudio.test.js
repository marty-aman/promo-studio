// Linked audio layers: a video clip and its sound as an audio block sharing a linkId (js/linkedaudio.js), through the
// edit paths that touch them, and the golden checks that a project without links is unchanged.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { newProject, normalizeProject } from '../js/state.js';
import { audioPlan } from '../js/exportplan.js';
import { layoutClips } from '../js/core.js';
import { desyncBlock, resyncBlock, isSynced, offsetWords, linkClipAudio, syncLinked, unlinkBlock, unlinkClip, wantsLinkedAudio, linkedGroups, linkedSilent, blockOf, findLinkedClip, clipsLackingSound, linkAllClips } from '../js/linkedaudio.js';
import { splitClipAt, splitItem, duplicateItem, copyItem, pasteItem } from '../js/studioedit.js';
import { applyMove, planMove, deleteGroup, copyGroup, pasteGroup } from '../js/multimove.js';

let n = 0;
const mk = (p) => `${p}${++n}`;
const clip = (id, o = {}) => ({ id, kind: 'video', mediaId: 'v1', in: 2, duration: 5, speed: 1, volume: 0, ...o });
const proj = () => {
  const d = newProject();
  d.clips = [clip('c1'), clip('c2', { mediaId: 'v2', in: 0, duration: 4 })];
  d.layers = [{ id: 'L1', type: 'video', name: 'V', visible: true, clips: [clip('o1', { start: 3, duration: 2, mediaId: 'v3' })] }];
  return d;
};
const linked = () => {
  const d = proj();
  for (const id of ['c1', 'c2', 'o1']) linkClipAudio(d, id, mk);
  return d;
};
const blk = (d, id) => blockOf(d, findLinkedClip(d, d.clips.concat(...d.layers.map((l) => l.clips)).find((c) => c.id === id).linkId).clip);

test('adding: same file, in, length, speed and start; volume 1 when muted, clip volume 0; fades 0.05', () => {
  const d = proj();
  d.clips[1].speed = 2;
  d.clips[1].volume = 0.6;
  const a = linkClipAudio(d, 'c2', mk);
  assert.deepEqual([a.mediaId, a.start, a.in, a.duration, a.speed, a.volume, a.fadeIn, a.fadeOut], ['v2', 5, 0, 4, 2, 0.6, 0.05, 0.05]);
  assert.equal(d.clips[1].volume, 0);
  assert.equal(d.clips[1].linkId, a.linkId);
  const b = linkClipAudio(d, 'o1', mk);
  assert.deepEqual([b.start, b.volume], [3, 1]);
  assert.equal(linkClipAudio(d, 'o1', mk), null, 'one block per clip');
  assert.equal(linkClipAudio(d, 'nope', mk), null);
});

test('who gets a layer: not with a song, not without sound, yes when the sound could not be read', () => {
  const d = newProject();
  const rec = { kind: 'video' };
  assert.equal(wantsLinkedAudio(d, rec), true);
  assert.equal(wantsLinkedAudio(d, rec, false), false);
  assert.equal(wantsLinkedAudio(d, { kind: 'image' }), false);
  assert.equal(wantsLinkedAudio(d, { kind: 'video', noAudio: true }), false);
  assert.equal(wantsLinkedAudio(d, { kind: 'video', waveError: 'none' }), false);
  assert.equal(wantsLinkedAudio(d, { kind: 'video', hasSound: false }), false);
  assert.equal(wantsLinkedAudio(d, { kind: 'video', waveError: 'failed' }), true);
  assert.equal(wantsLinkedAudio(d, { kind: 'video', waveError: 'skipped' }), true);
  d.song = { mediaId: 's' };
  assert.equal(wantsLinkedAudio(d, rec), false);
  assert.equal(wantsLinkedAudio(d, rec, true, true), true, 'the "also when the edit has a song" setting adds it next to the song');
  assert.equal(wantsLinkedAudio(d, { kind: 'video', noAudio: true }, true, true), false, 'a silent video still gets none');
  assert.equal(wantsLinkedAudio(d, rec, false, true), false, 'the main switch still turns it all off');
});

test('move, reorder, trim and speed: the block follows its clip', () => {
  const d = linked();
  [d.clips[0], d.clips[1]] = [d.clips[1], d.clips[0]];
  syncLinked(d);
  assert.deepEqual([blk(d, 'c2').start, blk(d, 'c1').start], [0, 4]);
  d.clips[1].in = 3;
  d.clips[1].duration = 2.5;
  d.clips[1].speed = 2;
  syncLinked(d);
  const a = blk(d, 'c1');
  assert.deepEqual([a.in, a.duration, a.speed, a.start], [3, 2.5, 2, 4]);
  d.layers[0].clips[0].start = 9;
  syncLinked(d);
  assert.equal(blk(d, 'o1').start, 9);
  const g = [{ type: 'clip', id: 'o1' }];
  applyMove(d, g, { delta: 1 });
  assert.equal(blk(d, 'o1').start, 10);
});

test('the clip’s own group move takes its block along, and a linked block alone is refused', () => {
  const d = linked();
  applyMove(d, [{ type: 'clip', id: 'o1' }, { type: 'audio', id: blk(d, 'o1').id }], { delta: 2 });
  assert.equal(blk(d, 'o1').start, 5);
  assert.ok(blk(d, 'o1').linkId, 'moved with its clip: still linked');
  const a = blk(d, 'o1');
  const plan = planMove(d, [{ type: 'audio', id: a.id }], 1);
  assert.match(plan.error, /Desync audio/, 'a linked sound alone is refused, with the way out');
  applyMove(d, [{ type: 'audio', id: a.id }], { delta: 1 });
  assert.equal(a.start, 5, 'applyMove leaves it with its clip');
  assert.ok(a.linkId);
});

test('split: both halves have their own block and new linkIds', () => {
  const d = linked();
  const r = splitClipAt(d, 'c1', 2, mk);
  assert.ok(r.sel);
  const [h1, h2] = d.clips;
  assert.notEqual(h1.linkId, h2.linkId);
  const [b1, b2] = [blockOf(d, h1), blockOf(d, h2)];
  assert.deepEqual([b1.start, b1.duration, b1.in], [0, 2, 2]);
  assert.deepEqual([b2.start, b2.duration, b2.in], [2, 3, 4]);
  assert.notEqual(b1.id, b2.id);
  assert.equal(d.audioTracks.length, 4);
  assert.equal(blk(d, 'c2').start, 5, 'the next clip’s block is where its clip is');
  // a layer clip
  splitClipAt(d, 'o1', 4, mk);
  assert.equal(d.audioTracks.length, 5);
  assert.equal(new Set(d.audioTracks.map((a) => a.linkId)).size, 5);
});

test('split of a clip without a block leaves no linkId behind; a block split alone is unlinked', () => {
  const d = proj();
  d.clips[0].linkId = 'stale';
  splitClipAt(d, 'c1', 2, mk);
  assert.ok(d.clips.every((c) => !c.linkId));
  const e = linked();
  const a = blk(e, 'c1');
  const r = splitItem(e, { type: 'audio', id: a.id }, 2, mk);
  assert.ok(r.sel);
  assert.ok(e.audioTracks.every((x) => !x.linkId || x.id !== a.id), 'the pieces are loose');
  assert.equal(e.clips[0].linkId, undefined);
});

test('duplicate, paste and copying a video layer: each copy has its own block and linkId', () => {
  const d = linked();
  const r = duplicateItem(d, { type: 'clip', id: 'c1' }, mk);
  assert.equal(d.clips.length, 3);
  assert.equal(d.audioTracks.length, 4);
  const copyClip = d.clips[1];
  assert.notEqual(copyClip.linkId, d.clips[0].linkId);
  assert.equal(blockOf(d, copyClip).start, 5);
  assert.equal(blockOf(d, d.clips[0]).start, 0);
  assert.equal(r.sel.id, copyClip.id);
  // paste a layer clip
  const cp = copyItem(d, { type: 'clip', id: 'o1' });
  pasteItem(d, cp, { mode: 'at', t: 12 }, mk);
  assert.equal(d.audioTracks.length, 5);
  const pasted = d.layers[0].clips[1];
  assert.equal(blockOf(d, pasted).start, 12);
  // a whole layer
  const L = copyItem(d, { type: 'layer', id: 'L1' });
  pasteItem(d, L, { mode: 'after' }, mk);
  assert.equal(d.audioTracks.length, 7);
  assert.equal(new Set(d.audioTracks.map((a) => a.linkId)).size, 7);
  // a sound copied alone is an ordinary block
  const a = blk(d, 'o1');
  pasteItem(d, copyItem(d, { type: 'audio', id: a.id }), { mode: 'at', t: 1 }, mk);
  assert.equal(d.audioTracks.at(-1).linkId, undefined);
  // a clip copied with no block loses a stale linkId
  const e = proj();
  e.clips[0].linkId = 'stale';
  pasteItem(e, copyItem(e, { type: 'clip', id: 'c1' }), { mode: 'after' }, mk);
  assert.equal(e.clips[1].linkId, undefined);
});

test('a group copy does not copy a linked sound twice', () => {
  const d = linked();
  const group = [{ type: 'clip', id: 'o1' }, { type: 'audio', id: blk(d, 'o1').id }];
  const c = copyGroup(d, group);
  assert.equal(c.group.length, 1);
  const r = pasteGroup(d, c, 10, mk);
  assert.ok(r.group);
  assert.equal(d.audioTracks.length, 4);
});

test('delete: the clip’s block goes with it; deleting only the block leaves a plain muted clip', () => {
  const d = linked();
  deleteGroup(d, [{ type: 'clip', id: 'c1' }]);
  assert.equal(d.audioTracks.length, 2);
  deleteGroup(d, [{ type: 'layer', id: 'L1' }]);
  assert.equal(d.audioTracks.length, 1);
  const a = d.audioTracks[0];
  deleteGroup(d, [{ type: 'audio', id: a.id }]);
  assert.equal(d.audioTracks.length, 0);
  assert.equal(d.clips[0].linkId, undefined);
  assert.equal(d.clips[0].volume, 0);
});

test('unlink keeps the sound and stops the following; an orphan block is never deleted', () => {
  const d = linked();
  assert.ok(unlinkClip(d, 'c1'));
  const a = d.audioTracks[0];
  assert.equal(a.linkId, undefined);
  d.clips[0].duration = 1;
  syncLinked(d);
  assert.equal(a.duration, 5);
  const e = linked();
  e.clips = e.clips.filter((c) => c.id !== 'c1'); // the clip vanished some other way
  syncLinked(e);
  assert.equal(e.audioTracks.length, 3, 'orphan stays');
  assert.equal(linkedGroups(e).rows.get('main').length, 1);
  assert.equal(unlinkBlock(e, { id: 'x' }), false);
});

test('a hidden video layer or a turned-off clip silences its block, in the export plan too', () => {
  const d = linked();
  const on = audioPlan(d, 0, 20).items.filter((i) => i.mediaId === 'v3');
  assert.equal(on.length, 1);
  d.layers[0].visible = false;
  assert.ok(linkedSilent(d, blk(d, 'o1')));
  assert.equal(audioPlan(d, 0, 20).items.filter((i) => i.mediaId === 'v3').length, 0);
  d.layers[0].visible = true;
  d.clips[0].disabled = true;
  assert.equal(audioPlan(d, 0, 20).items.filter((i) => i.mediaId === 'v1').length, 0);
  d.clips[0].disabled = false;
  d.layerVis = { 'linked:main': false };
  assert.equal(audioPlan(d, 0, 20).items.filter((i) => i.mediaId === 'v1').length, 0, 'the muted row');
  assert.equal(audioPlan(d, 0, 20).items.filter((i) => i.mediaId === 'v3').length, 1);
});

test('no links: nothing is touched', () => {
  const d = proj();
  const before = JSON.stringify(d);
  assert.equal(syncLinked(d), d);
  applyMove(d, [{ type: 'clip', id: 'o1' }], { delta: 0 });
  deleteGroup(d, [{ type: 'clip', id: 'zzz' }]);
  assert.equal(JSON.stringify(d), before);
});

// ---- export plan
const plan = (d) => audioPlan(d, 0, 20);
test('a linked block with the clip muted mixes the same as the old clip sound', () => {
  const old = { duration: 20, audioTracks: [], layers: [], layerVis: {}, clips: [clip('c1', { in: 2, duration: 5, volume: 1 })] };
  const now = { duration: 20, audioTracks: [], layers: [], layerVis: {}, clips: [clip('c1', { in: 2, duration: 5, volume: 0 })] };
  linkClipAudio(now, 'c1', mk);
  const [a, b] = [plan(old), plan(now)];
  assert.deepEqual(b.items, a.items);
  assert.equal(b.realtime, a.realtime);
});

test('a 2x clip’s linked sound uses the real-time export, like the clip’s own did', () => {
  const old = { duration: 20, audioTracks: [], layers: [], layerVis: {}, clips: [clip('c1', { speed: 2, volume: 1, duration: 4 })] };
  const now = { duration: 20, audioTracks: [], layers: [], layerVis: {}, clips: [clip('c1', { speed: 2, volume: 0, duration: 4 })] };
  linkClipAudio(now, 'c1', mk);
  assert.match(plan(old).realtime, /sped-up/);
  assert.equal(plan(now).realtime, plan(old).realtime);
  assert.deepEqual(plan(now).items, plan(old).items);
  assert.equal(plan(now).items[0].rate, 2);
});

// ---- golden: projects without links come out as they did before this change
test('golden: audioPlan of a project with no linkId is what it was', () => {
  const p = { duration: 20, song: { mediaId: 's', offset: 30, volume: 0.9, fadeIn: 0, fadeOut: 2 },
    audioTracks: [{ id: 'a1', mediaId: 'fx', start: 3, duration: 2, in: 1, volume: 1 }],
    clips: [{ id: 'c1', kind: 'video', mediaId: 'v1', in: 10, duration: 5, volume: 0.5 }, { id: 'c2', kind: 'image', mediaId: 'i1', in: 0, duration: 5 }, { id: 'c3', kind: 'video', mediaId: 'v2', in: 2, duration: 10, volume: 1, speed: 2 }],
    layers: [{ id: 'L', type: 'video', visible: true, clips: [{ id: 'o1', kind: 'video', mediaId: 'v3', in: 1, start: 4, duration: 3, volume: 0.7 }] }], layerVis: {} };
  const golden = '{"items":[{"mediaId":"s","at":0,"offset":30,"dur":20,"rate":1,"points":[[0,0.9],[18,0.9],[20,0]]},{"mediaId":"fx","at":3,"offset":1,"dur":2,"rate":1,"points":[[3,1],[5,1]]},{"mediaId":"v1","at":0,"offset":10,"dur":5,"rate":1,"points":[[0,0],[0.05,0.5],[4.95,0.5],[5,0]]},{"mediaId":"v2","at":10,"offset":2,"dur":10,"rate":2,"points":[[10,0],[10.05,1],[19.95,1],[20,0]]},{"mediaId":"v3","at":4,"offset":1,"dur":3,"rate":1,"points":[[4,0],[4.05,0.7],[6.95,0.7],[7,0]]}],"realtime":"a sped-up or slowed clip has its sound on"}';
  assert.equal(JSON.stringify(audioPlan(p, 0, 20)), golden);
});

test('golden: normalizeProject of a project with an audio block is byte-identical to before', () => {
  const np = newProject();
  np.audioTracks.push({ id: 'a', mediaId: 'm', start: 1, in: 0, duration: 2, volume: 0.8, fadeIn: 0, fadeOut: 0.3 });
  np.id = 'fixed';
  delete np.linkAudioSong; // an old save has no such field
  np.createdAt = 1;
  np.updatedAt = 1;
  const out = JSON.stringify(normalizeProject(JSON.parse(JSON.stringify(np))));
  assert.equal(createHash('sha256').update(out).digest('hex'), '389901c290083d15e4c1a22936ef21943421bcbc78709acc6d1319fad1a2c708');
  assert.ok(!out.includes('linkId') && !out.includes('speed'));
});

test('layout of the main track is unchanged by links (they carry no length)', () => {
  const d = linked();
  assert.deepEqual(layoutClips(d.clips).map((l) => [l.start, l.end]), [[0, 5], [5, 9]]);
});

test('"also when the edit has a song" is on for a new project and absent from an old save', () => {
  assert.equal(newProject().linkAudioSong, true);
  const old = normalizeProject({ name: 'old', clips: [] });
  assert.equal('linkAudioSong' in old, false);
  assert.equal(normalizeProject({ name: 'x', linkAudioSong: true }).linkAudioSong, true);
});

test('an explicit "also when the edit has a song: off" survives save and open; an old save stays without the field', () => {
  assert.equal(normalizeProject({ name: 'x', linkAudioSong: false }).linkAudioSong, false);
  assert.equal('linkAudioSong' in normalizeProject({ name: 'x', linkAudioSong: 'yes' }), false);
});

test('linkAllClips: every video clip with sound and no block gets one; silent, linked and non-video clips do not', () => {
  const d = { song: { mediaId: 's' }, audioTracks: [], layers: [{ id: 'L', type: 'video', clips: [{ id: 'o1', kind: 'video', mediaId: 'v2', start: 1, in: 0, duration: 3, volume: 0.6 }] }],
    clips: [{ id: 'c1', kind: 'video', mediaId: 'v1', in: 0, duration: 4, volume: 1 }, { id: 'c2', kind: 'video', mediaId: 'mute', in: 0, duration: 2, volume: 1 }, { id: 'c3', kind: 'image', mediaId: 'i', in: 0, duration: 2 }, { id: 'c4', kind: 'video', mediaId: 'gone', in: 0, duration: 2 }] };
  const recs = { v1: { kind: 'video' }, v2: { kind: 'video' }, mute: { kind: 'video', noAudio: true }, i: { kind: 'image' } };
  const recOf = (id) => recs[id];
  assert.equal(clipsLackingSound(d, recOf).length, 2);
  assert.equal(linkAllClips(d, recOf), 2, 'a song does not stop it: it is asked for');
  assert.equal(d.audioTracks.length, 2);
  assert.equal(d.clips[0].volume, 0);
  assert.equal(d.layers[0].clips[0].volume, 0);
  assert.equal(d.audioTracks.find((a) => a.mediaId === 'v2').volume, 0.6);
  assert.equal(linkAllClips(d, recOf), 0, 'a second run adds nothing');
});

test('a newly added video: clip silent at volume 0, its sound layer at 100%, and muting the layer row silences the export', () => {
  const d = newProject();
  d.clips = [clip('c1', { mediaId: 'v9', in: 0, duration: 4, volume: 0 })];
  d.song = { mediaId: 'song', offset: 0, volume: 1, fadeIn: 0, fadeOut: 0 }; // also next to a song
  const a = linkClipAudio(d, 'c1', mk);
  assert.equal(a.volume, 1, 'the sound layer is at 100%');
  assert.equal(d.clips[0].volume, 0, 'the video itself carries no sound');
  const heard = () => audioPlan(d, 0, 4).items.filter((i) => i.mediaId === 'v9');
  assert.equal(heard().length, 1);
  assert.ok(heard()[0].points.some((pt) => pt.v === 1 || pt.g === 1 || Object.values(pt).includes(1)), 'full volume reaches the export');
  d.layerVis = { 'linked:main': false }; // the row's mute button
  assert.equal(heard().length, 0, 'muted: nothing of it in the export');
  assert.equal(isSynced(d, a), true, 'locked to its clip by default');
});
