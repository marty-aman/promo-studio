import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTabBytes, buildTabTimeline } from '../js/tab.js';
import { drumTimelineFromScore } from '../js/drums.js';
import * as E from '../js/tabedit.js';
import * as T from '../js/timesig.js';
import { parseMidi, writeMidi } from '../js/midi.js';
import { modelToMidi } from '../js/stemtab.js';
import { polyTiming } from '../js/vizpoly.js';

const SIGS = [[9, 4], [9, 8], [11, 8], [7, 8], [5, 4], [15, 16], [5, 8], [7, 4], [3, 4], [4, 4], [6, 8], [12, 8]];
const levels = (n, d) => T.pulses(n, d).map((p) => p.level).join('');

test('pulses: beats of a bar, grouped in threes over eighths', () => {
  assert.equal(levels(4, 4), '0111');
  assert.equal(levels(3, 4), '011');
  assert.equal(levels(9, 4), '011111111');
  assert.equal(levels(5, 4), '01111');
  assert.equal(levels(6, 8), '022122');
  assert.equal(levels(9, 8), '022122122');
  assert.equal(levels(12, 8), '022122122122');
  assert.equal(levels(11, 8), '02212212212'); // 3+3+3+2
  assert.equal(levels(7, 8), '0221212'); // 3+2+2
  assert.equal(levels(5, 8), '02212'); // 3+2
  assert.equal(T.pulses(15, 16).length, 15);
  assert.deepEqual(T.beatGroups(15, 16), [3, 3, 3, 3, 3]);
  assert.equal(T.beatCount(9, 8), 3);
  assert.equal(T.beatCount(11, 8), 4);
  assert.equal(T.beatCount(9, 4), 9);
  for (const [n, d] of SIGS) {
    const ps = T.pulses(n, d);
    assert.equal(ps.length, n);
    assert.equal(ps[0].at, 0);
    assert.ok(ps.every((p, i) => i === 0 || p.at > ps[i - 1].at) && ps[n - 1].at < 1);
  }
  assert.deepEqual(T.cleanSig(40, 3), [32, 4]);
  assert.deepEqual(T.parseSig(' 7 / 8 '), [7, 8]);
});

test('bar maths: barQuarters and an empty bar fill every signature exactly', () => {
  for (const [n, d] of SIGS) {
    assert.equal(E.barQuarters([n, d]), (n * 4) / d);
    const bar = E.emptyBar([n, d]);
    assert.ok(Math.abs(E.barFill(bar) - (n * 4) / d) < 1e-9, `${n}/${d}`);
  }
});

test('gridLines: a 4/4 bar and the old chart without bars give the same lines', () => {
  const bars = [{ time: 0, duration: 2 }, { time: 2, duration: 2 }];
  const a = T.gridLines(bars, 0, 3.9).map((l) => [l.time, l.level]);
  assert.deepEqual(a, [[0, 0], [0.5, 1], [1, 1], [1.5, 1], [2, 0], [2.5, 1], [3, 1], [3.5, 1]]);
  const b = T.gridLines(null, 0, 3.9, { len: 2 }).map((l) => [l.time, l.level]);
  assert.deepEqual(b, a);
  const c = T.gridLines(null, 0, 2.9, { len: 2.5, num: 5 }).filter((l) => l.level === 0).map((l) => l.time);
  assert.deepEqual(c, [0, 2.5]);
});

test('gridLines: 9/8 then 7/4 mid-song', () => {
  const bars = [{ time: 0, duration: 2.25, num: 9, den: 8 }, { time: 2.25, duration: 3.5, num: 7, den: 4 }];
  const ln = T.gridLines(bars, 0, 5.75);
  assert.equal(ln.filter((l) => l.level === 0).length, 2);
  const beats = ln.filter((l) => l.bar === 0 && l.level <= 1).map((l) => +l.time.toFixed(4));
  assert.deepEqual(beats, [0, 0.75, 1.5]);
  const seven = ln.filter((l) => l.bar === 1).map((l) => +l.time.toFixed(4));
  assert.deepEqual(seven, [2.25, 2.75, 3.25, 3.75, 4.25, 4.75, 5.25]);
  const more = T.gridLines(bars, 5.75, 8, { extend: true }).filter((l) => l.level === 0).map((l) => +l.time.toFixed(3));
  assert.deepEqual(more, [5.75]);
});

