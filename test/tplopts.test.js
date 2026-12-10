// Template options (js/tplopts.js): the schema, the saved settings, clips / length / texts on every template, the
// small-band intro, and that no options leave every template exactly as it was.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newProject, newText, normalizeProject } from '../js/state.js';
import { TEMPLATES, applyTemplate } from '../js/templates.js';
import { SONG_TEMPLATES, applySongTemplate, songTemplateReady } from '../js/songtemplates.js';
import { schemaFor, cleanOptions, saveOptions, savedOptions, fitLength, pickLane, contentLength, MIN_LEN } from '../js/tplopts.js';

const REC = {
  a: { id: 'a', kind: 'video', duration: 40, name: 'a.mp4' },
  b: { id: 'b', kind: 'video', duration: 40, name: 'b.mp4' },
  c: { id: 'c', kind: 'image', name: 'c.png' },
};
const info = (id) => REC[id] || null;
const clip = (id, mediaId, duration = 3) => ({ id, mediaId, kind: REC[mediaId].kind, in: 0, duration, speed: 1, fit: 'cover', zoom: 1, transition: { type: 'none', duration: 0.4 } });
function project() {
  const p = newProject();
  p.clips = [clip('c1', 'a'), clip('c2', 'b'), clip('c3', 'a'), clip('c4', 'b')];
  p.duration = 12 + p.endCard.duration;
  p.texts = [{ ...newText(0), y: 95 }];
  p.lyrics = [{ id: 'l', text: 'hello', start: 1, end: 2 }];
  return p;
}
// project JSON with the random ids taken out, to compare two builds
const plain = (d) => JSON.parse(JSON.stringify(d, (k, v) => (k === 'id' ? undefined : v)));

test('every template has a schema; song templates only offer what they honour', () => {
  for (const t of [...TEMPLATES, ...SONG_TEMPLATES]) assert.ok(schemaFor(t.id).length, `${t.id} offers a length`);
  assert.equal(schemaFor('rock').clips, 'lane');
  assert.equal(schemaFor('st-footage').clips, 'footage');
  assert.equal(schemaFor('st-mv').clips, undefined);
  assert.equal(schemaFor('st-footage').beats.def, 4);
  assert.equal(schemaFor('hype').texts[0].index, 0);
});

test('cleanOptions keeps only what a template supports, in range', () => {
  assert.deepEqual(cleanOptions('rock', {}), {});
  assert.deepEqual(cleanOptions('rock', { length: '2', clips: ['a', 'a', 'b'], beats: 3, texts: { x: 'y' } }), { length: MIN_LEN, clips: ['a', 'b'] });
  assert.equal(cleanOptions('rock', { length: 9999 }).length, 180);
  assert.equal(cleanOptions('hello', { length: 999 }).length, 45);
  assert.equal(cleanOptions('hello', { length: 20 }, { maxLen: 12 }).length, 12);
  assert.deepEqual(cleanOptions('st-mv', { clips: ['a'], length: 12 }), { length: 12 });
  assert.deepEqual(cleanOptions('hype', { texts: { stamp: '  OUT NOW  ', nope: 'x' } }), { texts: { stamp: 'OUT NOW' } });
  assert.deepEqual(cleanOptions('rock', null), {});
});

test('options are remembered per template on the project, saved and reloaded', () => {
  const d = newProject();
  saveOptions(d, 'rock', { length: 14, clips: ['a'] });
  saveOptions(d, 'hello', { texts: { fun: 'we make noise' } });
  const back = normalizeProject(JSON.parse(JSON.stringify(d)));
  assert.deepEqual(savedOptions(back, 'rock'), { length: 14, clips: ['a'] });
  assert.deepEqual(savedOptions(back, 'hello'), { texts: { fun: 'we make noise' } });
  saveOptions(d, 'rock', {});
  assert.equal(savedOptions(d, 'rock').length, undefined);
  saveOptions(d, 'hello', {});
  assert.equal(d.templateOptions, undefined);
});

