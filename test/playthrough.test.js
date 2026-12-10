import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  fitMapping, normalizePairs, clipForPlaythrough, describeMapping, songAudioChoice, songAudioId, addPlaythroughs, addPair, removePlaythrough, setVideoAudio,
  normalizePlaythroughs, followSongSource, playthroughDefault, setDefaultPlaythrough, mappingOf,
  guessSection, normalizeSection, groupPlaythroughs, setPlaythroughSection, sectionOf, SECTIONS,
} from '../js/playthrough.js';
import { normalizeFiles, newFiles, songMediaIds, fileCounts, studioSongContext, studioSongFiles } from '../js/manager/files.js';

const near = (a, b, e = 1e-3) => assert.ok(Math.abs(a - b) < e, `${a} vs ${b}`);

test('no pairs: identity', () => {
  const m = fitMapping([]);
  assert.equal(m.kind, 'none');
  near(m.songToPt(12), 12);
});
test('one pair is an offset only', () => {
  const m = fitMapping([{ pt: 14.5, song: 12 }]);
  assert.equal(m.kind, 'offset');
  near(m.offset, 2.5);
  assert.equal(m.speed, 1);
  near(m.songToPt(0), 2.5);
  near(m.ptToSong(10), 7.5);
});
test('two pairs give offset and speed, and invert', () => {
  const m = fitMapping([{ pt: 3, song: 1 }, { pt: 203, song: 101 }]); // pt = 1 + 2*song... slope 2
  near(m.speed, 2);
  near(m.offset, 1);
  near(m.ptToSong(m.songToPt(37.25)), 37.25);
  const d = fitMapping([{ pt: 2, song: 0 }, { pt: 182.9, song: 180 }]); // runs 0.5% long
  near(d.speed, 1.005, 1e-4);
});
test('a wild speed is flagged and clamped', () => {
  const m = fitMapping([{ pt: 0, song: 0 }, { pt: 50, song: 1 }]);
  assert.equal(m.wild, true);
  assert.equal(m.speed, 2);
});
test('many pairs: least squares, worst error reported', () => {
  const m = fitMapping([{ pt: 1, song: 0 }, { pt: 11.1, song: 10 }, { pt: 21, song: 20 }]);
  near(m.speed, 1, 0.01);
  assert.ok(m.worst < 0.2);
});
test('piecewise follows every pair and continues the ends', () => {
  const m = fitMapping([{ pt: 1, song: 0 }, { pt: 11, song: 10 }, { pt: 31, song: 20 }], { piecewise: true });
  assert.equal(m.kind, 'piecewise');
  near(m.songToPt(5), 6);
  near(m.songToPt(15), 21);
  near(m.songToPt(25), 41); // last stretch continues
  near(m.songToPt(-2), -1);
  near(m.ptToSong(21), 15);
  near(m.ptToSong(m.songToPt(3.3)), 3.3);
});
test('pairs closer than 5 ms count once; bad pairs dropped; ordered', () => {
  assert.equal(normalizePairs([{ pt: 'x', song: 1 }, null]).length, 0);
  const m = fitMapping([{ pt: 5, song: 10 }, { pt: 5.001, song: 10.002 }]);
  assert.equal(m.kind, 'offset');
  assert.deepEqual(normalizePairs([{ pt: 2, song: 9 }, { pt: 1, song: 3 }]).map((p) => p.song), [3, 9]);
});
test('clipForPlaythrough: start, speed and a playthrough that starts later', () => {
  const m = fitMapping([{ pt: 12, song: 10 }]); // pt = song + 2
  assert.deepEqual(clipForPlaythrough(m, 30), { in: 32, speed: 1, start: 0 });
  const early = fitMapping([{ pt: 1, song: 5 }]); // pt = song - 4
  assert.deepEqual(clipForPlaythrough(early, 2), { in: 0, speed: 1, start: 2 });
  const fast = fitMapping([{ pt: 0, song: 0 }, { pt: 101, song: 100 }]);
  near(clipForPlaythrough(fast, 50).speed, 1.01, 1e-4);
  assert.deepEqual(clipForPlaythrough(null, 7), { in: 7, speed: 1, start: 0 });
  assert.match(describeMapping(m), /2\.00 s into the playthrough/);
});

const song = (files = {}, audioId = null) => ({ audioId, files: { ...newFiles(), ...files } });

