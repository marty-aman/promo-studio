import test from 'node:test';
import assert from 'node:assert/strict';
import { newSong, normalizeManager } from '../js/manager/model.js';
import { workspaceFrom, workspaceBackup, parseWorkspaceBackup, backupProjects, mergeView } from '../js/manager/artists.js';
import { newManager } from '../js/manager/model.js';
import { readProjects, makeLibraryFile, parseLibraryFile } from '../js/projectlib.js';
import { newProject } from '../js/state.js';
import {
  normalizeShort, normalizeCompleted, addShorts, updateShort, removeShort, shortsOf, cleanLink, normalizeFlag, markedCompleted, unmarked, projectsOf, projectSongId, completedCounts, countText, formatText, SHORT_PLATFORMS,
} from '../js/manager/completed.js';

const entry = (id, name, extra = {}) => ({ id, kind: 'video', name, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-02T00:00:00.000Z', thumb: '', info: { length: 12, song: '', what: '', aspect: '9:16' }, data: { ...newProject(), name }, ...extra });

test('a short is cleaned: title falls back to the file name, bad platforms and non-web links are dropped', () => {
  const s = normalizeShort({ name: 'verse-cut.mp4', platforms: ['TikTok', 'Nope', 'TikTok', 'Reels'], link: 'javascript:alert(1)', bytes: -4, thumb: 'http://x', notes: 5 });
  assert.equal(s.title, 'verse-cut');
  assert.deepEqual(s.platforms, ['TikTok', 'Reels']);
  assert.equal(s.link, '', 'only http(s) links are kept');
  assert.equal(s.bytes, 0);
  assert.equal(s.thumb, '');
  assert.equal(s.notes, '');
  assert.ok(s.id && s.at);
  assert.equal(normalizeShort(null), null);
  assert.equal(cleanLink(' https://tiktok.com/@a/video/1 '), 'https://tiktok.com/@a/video/1');
  assert.ok(SHORT_PLATFORMS.includes('Canvas'));
});

test('adding, editing and removing shorts on a song', () => {
  const song = newSong('Static Bloom');
  assert.deepEqual(shortsOf(song), []);
  const [a] = addShorts(song, [{ title: 'Chorus short', mediaId: 'm_abc123', seconds: 14.2, format: formatText({ aspect: '9:16', w: 1080, h: 1920, ext: 'mp4' }) }]);
  addShorts(song, [{ title: 'Second' }]);
  assert.deepEqual(shortsOf(song).map((x) => x.title), ['Second', 'Chorus short'], 'newest first');
  assert.equal(a.format, '9:16 · 1080×1920 · mp4');
  updateShort(song, a.id, { title: 'Chorus v2', platforms: ['Shorts'], link: 'https://youtu.be/abc' });
  const got = shortsOf(song).find((x) => x.id === a.id);
  assert.equal(got.title, 'Chorus v2');
  assert.equal(got.mediaId, 'm_abc123', 'an edit keeps the file');
  assert.equal(updateShort(song, 'nope', { title: 'x' }), null);
  assert.ok(removeShort(song, a.id));
  assert.ok(!removeShort(song, a.id));
  assert.equal(shortsOf(song).length, 1);
});

test('older songs open unchanged and get an empty Completed area; a damaged one is repaired', () => {
  const m = normalizeManager({ songs: [{ id: 's1', title: 'Old' }, { id: 's2', title: 'New', completed: { shorts: [{ title: 'ok', id: 'a' }, null, 7, { id: 'a', title: 'dup' }] } }, { id: 's3', title: 'Bad', completed: 'x' }] });
  assert.deepEqual(m.songs[0].completed, { shorts: [] });
  assert.deepEqual(m.songs[1].completed.shorts.map((s) => s.title), ['ok'], 'broken and repeated entries are dropped');
  assert.deepEqual(m.songs[2].completed, { shorts: [] });
  assert.equal(m.songs[0].title, 'Old');
  assert.deepEqual(normalizeCompleted(normalizeCompleted({ shorts: [{ title: 'x', id: 'q' }] })), normalizeCompleted({ shorts: [{ title: 'x', id: 'q' }] }), 'normalising twice changes nothing');
});

test('a completed project is one flag on the Projects entry, not a copy', () => {
  const e = entry('prj_1', 'Chorus edit');
  const done = markedCompleted(e, 's1', '2026-12-05T10:00:00.000Z');
  assert.deepEqual(done.completed, { songId: 's1', at: '2026-12-05T10:00:00.000Z' });
  assert.equal(e.completed, undefined, 'the original entry is not changed');
  assert.equal(done.data, e.data, 'the project data is shared, not copied');
  assert.deepEqual(unmarked(done), e);
  const list = [done, entry('prj_2', 'Other', { completed: { songId: 's2', at: '2026-12-01T00:00:00.000Z' } }), entry('prj_3', 'Plain'), markedCompleted(entry('prj_4', 'Newer'), 's1', '2026-12-07T10:00:00.000Z')];
  assert.deepEqual(projectsOf(list, 's1').map((x) => x.id), ['prj_4', 'prj_1'], 'latest first');
  assert.equal(projectsOf(list, 'zzz').length, 0);
  assert.equal(normalizeFlag({ songId: '' }), null);
  assert.equal(normalizeFlag('x'), null);
});

test('the project knows its own song only when that song exists', () => {
  const songs = [{ id: 's1' }];
  assert.equal(projectSongId({ managerSongId: 's1' }, songs), 's1');
  assert.equal(projectSongId({ managerSongId: 'gone' }, songs), '');
  assert.equal(projectSongId({}, songs), '');
});

test('counts for the tab and the header', () => {
  const song = newSong('A');
  song.id = 's1';
  addShorts(song, [{ title: 'one' }, { title: 'two' }]);
  const c = completedCounts(song, [markedCompleted(entry('p', 'P'), 's1')]);
  assert.deepEqual(c, { shorts: 2, projects: 1, total: 3 });
  assert.equal(countText(c), '2 shorts · 1 project');
  assert.equal(countText({ shorts: 0, projects: 0, total: 0 }), 'None yet');
  assert.equal(countText({ shorts: 1, projects: 0, total: 1 }), '1 short');
});

test('shorts and the project flag survive a Manager backup and restore', () => {
  const m = newManager();
  const song = newSong('Static Bloom');
  song.id = 's1';
  addShorts(song, [{ title: 'Chorus', mediaId: 'm_abc123', platforms: ['TikTok'], link: 'https://tiktok.com/x', notes: 'posted at 6pm', seconds: 12 }]);
  m.songs.push(song);
  const ws = mergeView(workspaceFrom(newManager()), m);
  const projects = { video: [markedCompleted(entry('prj_1', 'Chorus edit'), 's1', '2026-12-05T10:00:00.000Z'), entry('prj_2', 'Plain')], photo: [] };
  const text = workspaceBackup(ws, { m_abc123: ['chorus.mp4', '', 'video'] }, { projects });
  const back = parseWorkspaceBackup(text);
  assert.deepEqual(back.artists[0].songs[0].completed, song.completed);
  assert.deepEqual(shortsOf(back.artists[0].songs[0])[0].platforms, ['TikTok']);
  const got = readProjects(backupProjects(text));
  assert.deepEqual(got.video.map((e) => e.completed || null), [{ songId: 's1', at: '2026-12-05T10:00:00.000Z' }, null], 'the flag comes back, a plain project stays plain');
  assert.ok(text.includes('m_abc123'), 'the file name list names the short’s media');
});

test('a projects file leaves the flag out (the song may not exist where it is opened)', () => {
  const done = markedCompleted(entry('prj_1', 'Chorus edit'), 's1');
  const file = makeLibraryFile({ video: [done] });
  assert.ok(!file.includes('"completed"'));
  assert.equal(parseLibraryFile(file).video[0].completed, undefined);
});
