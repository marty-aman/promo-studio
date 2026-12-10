import test from 'node:test';
import assert from 'node:assert/strict';
import { songChoices, isEmptyEdit, removeSoundtrack, showSoundtrack, soundtrackHidden, soundtrackIs, songState, linkSong } from '../js/songlink.js';
import { newProject, normalizeProject } from '../js/state.js';
import { audioPlan } from '../js/exportplan.js';
import { layoutClips } from '../js/core.js';
import { parseProjectFile, makeProjectFile } from '../js/projectfile.js';

const songs = [
  { id: 'b', title: 'Undertow', audioId: 'mB' },
  { id: 'a', title: 'Static Bloom', audioId: null },
];

test('every song is listed, with or without a song file', () => {
  assert.deepEqual(songChoices(songs), [{ id: 'a', title: 'Static Bloom', hasAudio: false }, { id: 'b', title: 'Undertow', hasAudio: true }]);
});

test('a new edit is empty; anything on it is not', () => {
  const p = newProject();
  assert.ok(isEmptyEdit(p));
  for (const f of [(d) => (d.song = { mediaId: 'x', offset: 0 }), (d) => d.clips.push({ id: 'c' }), (d) => d.lyrics.push({ id: 'l' }), (d) => d.audioTracks.push({ id: 'a' })]) {
    const q = newProject();
    f(q);
    assert.ok(!isEmptyEdit(q));
  }
});

test('removing a plain soundtrack takes it off; one the times depend on is hidden, never shifted', () => {
  const d = newProject();
  d.song = { mediaId: 'x', offset: 0, volume: 1 };
  d.lyrics = [{ id: 'l', start: 5, end: 7, text: 'hi' }];
  assert.equal(removeSoundtrack(d), 'removed');
  assert.equal(d.song, null);
  assert.equal(d.lyrics[0].start, 5);

  const e = newProject();
  e.song = { mediaId: 'x', offset: 40, volume: 1 };
  e.lyrics = [{ id: 'l', start: 45, end: 47, text: 'hi' }];
  assert.equal(removeSoundtrack(e), 'hidden');
  assert.equal(e.song.offset, 40); // still the clock
  assert.ok(soundtrackHidden(e));
  assert.ok(!soundtrackIs(e, 'x'));
  assert.equal(e.lyrics[0].start, 45);
  assert.equal(audioPlan(e, () => null).items.filter((i) => i.mediaId === 'x').length, 0, 'a hidden soundtrack is not mixed');
  showSoundtrack(e);
  assert.ok(soundtrackIs(e, 'x'));
  assert.equal(removeSoundtrack(newProject()), '');
});

test('which song the control shows', () => {
  const p = newProject();
  assert.equal(songState(p, songs).kind, 'none');
  linkSong(p, 'a');
  assert.deepEqual([songState(p, songs).kind, songState(p, songs).song.id], ['linked', 'a']);
  const q = newProject();
  q.song = { mediaId: 'mB', offset: 0 };
  const byFile = (list, id) => list.find((s) => s.audioId === id) || null;
  assert.equal(songState(q, songs, byFile).kind, 'file');
  linkSong(q, ''); // "No song": the soundtrack file no longer brings one back
  assert.equal(songState(q, songs, byFile).kind, 'own');
  assert.equal(songState(newProject(), songs, byFile).kind, 'none');
});

test('an edit with no song lays out, mixes and saves', () => {
  const p = newProject();
  p.clips = [{ id: 'c1', mediaId: 'v', kind: 'video', in: 0, duration: 3, speed: 1, volume: 0 }];
  assert.equal(layoutClips(p.clips).length, 1);
  assert.ok(Array.isArray(audioPlan(p, () => null).items));
  const back = parseProjectFile(makeProjectFile(p)).project;
  assert.equal(back.song, null);
  assert.equal(back.managerSongId || '', '');
  linkSong(p, 'a');
  linkSong(p, '');
  const again = normalizeProject(parseProjectFile(makeProjectFile(p)).project);
  assert.equal(again.songLinkOff, true);
});
