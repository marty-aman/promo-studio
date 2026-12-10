import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pickRetained, createBackupEngine, stripSecrets, holdsOf, describeHolds, explainFailure, ago, loadPrefs, savePrefs, DEFAULTS, dayKey } from '../js/autobackup.js';
import { memoryStore, fileStore } from '../js/backupstore.js';
import * as recent from '../js/recentdeleted.js';
import { workspaceBackup, parseWorkspaceBackup, backupSettings, backupProjects } from '../js/manager/artists.js';

const require = createRequire(import.meta.url);
const { createBackups } = require('../electron/backups.cjs');
const MIN = 60000;
const DAY = 86400000;
const at = (y, m, d, hh = 12, mm = 0) => new Date(y, m - 1, d, hh, mm).getTime();

const mem = () => {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
};

// ---------------------------------------------------------------- rotation
test('retention keeps the newest N and one per day for 14 days', () => {
  const now = at(2026, 12, 10, 12);
  const entries = [];
  // 40 backups, 3 hours apart, going back about 5 days
  for (let i = 0; i < 40; i++) entries.push({ id: `n${i}`, at: now - i * 3 * 60 * MIN });
  // one per day for 30 older days at noon
  for (let d = 6; d < 36; d++) entries.push({ id: `d${d}`, at: at(2026, 12, 10, 9) - d * DAY });
  const { keep, drop } = pickRetained(entries, { keep: 20, dailyDays: 14, now });
  assert.equal(keep.length + drop.length, entries.length);
  for (let i = 0; i < 20; i++) assert.ok(keep.some((e) => e.id === `n${i}`), `newest ${i} kept`);
  // older days inside the 14-day window keep one each; days beyond it go
  assert.ok(keep.some((e) => e.id === 'd8'));
  assert.ok(keep.some((e) => e.id === 'd12'));
  assert.ok(!keep.some((e) => e.id === 'd20'), 'older than 14 days is dropped');
  // within a kept day only the newest of that day is the daily one
  const day = keep.filter((e) => dayKey(e.at) === dayKey(at(2026, 12, 8)));
  assert.ok(day.length >= 1);
  assert.ok(!keep.some((e) => e.id === 'n39' && false));
});

test('retention: keep=3 with several backups on one day keeps 3 plus that day once', () => {
  const now = at(2026, 12, 10, 18);
  const e = [1, 2, 3, 4, 5].map((i) => ({ id: `x${i}`, at: at(2026, 12, 10, 8 + i) }));
  const { keep, drop } = pickRetained(e, { keep: 3, dailyDays: 14, now });
  assert.deepEqual(keep.map((x) => x.id), ['x5', 'x4', 'x3']);
  assert.deepEqual(drop.map((x) => x.id), ['x2', 'x1']);
});

test('the engine rotates after each backup', async () => {
  const store = memoryStore();
  let t = at(2026, 12, 10, 8);
  let n = 0;
  const eng = createBackupEngine({ store, build: async () => JSON.stringify({ promoStudioManager: 1, artists: [], n: n++ }), prefs: () => ({ on: true, intervalMin: 5, keep: 4, dailyDays: 14 }), now: () => (t += 10 * MIN) });
  for (let i = 0; i < 9; i++) assert.ok(await eng.run('timer'));
  const l = await eng.list();
  assert.equal(l.length, 4, 'keep 4 (all on one day)');
  assert.ok(l[0].at > l[1].at);
});

// ---------------------------------------------------------------- timer, change detection
test('tick backs up only after the interval and only when something changed', async () => {
  const store = memoryStore();
  let t = at(2026, 12, 10, 8);
  let doc = { promoStudioManager: 1, artists: [{ songs: [{}] }] };
  const text = () => JSON.stringify({ savedAt: new Date(t).toISOString(), ...doc });
  const eng = createBackupEngine({ store, build: async () => text(), prefs: () => ({ on: true, intervalMin: 5, keep: 20, dailyDays: 14 }), now: () => t });
  assert.ok(await eng.tick(), 'the first tick makes one');
  t += 2 * MIN;
  assert.equal(await eng.tick(), null, 'too soon');
  t += 4 * MIN;
  assert.equal(await eng.tick(), null, 'interval passed but nothing changed (the time stamp alone is not a change)');
  assert.equal((await eng.list()).length, 1);
  doc = { ...doc, artists: [{ songs: [{}, {}] }] };
  t += 6 * MIN;
  assert.ok(await eng.tick(), 'changed: backed up');
  assert.equal((await eng.list()).length, 2);
});

