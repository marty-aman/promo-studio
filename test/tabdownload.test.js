import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTabBytes } from '../js/tab.js';
import * as E from '../js/tabedit.js';
import * as T from '../js/timesig.js';
import { parseMidi } from '../js/midi.js';
import { modelToMidi } from '../js/stemtab.js';
import { gpFile, midiFile, tabFileName, fileSlug } from '../js/tabfile.js';

/** A model with `n` bars of the signature, a note in every bar on two tracks (guitar and bass), at `tempo`. */
function song(ts, n = 4, tempo = 120, changes = {}) {
  const m = E.newSong({ tempo, ts });
  E.insertBars(m, m.tracks[0].bars.length - 1, Math.max(0, n - m.tracks[0].bars.length));
  m.tracks.push(E.newTrack('fretted', { name: 'Bass', ts, tuning: [43, 38, 33, 28] }));
  for (const [bi, sig] of Object.entries(changes)) T.setBarSig(m, +bi, sig, E.emptyBar);
  for (const t of m.tracks) for (let bi = 0; bi < n; bi++) E.setFret(t, bi, 0, t.tuning.length, 2 + bi);
  return m;
}
const sigsOf = (score) => score.masterBars.map((b) => `${b.timeSignatureNumerator}/${b.timeSignatureDenominator}`);

test('the .gp download keeps every bar signature, both tracks and the tempo', async () => {
  for (const ts of [[4, 4], [3, 4], [6, 8], [9, 8], [11, 8]]) {
    const m = song(ts);
    const { bytes, name } = await gpFile(m);
    const score = await parseTabBytes(bytes);
    assert.deepEqual(sigsOf(score).slice(0, 4), Array(4).fill(`${ts[0]}/${ts[1]}`), `${ts}`);
    assert.equal(score.tracks.length, 2);
    assert.equal(Math.round(score.tempo), 120);
    assert.equal(name, 'tab.gp'.replace('tab', fileSlug(m.title)));
  }
});

test('a signature change in the middle of the song and a tempo change survive both files', async () => {
  const m = song([9, 8], 6, 120, { 3: [11, 8], 5: [3, 4] });
  m.tempos[2] = 90;
  const want = ['9/8', '9/8', '9/8', '11/8', '11/8', '3/4'];
  const score = await parseTabBytes((await gpFile(m)).bytes);
  assert.deepEqual(sigsOf(score).slice(0, 6), want);
  const back = E.fromScore(score);
  assert.equal(back.tempos[2], 90);
  const midi = parseMidi(midiFile(m).bytes);
  assert.deepEqual(midi.bars.slice(0, 6).map((b) => `${b.num}/${b.den}`), want);
  assert.equal(midi.tracks.filter((t) => midi.notes.some((n) => n.track === t.index)).length, 2);
  assert.deepEqual(midi.tempos.map((t) => Math.round(60e6 / t.us)), [120, 90]);
  assert.equal(midi.tempos[1].tick, 2 * 9 * 240); // bar 3 starts after two 9/8 bars (4.5 quarters each)
});

test('musical MIDI sounds at the same seconds as the seconds-based one, and bar lines land on ticks', () => {
  const m = song([6, 8], 5);
  m.tempos[3] = 150;
  m.tempoMid = { 1: [[0.5, 100]] };
  const a = parseMidi(modelToMidi(m)).notes.map((n) => `${n.note}@${n.time.toFixed(3)}`).sort();
  const b = parseMidi(modelToMidi(m, { musical: true })).notes.map((n) => `${n.note}@${n.time.toFixed(3)}`).sort();
  assert.deepEqual(b, a);
  const bars = parseMidi(modelToMidi(m, { musical: true })).bars;
  assert.ok(Math.abs(bars[1].time - 1.5) < 1e-6); // one 6/8 bar at 120 = 3 quarters = 1.5 s
});

test('download does not change the open tab, and refuses a tab with a real problem or no notes', async () => {
  const m = song([4, 4], 2);
  m.tracks[0].bars[1].beats = m.tracks[0].bars[1].beats.slice(0, 1); // a short bar: Save pads it, the download pads a copy
  const before = JSON.stringify(m);
  await gpFile(m);
  midiFile(m);
  assert.equal(JSON.stringify(m), before);
  assert.throws(() => midiFile(E.newSong({})), /no notes/);
});

test('file names: slug of the title, -edit and -draft-from-stem as Save does', () => {
  const m = E.newSong({});
  m.title = 'My Song! (v2)';
  assert.equal(tabFileName(m, 'gp'), 'my-song-v2.gp');
  assert.equal(tabFileName(m, 'gp', { edited: true }), 'my-song-v2-edit.gp');
  m.tracks[0].draft = 'stem';
  assert.equal(tabFileName(m, 'gp', { edited: true }), 'my-song-v2-draft-from-stem-edit.gp');
  assert.equal(tabFileName(m, 'mid', { edited: true, withEdit: false }), 'my-song-v2-draft-from-stem.mid');
});