test('the song file is the sound unless the playthrough option is on', () => {
  const s = song({}, 'm_file');
  addPlaythroughs(s, [{ id: 'm_vid' }]);
  assert.equal(songAudioChoice(s).source, 'file');
  assert.equal(songAudioId(s), 'm_file');
  setVideoAudio(s, true);
  const c = songAudioChoice(s);
  assert.equal(c.source, 'playthrough');
  assert.equal(c.mediaId, 'm_vid'); // never both: one id is the song
  assert.equal(songAudioId(s, () => false), 'm_file'); // playthrough file missing: back to the song file
});
test('a song with no audio file works from a playthrough', () => {
  const s = song();
  assert.equal(songAudioChoice(s).source, 'none');
  addPlaythroughs(s, [{ id: 'm_a' }, { id: 'm_b' }]);
  assert.equal(songAudioId(s), null);
  setVideoAudio(s, true);
  assert.equal(songAudioId(s), 'm_a');
  setDefaultPlaythrough(s, s.files.playthroughs[1].id);
  assert.equal(songAudioId(s), 'm_b');
  removePlaythrough(s, s.files.playthroughs[1].id);
  assert.equal(playthroughDefault(s).mediaId, 'm_a');
  removePlaythrough(s, s.files.playthroughs[0].id);
  assert.equal(s.files.videoAudio, undefined);
  assert.equal(songAudioChoice(s).source, 'none');
});
test('the option needs a playthrough', () => {
  const s = song({}, 'm_f');
  assert.equal(setVideoAudio(s, true), false);
});
test('the edit follows only between the song file and the playthroughs', () => {
  const s = song({}, 'm_file');
  addPlaythroughs(s, [{ id: 'm_vid' }]);
  setVideoAudio(s, true);
  const c = songAudioChoice(s);
  assert.equal(followSongSource({ mediaId: 'm_file' }, s, c), 'm_vid');
  assert.equal(followSongSource({ mediaId: 'm_vid' }, s, c), null);
  assert.equal(followSongSource({ mediaId: 'm_other' }, s, c), null);
});
test('pairs add in order and survive a save', () => {
  const s = song();
  addPlaythroughs(s, [{ id: 'm_v' }]);
  const id = s.files.playthroughs[0].id;
  addPair(s, id, 20, 10);
  addPair(s, id, 5, 3);
  assert.deepEqual(s.files.playthroughs[0].pairs.map((p) => p.song), [3, 10]);
  s.files.playthroughs[0].mode = 'piecewise';
  const back = normalizeFiles(JSON.parse(JSON.stringify(s.files)));
  assert.equal(back.playthroughs[0].pairs.length, 2);
  assert.equal(back.playthroughs[0].mode, 'piecewise');
  assert.equal(mappingOf(back.playthroughs[0]).kind, 'piecewise');
});
test('old saves have no playthroughs and nothing changes', () => {
  const f = normalizeFiles({ tabs: [], stems: [], video: null, footage: [] });
  assert.deepEqual(f.playthroughs, []);
  assert.equal(f.videoAudio, undefined);
  assert.equal(normalizeFiles({ videoAudio: true }).videoAudio, undefined);
  assert.equal(normalizePlaythroughs([{ nope: 1 }]).length, 0);
  assert.equal(fileCounts({ files: { tabs: [], stems: [], video: null, footage: [] } }).total, 0);
});
test('backups and relink see the playthrough files', () => {
  const s = song({}, 'm_file');
  addPlaythroughs(s, [{ id: 'm_vid' }]);
  assert.ok(songMediaIds(s).includes('m_vid'));
  assert.equal(fileCounts(s).playthroughs, 1);
});
test('the studio lists the song with the sound it plays', () => {
  const s = { id: 'a', title: 'A', audioId: null, ...song() };
  addPlaythroughs(s, [{ id: 'm_vid' }]);
  setVideoAudio(s, true);
  const info = (id) => (id === 'm_vid' ? { id, name: 'v.mp4' } : null);
  const ctx = studioSongContext({ songs: [s] }, { songId: 'a', info });
  assert.deepEqual(ctx.songs, [{ id: 'a', title: 'A', mediaId: 'm_vid' }]);
});