test('no options: every look template builds exactly what it built without the step', () => {
  for (const t of TEMPLATES.filter((x) => !x.builds)) {
    const a = project();
    const b = project();
    applyTemplate(a, t.id, []);
    applyTemplate(b, t.id, [], { options: {}, info, band: 'Arc Flash' });
    assert.deepEqual(plain(b), plain(a), t.id);
    const c = project();
    applyTemplate(c, t.id, [], { options: null });
    assert.deepEqual(plain(c), plain(a), t.id);
  }
});

test('length: shorter cuts the timeline and texts, longer goes round again; the end card stays', () => {
  for (const t of TEMPLATES.filter((x) => !x.builds)) {
    for (const L of [6, 25]) {
      const d = project();
      d.texts = [{ ...newText(0), start: 5, end: 11 }];
      applyTemplate(d, t.id, [], { options: { length: L }, info });
      assert.equal(contentLength(d), L, `${t.id} ${L}`);
      assert.equal(+d.clips.reduce((s, c) => s + c.duration, 0).toFixed(2), L, `${t.id} ${L} clips fill it`);
      assert.ok(d.endCard.enabled && d.endCard.duration > 0);
      for (const x of d.texts) assert.ok(x.end <= L + 0.001 && x.start < L, `${t.id} text inside`);
      assert.equal(d.template, t.id);
    }
  }
});

test('clips: kept to the picked media in the picked order, new ones added, the length kept', () => {
  const d = project();
  applyTemplate(d, 'rock', [], { options: { clips: ['b', 'c'] }, info });
  assert.deepEqual([...new Set(d.clips.map((c) => c.mediaId))], ['b', 'c']);
  assert.equal(d.clips[0].mediaId, 'b');
  assert.equal(contentLength(d), 12);
  assert.equal(+d.clips.reduce((s, c) => s + c.duration, 0).toFixed(2), 12);
  const e = project();
  assert.equal(pickLane(e, ['zzz'], info), false);
  assert.equal(e.clips.length, 4);
});

test('own texts replace the template text; empty keeps it', () => {
  const d = project();
  applyTemplate(d, 'hype', [], { options: { texts: { stamp: 'NEW VIDEO' } }, info });
  assert.equal(d.texts[0].text, 'NEW VIDEO');
  const e = project();
  applyTemplate(e, 'hype', [], { options: { texts: { stamp: '' } }, info });
  assert.equal(e.texts[0].text, 'NEW SINGLE');
});

test('fitLength folds the saved song part along', () => {
  const d = project();
  d.songPart = { kind: 'range', from: 10, to: 22, length: 12 };
  fitLength(d, 8);
  assert.deepEqual([d.songPart.length, d.songPart.to], [8, 18]);
});

// ---------------------------------------------------------------- the small-band intro

test('Say hello: vertical, 20 s by default, four text beats with the band name, ends on the end card', () => {
  const d = project();
  d.aspect = '16:9';
  d.endCard.artist = 'Arc Flash';
  applyTemplate(d, 'hello', [], { options: {}, info });
  assert.equal(d.aspect, '9:16');
  assert.equal(contentLength(d), 20);
  assert.equal(d.template, 'hello');
  assert.equal(d.endCard.enabled, true);
  assert.deepEqual(d.texts.map((t) => t.text), ['HEY, WE’RE ARC FLASH', 'A SMALL METALCORE BAND', 'WE WRITE FUN METAL MUSIC', 'SAY HELLO IN THE COMMENTS']);
  for (let i = 1; i < 4; i++) assert.ok(d.texts[i].start >= d.texts[i - 1].end - 0.001 + 0.0, 'beats follow each other');
  assert.equal(d.texts[3].end, 20);
  assert.equal(+d.clips.reduce((s, c) => s + c.duration, 0).toFixed(1), 20);
  assert.ok(d.clips.every((c) => ['a', 'b'].includes(c.mediaId)), 'only the edit’s own clips');
  assert.ok(d.look.beatFlash > 0 && d.clips.every((c) => c.grade && c.effects));
  assert.equal(d.endCard.title, 'Arc Flash');
});