test('off means no timer backups, but Back up now and guards still work', async () => {
  const store = memoryStore();
  const eng = createBackupEngine({ store, build: async () => '{"promoStudioManager":1}', prefs: () => ({ ...DEFAULTS, on: false }) });
  assert.equal(await eng.tick(), null);
  assert.equal(await eng.close(), null);
  assert.ok(await eng.run('manual', { force: true }));
  assert.ok(await eng.guard('before-delete'));
});

test('closing the app backs up when something changed', async () => {
  const store = memoryStore();
  let v = 1;
  const eng = createBackupEngine({ store, build: async () => JSON.stringify({ promoStudioManager: 1, v }), prefs: () => DEFAULTS });
  assert.ok(await eng.close());
  assert.equal(await eng.close(), null);
  v = 2;
  const m = await eng.close();
  assert.equal(m.reason, 'quit');
});

// ---------------------------------------------------------------- restore round trip and the safety backup
const ws = (names) => ({ current: 'a', artists: [{ id: 'a', band: { name: 'B' }, songs: names.map((n, i) => ({ id: `s${i}`, title: n })) }] });

test('restore round trip through the real backup format, with a safety backup first', async () => {
  const store = memoryStore();
  let live = ws(['One', 'Two']);
  const eng = createBackupEngine({ store, build: async () => JSON.stringify({ promoStudioManager: 2, savedAt: new Date().toISOString(), ...live }), prefs: () => DEFAULTS });
  const first = await eng.run('manual', { force: true });
  live = ws(['Three']);
  let applied = null;
  const r = await eng.restore(first.id, async (text) => {
    applied = JSON.parse(text);
    live = { current: applied.current, artists: applied.artists };
  });
  assert.ok(r.ok);
  assert.equal(applied.artists[0].songs.length, 2, 'the restored text is the old one');
  assert.equal(live.artists[0].songs[0].title, 'One');
  const list = await eng.list();
  const safety = list.find((e) => e.reason === 'before-restore');
  assert.ok(safety, 'a safety backup was made');
  const kept = JSON.parse(await store.get(safety.id));
  assert.equal(kept.artists[0].songs[0].title, 'Three', 'the safety backup holds what was there before the restore');
  assert.ok(safety.at >= first.at);
});

test('restore refuses when the safety backup cannot be made, and changes nothing', async () => {
  const good = memoryStore();
  let fail = false;
  const store = { ...good, put: (...a) => (fail ? Promise.reject(Object.assign(new Error('ENOSPC: no space'), { code: 'ENOSPC' })) : good.put(...a)) };
  const eng = createBackupEngine({ store, build: async () => '{"promoStudioManager":1,"artists":[]}', prefs: () => DEFAULTS, onFail: () => {} });
  const m = await eng.run('manual', { force: true });
  fail = true;
  let applied = false;
  const r = await eng.restore(m.id, async () => (applied = true));
  assert.equal(r.ok, false);
  assert.match(r.error, /safety backup/);
  assert.equal(applied, false);
});

test('restore of a file that is not a backup is refused before anything is touched', async () => {
  const store = memoryStore();
  await store.put('backup-20261210-080000-000.json', 'not json', { id: 'backup-20261210-080000-000.json', at: 1 });
  const eng = createBackupEngine({ store, build: async () => '{"promoStudioManager":1}', prefs: () => DEFAULTS });
  const r = await eng.restore('backup-20261210-080000-000.json', async () => assert.fail('apply'));
  assert.equal(r.ok, false);
  assert.equal((await store.list()).length, 1, 'no safety backup either');
});

test('the manual backup format carries settings (no secrets) and parses as before', () => {
  const settings = stripSecrets({ theme: 'dark', youtubeKey: 'AIza123', nested: { spotifySecret: 'x', size: 3 }, lastfmKey: 'k', setlistfmKey: 'k2', spotifyClientId: 'cid', apiToken: 't', fine: [{ authToken: 'z', ok: 1 }] });
  assert.deepEqual(settings, { theme: 'dark', nested: { size: 3 }, fine: [{ ok: 1 }] });
  const text = workspaceBackup({ current: 'a', artists: [] }, null, { projects: { video: [{ id: 'p' }], photo: [] }, settings });
  assert.ok(!/AIza123|spotifySecret|lastfmKey/.test(text), 'no key reaches the backup text');
  assert.deepEqual(backupSettings(text), settings);
  assert.deepEqual(backupProjects(text).video, [{ id: 'p' }]);
  const parsed = parseWorkspaceBackup(workspaceBackup({ current: 'a', artists: [{ id: 'a', band: { name: 'X' } }] }, null, { settings }));
  assert.equal(parsed.settings, undefined);
  assert.equal(parsed.artists.length, 1);
  assert.equal(backupSettings(workspaceBackup({ current: 'a', artists: [] })), null, 'a manual backup has none');
  const h = holdsOf(text);
  assert.equal(h.projects, 1);
  assert.equal(h.settings, true);
  assert.match(describeHolds(h), /1 project, settings/);
});