test('editing: song signature, a change from one bar on, remove', () => {
  const m = E.newSong({ ts: [4, 4] });
  E.insertBars(m, 3, 4); // 8 bars
  T.setSongSig(m, [9, 8], E.emptyBar);
  assert.deepEqual(m.ts, [9, 8]);
  assert.ok(m.tracks[0].bars.every((b) => Math.abs(E.barFill(b) - 4.5) < 1e-9), 'rest-only bars refill');
  T.setBarSig(m, 4, [11, 8], E.emptyBar);
  assert.deepEqual(m.tsBars, { 4: [11, 8] });
  assert.deepEqual(E.tsAt(m, 3), [9, 8]);
  assert.deepEqual(E.tsAt(m, 6), [11, 8]);
  assert.ok(Math.abs(E.barFill(m.tracks[0].bars[5]) - 5.5) < 1e-9);
  T.setBarSig(m, 6, [7, 4], E.emptyBar);
  assert.ok(Math.abs(E.barFill(m.tracks[0].bars[5]) - 5.5) < 1e-9);
  assert.ok(Math.abs(E.barFill(m.tracks[0].bars[6]) - 7) < 1e-9);
  assert.equal(T.removeBarSig(m, 6, E.emptyBar), true);
  assert.ok(Math.abs(E.barFill(m.tracks[0].bars[6]) - 5.5) < 1e-9);
  assert.equal(T.removeBarSig(m, 6, E.emptyBar), false);
  T.setBarSig(m, 2, [9, 8], E.emptyBar);
  assert.equal(m.tsBars[2], undefined, 'same as before is no change');
  E.setFret(m.tracks[0], 1, 0, 6, 3);
  T.setSongSig(m, [3, 4], E.emptyBar);
  assert.ok(E.checkModel(m).some((p) => p.bar === 2), 'a bar with notes is kept and flagged');
  T.setBarSig(m, 0, [5, 4], E.emptyBar);
  assert.deepEqual(m.ts, [5, 4]);
});

async function roundTrip(model) {
  const score = await parseTabBytes(await E.toGpBytes(model));
  return { score, back: E.fromScore(score) };
}

test('Guitar Pro round trip: 9/4, 9/8, 11/8, 7/8, 5/4, 15/16 and a mid-song change', async () => {
  for (const [n, d] of [[9, 4], [9, 8], [11, 8], [7, 8], [5, 4], [15, 16]]) {
    const m = E.newSong({ tempo: 120, ts: [n, d] });
    E.setFret(m.tracks[0], 0, 0, 6, 3);
    E.setFret(m.tracks[0], 1, 0, 5, 5);
    const { score, back } = await roundTrip(m);
    assert.deepEqual(back.ts, [n, d], `${n}/${d}`);
    assert.equal(back.tsBars, undefined);
    const tl = buildTabTimeline(score, 0);
    const q = (n * 4) / d;
    assert.equal(tl.bars.length, 4);
    for (const b of tl.bars) {
      assert.equal(b.num, n);
      assert.equal(b.den, d);
      assert.ok(Math.abs(b.duration - q * 0.5) < 1e-3, `${n}/${d} bar is ${q} quarters at 120 BPM`);
    }
    assert.ok(Math.abs(tl.events[1].time - q * 0.5) < 1e-3, 'the second bar starts one bar later');
  }
  const m = E.newSong({ tempo: 120, ts: [9, 8] });
  E.insertBars(m, 3, 2);
  T.setBarSig(m, 2, [11, 8], E.emptyBar);
  T.setBarSig(m, 4, [5, 4], E.emptyBar);
  E.setFret(m.tracks[0], 2, 0, 6, 1);
  const { score, back } = await roundTrip(m);
  assert.deepEqual(back.tsBars, { 2: [11, 8], 4: [5, 4] });
  const bars = buildTabTimeline(score, 0).bars;
  assert.deepEqual(bars.map((b) => `${b.num}/${b.den}`), ['9/8', '9/8', '11/8', '11/8', '5/4', '5/4']);
  const starts = [0, 2.25, 4.5, 7.25, 10, 12.5];
  bars.forEach((b, i) => assert.ok(Math.abs(b.time - starts[i]) < 1e-3, `bar ${i + 1} at ${b.time}`));
});