test('Say hello: length, clips, cut speed, own lines and the band name from the options', () => {
  const d = project();
  applyTemplate(d, 'hello', [], { options: { length: 30, clips: ['c'], beats: 2, texts: { what: 'a tiny band', say: 'tell us hi' } }, info, band: 'Moth Fire' });
  assert.equal(contentLength(d), 30);
  assert.ok(d.clips.every((c) => c.mediaId === 'c'));
  assert.ok(d.clips.length >= 14, 'a cut every 2 beats (1 s) is faster than the default');
  assert.equal(d.texts[0].text, 'HEY, WE’RE MOTH FIRE');
  assert.equal(d.texts[1].text, 'a tiny band');
  assert.equal(d.texts[3].text, 'tell us hi');
  const e = project();
  applyTemplate(e, 'hello', [], { options: { length: 20 }, info });
  assert.equal(e.texts[0].text, 'HEY, WE’RE YOUR BAND');
  // a song underneath limits the length to what the song has left
  const f = project();
  f.song = { mediaId: 'song', offset: 100, volume: 1, fadeIn: 0.3, fadeOut: 1.2 };
  const withSong = (id) => (id === 'song' ? { id, kind: 'audio', duration: 112 } : info(id));
  applyTemplate(f, 'hello', [], { options: { length: 40 }, info: withSong });
  assert.equal(contentLength(f), 12);
});

test('Say hello with no clips still writes the texts and the end card', () => {
  const d = newProject();
  applyTemplate(d, 'hello', [], { options: {}, info });
  assert.equal(d.clips.length, 0);
  assert.equal(d.texts.length, 4);
  assert.equal(contentLength(d), 20);
});

// ---------------------------------------------------------------- song templates

const audio = { id: 'song', name: 's.wav', kind: 'audio', duration: 120, envelope: Float32Array.from({ length: 12000 }, () => 0.3), envRate: 100 };
const beats = { bpm: 120, period: 0.5, beats: Array.from({ length: 240 }, (_, i) => i * 0.5) };
const footage = ['a', 'b'].map((id) => REC[id]);
const song = { id: 'sb', title: 'Static Bloom', lyrics: 'one\ntwo', lyricTiming: null, releaseDate: '', instrumental: false, sections: [{ id: 'c', label: 'Chorus 1', start: 30, end: 50 }] };
const ctx = (extra = {}) => ({ song, band: 'Arc Flash', audio, beats, video: null, footage, parts: [], cover: '', coverRec: null, hasLyrics: false, today: '2026-11-23', ...extra });

test('song templates: no options builds the same; length and footage picks are honoured', () => {
  for (const id of ['st-footage', 'st-chorus']) {
    const a = newProject();
    const b = newProject();
    applySongTemplate(a, id, ctx());
    applySongTemplate(b, id, ctx({ options: {} }));
    assert.deepEqual(plain(b), plain(a), id);
    const c = newProject();
    applySongTemplate(c, id, ctx({ options: { length: 10, clips: ['b'] } }));
    assert.equal(contentLength(c), 10, id);
    assert.ok(c.clips.length && c.clips.every((x) => x.mediaId === 'b'), `${id} only b`);
    assert.equal(c.endCard.enabled, true);
  }
  const slow = newProject();
  const fast = newProject();
  applySongTemplate(slow, 'st-footage', ctx({ options: { beats: 8 } }));
  applySongTemplate(fast, 'st-footage', ctx({ options: { beats: 1 } }));
  assert.ok(fast.clips.length > slow.clips.length * 3);
  const r = songTemplateReady('st-footage', ctx({ options: { clips: ['b'] } }));
  assert.match(r.uses[0], /^1 footage clip/);
});

test('every song template keeps working with a length set', () => {
  for (const t of SONG_TEMPLATES.filter((x) => x.id !== 'st-game')) {
    const c = ctx({ footage, video: { rec: { id: 'mv', kind: 'video', duration: 240 }, offset: 0 }, coverRec: { id: 'cov', kind: 'image', name: 'c.png' }, cover: 'cov', song: { ...song, lyricTiming: { savedAt: '2026-01-01T00:00:00.000Z', offset: 0, source: 'auto', lines: Array.from({ length: 20 }, (_, i) => ({ text: `line ${i}`, t: 31 + i * 3, end: 33 + i * 3 })) } } });
    if (!songTemplateReady(t.id, c).ok) continue;
    const d = newProject();
    applySongTemplate(d, t.id, { ...c, options: { length: 12 } });
    assert.equal(contentLength(d), 12, t.id);
    assert.equal(d.template, t.id);
  }
});
