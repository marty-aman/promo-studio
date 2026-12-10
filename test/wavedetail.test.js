import test from 'node:test';
import assert from 'node:assert/strict';
import { levelFor, tilesFor, computeTile, createWaveDetail, LEVEL_PER_SEC, TILE_SEC } from '../js/wavedetail.js';

test('levelFor keeps the overview at and below its own density, then gets finer', () => {
  assert.equal(levelFor(10), 0);
  assert.equal(levelFor(40), 0); // default zoom
  assert.equal(levelFor(50), 0);
  assert.equal(levelFor(51), 1);
  assert.equal(levelFor(150), 1);
  assert.equal(levelFor(300), 2); // max timeline zoom: 450 pairs a second
  assert.equal(levelFor(5000), LEVEL_PER_SEC.length - 1);
});

test('tilesFor covers the span', () => {
  assert.deepEqual(tilesFor(0, 1), [0, 0]);
  assert.deepEqual(tilesFor(TILE_SEC - 1, TILE_SEC + 1), [0, 1]);
  assert.deepEqual(tilesFor(TILE_SEC, TILE_SEC * 2), [1, 1]);
});

test('computeTile finds the real min and max of each bin', () => {
  const sr = 1000;
  const s = new Float32Array(sr * 20);
  s[1500] = 0.9; // 1.5 s
  s[1600] = -0.7;
  const t0 = computeTile(s, sr, 10, 0); // 100 samples a bin
  assert.equal(t0[15 * 2 + 1], Math.fround(0.9));
  assert.equal(t0[16 * 2], Math.fround(-0.7));
  assert.equal(t0[0], 0);
  const t1 = computeTile(s, sr, 10, 1); // starts at 16 s: silent
  assert.equal(Math.max(...t1), 0);
});

test('detail: asks for the decode once, then answers from tiles', async () => {
  const sr = 1000;
  const s = new Float32Array(sr * 40);
  s[20500] = 0.5;
  let decodes = 0;
  let ready = 0;
  const d = createWaveDetail({ getBlob: async () => ({}), decode: async () => (decodes++, { samples: s, sampleRate: sr }) });
  const rec = { id: 'a' };
  assert.equal(d.get(rec, 2, 20, 21, () => ready++), null);
  assert.equal(d.get(rec, 2, 20, 21, () => ready++), null);
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(decodes, 1);
  assert.equal(ready, 2);
  const p = d.get(rec, 2, 20, 21, () => {});
  assert.equal(p.perSec, 450);
  assert.deepEqual(p.range(20.4, 20.6).map((v) => +v.toFixed(2)), [0, 0.5]);
  assert.deepEqual(p.range(20.7, 20.9), [0, 0]);
});

test('detail: a file over the cache limit or that fails to decode stays on the overview', async () => {
  const big = createWaveDetail({ getBlob: async () => ({}), decode: async () => ({ samples: new Float32Array(100), sampleRate: 10 }), maxSamples: 50 });
  let n = 0;
  big.get({ id: 'x' }, 1, 0, 1, () => n++);
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(n, 0);
  assert.equal(big.get({ id: 'x' }, 1, 0, 1, () => {}), null);
  const bad = createWaveDetail({ getBlob: async () => null, decode: async () => null });
  bad.get({ id: 'y' }, 1, 0, 1, () => n++);
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(bad.get({ id: 'y' }, 1, 0, 1, () => {}), null);
});