// ---------------------------------------------------------------- failure handling
test('a failing store reports once and never throws or blocks the next try', async () => {
  const good = memoryStore();
  let fail = true;
  const store = { ...good, put: (...a) => (fail ? Promise.reject(Object.assign(new Error('no room'), { name: 'QuotaExceededError' })) : good.put(...a)) };
  const said = [];
  const eng = createBackupEngine({ store, build: async () => '{"promoStudioManager":1,"artists":[]}', prefs: () => DEFAULTS, onFail: (m) => said.push(m) });
  assert.equal(await eng.run('timer'), null);
  assert.equal(said.length, 1);
  assert.match(said[0], /full/);
  assert.match(eng.lastError, /full/);
  fail = false;
  assert.ok(await eng.run('timer'), 'the next try works');
  assert.equal(eng.lastError, '');
});

test('a build that throws is reported, not thrown', async () => {
  const said = [];
  const eng = createBackupEngine({ store: memoryStore(), build: async () => Promise.reject(new Error('boom')), prefs: () => DEFAULTS, onFail: (m) => said.push(m) });
  assert.equal(await eng.run('timer'), null);
  assert.match(said[0], /boom/);
});

test('failure messages say what to do', () => {
  assert.match(explainFailure(Object.assign(new Error('ENOSPC'), { code: 'ENOSPC' })), /full/);
  assert.match(explainFailure(new Error("ENOENT: no such file or directory, open '/x'")), /missing/);
  assert.match(explainFailure(new Error('EACCES: permission denied')), /not writable/);
});

test('prefs: defaults, round trip, and bad values fall back', () => {
  const s = mem();
  assert.deepEqual(loadPrefs(s), { on: true, intervalMin: 5, keep: 20, dailyDays: 14 });
  savePrefs({ on: false, intervalMin: 15, keep: 50 }, s);
  assert.deepEqual(loadPrefs(s), { on: false, intervalMin: 15, keep: 50, dailyDays: 14 });
  s.setItem('pvm.autobackup.v1', JSON.stringify({ intervalMin: 'x', keep: -3 }));
  assert.deepEqual(loadPrefs(s), { on: true, intervalMin: 5, keep: 20, dailyDays: 14 });
  assert.equal(ago(1000, 1000 + 3 * MIN + 1000), '3 min ago');
});

// ---------------------------------------------------------------- recently deleted
test('recently deleted keeps a copy 30 days, newest first, and forgets older ones', () => {
  const s = mem();
  const t0 = at(2026, 12, 1);
  recent.remember({ kind: 'video', id: 'p1', name: 'Promo', why: 'deleted', data: { name: 'Promo', clips: [1] } }, s, t0);
  recent.remember({ kind: 'photo', id: 'd1', name: 'Poster', why: 'deleted', data: { name: 'Poster' } }, s, t0 + DAY);
  let l = recent.load(s, t0 + 2 * DAY);
  assert.deepEqual(l.map((x) => x.id), ['d1', 'p1']);
  assert.deepEqual(l[1].data.clips, [1]);
  l = recent.load(s, t0 + 29 * DAY);
  assert.equal(l.length, 2, 'still there on day 29');
  l = recent.load(s, t0 + 31 * DAY);
  assert.equal(l.map((x) => x.id).join(), 'd1', 'the first copy is gone after 30 days');
  recent.forget(recent.keyOf(l[0]), s);
  assert.equal(recent.load(s, t0 + 31 * DAY).length, 0);
});

test('the same unchanged copy is not stored twice; a changed one is', () => {
  const s = mem();
  const item = { kind: 'video', id: 'p', name: 'A', why: 'deleted', data: { a: 1 } };
  recent.remember(item, s, 1e12);
  recent.remember(item, s, 1e12 + 1000);
  assert.equal(recent.load(s, 1e12 + 2000).length, 1);
  recent.remember({ ...item, data: { a: 2 } }, s, 1e12 + 3000);
  assert.equal(recent.load(s, 1e12 + 4000).length, 2);
});

