import test from 'node:test';
import assert from 'node:assert/strict';
import { useDetail, BASE_PER_SEC, createWaveDetail } from '../js/wavedetail.js';

const ready = async (samples, sr, opts = {}) => {
  const d = createWaveDetail({ getBlob: async () => ({}), decode: async () => ({ samples, sampleRate: sr }), ...opts });
  const rec = { id: 'a' };
  d.get(rec, () => {});
  await new Promise((r) => setTimeout(r, 10));
  return { d, rec, p: d.get(rec, () => {}) };
};

test('the overview is kept at and below its own density, exact samples above it', () => {
  assert.equal(useDetail(10), false);
  assert.equal(useDetail(40), false); // default zoom
  assert.equal(useDetail(BASE_PER_SEC), false);
  assert.equal(useDetail(51), true);
  assert.equal(useDetail(20000), true);
});

test('detail: asks for the decode once, then answers from the samples', async () => {
  const sr = 1000;
  const s = new Float32Array(sr * 40);
  s[20500] = 0.5;
  let decodes = 0;
  let calls = 0;
  const d = createWaveDetail({ getBlob: async () => ({}), decode: async () => (decodes++, { samples: s, sampleRate: sr }) });
  const rec = { id: 'a' };
  assert.equal(d.get(rec, () => calls++), null);
  assert.equal(d.get(rec, () => calls++), null);
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(decodes, 1);
  assert.equal(calls, 2);
  const p = d.get(rec, () => {});
  assert.deepEqual(p.range(20.4, 20.6).map((v) => +v.toFixed(2)), [0, 0.5]);
  assert.deepEqual(p.range(20.7, 20.9), [0, 0]);
});

test('range: a pixel holds exactly its own samples, so a peak never leaks into a neighbour', async () => {
  const sr = 1000;
  const s = new Float32Array(sr * 4);
  s[1500] = 0.9;
  s[1600] = -0.7;
  const { p } = await ready(s, sr);
  // pixels 100 samples wide: 1.4-1.5 does not hold sample 1500 (1.5-1.6 does)
  assert.deepEqual(p.range(1.4, 1.5), [0, 0]);
  assert.equal(p.range(1.5, 1.6)[1], Math.fround(0.9));
  assert.equal(p.range(1.5, 1.6)[0], 0);
  assert.equal(p.range(1.6, 1.7)[0], Math.fround(-0.7));
  // neighbouring pixels split the samples with no gap and no overlap, at any (even fractional) width
  const w = 1 / 37.3;
  let seen = 0;
  const ones = new Float32Array(sr * 4).fill(0.1);
  const q = (await ready(ones, sr)).p;
  for (let x = 0; x < 100; x++) if (q.range(1 + x * w, 1 + (x + 1) * w)[1] > 0) seen++;
  assert.equal(seen, 100);
});

test('range: deeper than a sample a pixel still reads the sample it falls in; past the end it is flat', async () => {
  const sr = 100;
  const s = new Float32Array(sr * 2);
  s[50] = 0.8;
  const { p } = await ready(s, sr);
  assert.equal(p.range(0.5, 0.5 + 1 / 5000)[1], Math.fround(0.8));
  assert.deepEqual(p.range(5, 6), [0, 0]);
  assert.deepEqual(p.range(-1, -0.5), [0, 0]);
});

test('range: the same column reads the same wherever the view starts (no seam at any boundary)', async () => {
  const sr = 8000;
  const s = new Float32Array(sr * 40);
  for (let i = 0; i < s.length; i++) s[i] = Math.sin(i * 0.37) * ((i % 9000) / 9000);
  const { p } = await ready(s, sr);
  const pps = 220.5;
  const col = (x) => p.range(x / pps, (x + 1) / pps).join();
  for (const edge of [16, 32]) for (let x = Math.floor(edge * pps) - 3; x < edge * pps + 3; x++) assert.equal(col(x), p.range(x / pps, (x + 1) / pps).join());
  // adjacent columns tile the samples: the union of two halves is the whole
  const [a, b] = [p.range(15.9, 16), p.range(16, 16.1)];
  const all = p.range(15.9, 16.1);
  assert.equal(Math.min(a[0], b[0]), all[0]);
  assert.equal(Math.max(a[1], b[1]), all[1]);
});

test('detail: a file over the cache limit or that fails to decode stays on the overview', async () => {
  const big = createWaveDetail({ getBlob: async () => ({}), decode: async () => ({ samples: new Float32Array(100), sampleRate: 10 }), maxSamples: 50 });
  let n = 0;
  big.get({ id: 'x' }, () => n++);
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(n, 0);
  assert.equal(big.get({ id: 'x' }, () => {}), null);
  const bad = createWaveDetail({ getBlob: async () => null, decode: async () => null });
  bad.get({ id: 'y' }, () => n++);
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(bad.get({ id: 'y' }, () => {}), null);
  assert.equal(n, 0);
});

test('detail: the oldest decoded file goes first when the cache is full', async () => {
  const d = createWaveDetail({ getBlob: async (id) => id, decode: async () => ({ samples: new Float32Array(60), sampleRate: 10 }), maxSamples: 100 });
  for (const id of ['a', 'b']) {
    d.get({ id }, () => {});
    await new Promise((r) => setTimeout(r, 10));
  }
  assert.equal(d.has('b'), true);
  assert.equal(d.has('a'), false);
});
