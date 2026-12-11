import test from 'node:test';
import assert from 'node:assert/strict';
import { songImportGroups } from '../js/songimport.js';

const lib = { mSong: 'Static Bloom.wav', mVox: 'SB Vox.wav', mKick: 'SB Kick.wav', mTab: 'static-bloom.gp', mVid: 'mv.mp4', mFoot: 'live.mp4', mPt: 'bass cam.mp4', mCover: 'cover.png', mMidi: 'static bloom drums.mid' };
const info = (id) => (lib[id] ? { id, name: lib[id], kind: 'x', duration: 5 } : null);
const full = {
  id: 'sb', title: 'Static Bloom', audioId: 'mSong', lyrics: 'a\nb',
  files: {
    tabs: [{ id: 't1', mediaId: 'mTab' }],
    stems: [{ id: 's1', mediaId: 'mVox', role: 'vocals', name: '' }, { id: 's2', mediaId: 'mKick', role: 'drums', name: 'Kick' }],
    footage: [{ id: 'f1', mediaId: 'mFoot', note: '' }],
    video: { mediaId: 'mVid', offset: 0 },
    playthroughs: [],
  },
};
const g = (groups, k) => groups.find((x) => x.key === k);

test('a song with everything lists every kind with its actions', () => {
  const groups = songImportGroups(full, { info, midis: [{ id: 'mMidi', name: lib.mMidi }], coverId: 'mCover', lyrics: { kind: 'timed' } });
  assert.deepEqual(groups.map((x) => x.key), ['audio', 'stems', 'lyrics', 'tabs', 'midi', 'cover', 'playthroughs', 'video', 'footage']);
  assert.deepEqual(g(groups, 'stems').items.map((i) => i.actions.map((a) => a.how)), [['audio', 'drums', 'viz'], ['audio', 'viz']]);
  assert.deepEqual(g(groups, 'lyrics').items.map((i) => i.lyrics), ['timed', 'text']);
  assert.equal(g(groups, 'audio').items[0].mediaId, 'mSong');
  assert.deepEqual(g(groups, 'video').items[0].actions.map((a) => a.how), ['layer', 'clip', 'overlay']);
  assert.equal(g(groups, 'cover').items[0].actions[0].how, 'cover');
  assert.equal(g(groups, 'midi').items[0].actions[0].how, 'midi');
});

test('a song with no files and no audio: every group is off and says why', () => {
  const groups = songImportGroups({ id: 'q', title: 'Quiet', audioId: null, lyrics: '' }, { info });
  assert.ok(groups.every((x) => !x.items.length && x.reason));
  assert.match(g(groups, 'stems').reason, /No stems/);
  assert.match(g(groups, 'audio').reason, /song file/);
});

test('files missing from the library are not offered; an instrumental has no lyrics', () => {
  const gone = { ...full, audioId: 'nope', lyrics: 'x', instrumental: true, files: { ...full.files, stems: [{ id: 's9', mediaId: 'zzz', role: 'bass', name: '' }] } };
  const groups = songImportGroups(gone, { info, lyrics: { kind: 'instrumental' } });
  assert.equal(g(groups, 'audio').items.length, 0);
  assert.equal(g(groups, 'stems').items.length, 0);
  assert.match(g(groups, 'lyrics').reason, /instrumental/);
});

test('no song: nothing to list', () => {
  assert.deepEqual(songImportGroups(null, { info }), []);
});