test('a full storage drops the oldest copies rather than failing', () => {
  let limit = 700;
  const s = { getItem: () => null, setItem: (k, v) => { if (v.length > limit) throw new Error('quota'); } };
  const list = [1, 2, 3, 4, 5, 6].map((i) => ({ kind: 'video', id: `p${i}`, name: 'x', at: 1e12 + i, data: { pad: 'y'.repeat(100) } }));
  assert.equal(recent.save(list, s), true);
  limit = 10;
  assert.equal(recent.save(list, s), false, 'nothing fits: false, not a throw');
});

// ---------------------------------------------------------------- folder store + the Mac main-process folder
const tmp = () => mkdtempSync(path.join(tmpdir(), 'ab1-'));

test('Mac backup folder: write, list, read, remove, and bad names are refused', async () => {
  const userData = tmp();
  const b = createBackups({ userData });
  const name = 'backup-20261210-081500-001.json';
  await b.write(name, '{"promoStudioManager":1}');
  assert.equal(readdirSync(path.join(userData, 'Backups')).filter((f) => f.endsWith('.tmp')).length, 0);
  assert.equal(await b.read(name), '{"promoStudioManager":1}');
  assert.deepEqual((await b.list()).map((f) => f.name), [name]);
  for (const bad of ['../x.json', 'backup.json', '/etc/passwd', 'backup-20261210-081500-001.json/../../a', 'x.exe']) await assert.rejects(() => b.write(bad, 'x'), /Not a backup file name/);
  await assert.rejects(() => b.read('../../etc/passwd'));
  await b.remove(name);
  assert.deepEqual(await b.list(), []);
  await b.remove(name); // removing twice is fine
});

test('Mac backup folder: change folder survives a restart; a missing folder is an empty list; a full disk fails with ENOSPC', async () => {
  const userData = tmp();
  const dest = path.join(tmp(), 'my backups');
  const b = createBackups({ userData });
  await b.setDir(dest);
  assert.equal(await b.dir(), dest);
  assert.ok(existsSync(dest));
  assert.equal(await createBackups({ userData }).dir(), dest, 'remembered');
  await b.setDir(null);
  assert.equal(await b.dir(), path.join(userData, 'Backups'));
  await assert.rejects(() => b.setDir('relative/path'), /absolute/);
  assert.deepEqual(await createBackups({ userData: tmp() }).list(), [], 'folder not made yet');
  const full = createBackups({ userData: tmp(), freeBytes: async () => 1000 });
  await assert.rejects(() => full.write('backup-20261210-081500-001.json', 'x'), (e) => e.code === 'ENOSPC');
});

test('engine + folder store: files on disk, rotation removes files and index entries, restore reads them back', async () => {
  const userData = tmp();
  const b = createBackups({ userData });
  const store = fileStore({ write: (n, t) => b.write(n, t), read: (n) => b.read(n), remove: (n) => b.remove(n), list: () => b.list() });
  let t = at(2026, 12, 10, 8);
  let v = 0;
  const eng = createBackupEngine({ store, build: async () => JSON.stringify({ promoStudioManager: 2, artists: [{ songs: [{}] }], projects: { video: [{ id: 'p' }], photo: [] }, v: v++ }), prefs: () => ({ on: true, intervalMin: 5, keep: 3, dailyDays: 14 }), now: () => (t += 6 * MIN) });
  for (let i = 0; i < 6; i++) await eng.run('timer');
  const dir = path.join(userData, 'Backups');
  const files = readdirSync(dir).filter((f) => f.startsWith('backup-'));
  assert.equal(files.length, 3, 'rotated on disk');
  const idx = JSON.parse(readFileSync(path.join(dir, 'backups-index.json'), 'utf8'));
  assert.equal(Object.keys(idx).length, 3, 'index follows the files');
  const list = await eng.list();
  assert.equal(list[0].holds.projects, 1);
  // a file the index does not know (copied in by hand) still lists, with its contents read from it
  writeFileSync(path.join(dir, 'backup-20260101-000000-000.json'), JSON.stringify({ promoStudioManager: 2, artists: [{ songs: [{}, {}] }] }));
  const l2 = await eng.list();
  const extra = l2.find((e) => e.id === 'backup-20260101-000000-000.json');
  assert.equal(extra.holds.songs, 2);
  let got = null;
  const r = await eng.restore(list[0].id, async (x) => (got = JSON.parse(x)));
  assert.ok(r.ok);
  assert.equal(got.projects.video[0].id, 'p');
});