test('drum track bars carry their signature too', async () => {
  const m = E.newSong({ tempo: 120, ts: [7, 8] });
  m.tracks.push(E.newTrack('drums', { bars: 4, ts: [7, 8] }));
  T.setBarSig(m, 2, [9, 8], E.emptyBar);
  E.toggleDrum(m.tracks[1], 0, 0, 36);
  const { score } = await roundTrip(m);
  const dr = drumTimelineFromScore(score, 1);
  assert.deepEqual(dr.bars.map((b) => `${b.num}/${b.den}`), ['7/8', '7/8', '9/8', '9/8']);
  assert.ok(Math.abs(dr.bars[1].time - 1.75) < 1e-3);
});

test('MIDI: signatures are written and read back, and bars follow them', () => {
  const sigs = [{ tick: 0, num: 9, den: 8 }, { tick: 2160, num: 11, den: 8 }, { tick: 2160 + 2640, num: 5, den: 4 }];
  const bytes = writeMidi([{ name: 'x', ch: 0, notes: [{ tick: 0, note: 60 }, { tick: 8000, note: 62 }] }], { ppq: 480, bpm: 120, timeSigs: sigs });
  const midi = parseMidi(bytes);
  assert.deepEqual(midi.timeSigs.map((s) => [s.tick, s.num, s.den]), [[0, 9, 8], [2160, 11, 8], [4800, 5, 4]]);
  const b = midi.bars;
  assert.equal(`${b[0].num}/${b[0].den}`, '9/8');
  assert.ok(Math.abs(b[0].duration - 2.25) < 1e-6);
  assert.equal(`${b[1].num}/${b[1].den}`, '11/8');
  assert.ok(Math.abs(b[1].duration - 2.75) < 1e-6);
  assert.equal(`${b[2].num}/${b[2].den}`, '5/4');
  const d = parseMidi(writeMidi([{ name: 'x', ch: 0, notes: [{ tick: 0, note: 60 }] }]));
  assert.deepEqual(d.timeSigs.map((s) => [s.tick, s.num, s.den]), [[0, 4, 4]]);
});

test('Tab Studio model to MIDI keeps 9/8, 11/8 and a change', () => {
  const m = E.newSong({ tempo: 120, ts: [9, 8] });
  E.insertBars(m, 3, 2);
  T.setBarSig(m, 3, [11, 8], E.emptyBar);
  E.setFret(m.tracks[0], 0, 0, 6, 3);
  E.setFret(m.tracks[0], 4, 0, 6, 3);
  const midi = parseMidi(modelToMidi(m));
  assert.deepEqual(midi.timeSigs.map((s) => [s.tick, s.num, s.den]), [[0, 9, 8], [3 * 2160, 11, 8]]);
  assert.deepEqual(midi.bars.slice(0, 5).map((x) => `${x.num}/${x.den}`), ['9/8', '9/8', '9/8', '11/8', '11/8']);
});

test('beat-line polyrhythm follows the tab: cycle = the bar at that time', () => {
  const bars = [{ time: 0, duration: 2.25, num: 9, den: 8 }, { time: 2.25, duration: 3.5, num: 7, den: 4 }];
  const a = polyTiming({ followBars: bars, bars: 1 }, 1.125);
  assert.ok(Math.abs(a.cycle - 2.25) < 1e-9 && Math.abs(a.phase - 0.5) < 1e-9);
  const b = polyTiming({ followBars: bars, bars: 1 }, 2.25 + 1.75);
  assert.ok(Math.abs(b.cycle - 3.5) < 1e-9 && Math.abs(b.phase - 0.5) < 1e-9);
  const two = polyTiming({ followBars: bars, bars: 2 }, 3);
  assert.ok(Math.abs(two.cycle - 5.75) < 1e-9);
  assert.ok(Math.abs(polyTiming({ beatsPerBar: 9, bpm: 120 }, 0).cycle - 4.5) < 1e-9);
  assert.ok(Math.abs(polyTiming({ beatsPerBar: 32, bpm: 120 }, 0).cycle - 16) < 1e-9);
});

test('followBars: song time from the layer offset and tempo scale', () => {
  const bars = [{ time: 0, duration: 2 }];
  const out = T.followBars([{ type: 'tab', mediaId: 'a', offset: 3, tempoScale: 2 }], () => bars);
  assert.deepEqual(out.map((b) => [b.time, b.duration]), [[3, 1]]);
  assert.equal(T.followBars([{ type: 'viz' }], () => bars), null);
});