test('a section is guessed from words, bass before guitar, else Other', () => {
  assert.equal(guessSection('Take 2 drum cam'), 'Drums');
  assert.equal(guessSection('Bass guitar take'), 'Bass');
  assert.equal(guessSection('GTR solo'), 'Guitar');
  assert.equal(guessSection('lead vox'), 'Vocals');
  assert.equal(guessSection('Piano'), 'Keys');
  assert.equal(guessSection('full band live'), 'Full band');
  assert.equal(guessSection('bassoon'), 'Other');
  assert.equal(guessSection(''), 'Other');
});
test('section names: built-in ones keep their spelling, your own are trimmed and capped', () => {
  assert.equal(normalizeSection('  full   BAND '), 'Full band');
  assert.equal(normalizeSection('Percussion'), 'Percussion');
  assert.equal(normalizeSection('x'.repeat(50)).length, 30);
  assert.equal(normalizeSection(7), '');
});
test('new playthroughs go to the chosen section, else where the file name points, else Other', () => {
  const s = song();
  addPlaythroughs(s, [{ id: 'm_1', name: 'a.mp4' }], 'Vocals');
  addPlaythroughs(s, [{ id: 'm_2', name: 'Bass take.mp4' }, { id: 'm_3', name: 'clip.mp4' }]);
  assert.deepEqual(s.files.playthroughs.map((x) => x.section), ['Vocals', 'Bass', 'Other']);
  assert.equal(playthroughDefault(s).mediaId, 'm_1'); // the first added stays the default
});
test('grouping: built-in order, then your own; empty sections left out; list order kept inside', () => {
  const s = song();
  addPlaythroughs(s, [{ id: 'm_1', name: 'x' }], 'Zines');
  addPlaythroughs(s, [{ id: 'm_2', name: 'x' }, { id: 'm_3', name: 'x' }], 'Guitar');
  addPlaythroughs(s, [{ id: 'm_4', name: 'x' }], 'Drums');
  const g = groupPlaythroughs(s.files.playthroughs);
  assert.deepEqual(g.map((x) => x.section), ['Drums', 'Guitar', 'Zines']);
  assert.deepEqual(g[1].items.map((x) => x.mediaId), ['m_2', 'm_3']);
  assert.ok(SECTIONS.includes('Other'));
});
test('moving to another section changes only the section; the default and sync stay', () => {
  const s = song();
  addPlaythroughs(s, [{ id: 'm_1', name: 'x' }, { id: 'm_2', name: 'y' }], 'Guitar');
  const [a, b] = s.files.playthroughs;
  addPair(s, a.id, 12, 10);
  assert.equal(setPlaythroughSection(s, a.id, 'bass'), true);
  assert.equal(setPlaythroughSection(s, a.id, 'Bass'), false);
  assert.equal(a.section, 'Bass');
  assert.equal(a.pairs.length, 1);
  assert.equal(playthroughDefault(s).id, a.id);
  assert.equal(setPlaythroughSection(s, b.id, ''), true); // empty = Other
  assert.equal(b.section, 'Other');
  assert.equal(setPlaythroughSection(s, 'nope', 'Drums'), false);
});
test('old saves with no section open in a section guessed from the label; nothing is lost', () => {
  const old = [
    { id: 'p1', mediaId: 'm1', label: 'Drum cam take 3', pairs: [{ pt: 2, song: 1 }], mode: 'piecewise' },
    { id: 'p2', mediaId: 'm2', label: 'Lead vocals' },
    { id: 'p3', mediaId: 'm3', label: '' },
    { id: 'p4', mediaId: 'm4', label: 'Bass', section: 'keys' },
  ];
  const n = normalizePlaythroughs(old);
  assert.deepEqual(n.map((x) => x.section), ['Drums', 'Vocals', 'Other', 'Keys']);
  assert.equal(n[0].label, 'Drum cam take 3');
  assert.equal(n[0].pairs.length, 1);
  assert.equal(n[0].mode, 'piecewise');
  assert.deepEqual(normalizePlaythroughs(n), n); // stable on a second pass
  assert.equal(sectionOf({ label: 'guitar riff' }), 'Guitar');
});
test('the section survives a backup and restore, and the default and sound option stay', () => {
  const s = song({}, 'm_file');
  addPlaythroughs(s, [{ id: 'm_1', name: 'x' }, { id: 'm_2', name: 'y' }], 'Drums');
  setPlaythroughSection(s, s.files.playthroughs[1].id, 'Percussion Extra');
  setDefaultPlaythrough(s, s.files.playthroughs[1].id);
  setVideoAudio(s, true);
  const back = normalizeFiles(JSON.parse(JSON.stringify(s.files)));
  assert.deepEqual(back.playthroughs.map((x) => x.section), ['Drums', 'Percussion Extra']);
  assert.equal(back.playthroughDefault, s.files.playthroughs[1].id);
  assert.equal(back.videoAudio, true);
});
test('the studio list is grouped by section and says which', () => {
  const s = { id: 'a', title: 'A', audioId: null, ...song() };
  addPlaythroughs(s, [{ id: 'm_1', name: 'x' }], 'Vocals');
  addPlaythroughs(s, [{ id: 'm_2', name: 'y' }], 'Drums');
  const info = (id) => ({ id, name: `${id}.mp4` });
  const ctx = studioSongFiles([s], info);
  assert.deepEqual(ctx[0].playthroughs.map((x) => [x.id, x.section]), [['m_2', 'Drums'], ['m_1', 'Vocals']]);
});
