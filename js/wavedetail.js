// Multi-resolution waveform peaks for the timeline. Every file keeps its coarse overview (rec.peaks, 50 pairs per
// second, read at load). Zoomed in past that, finer levels are worked out from the decoded samples in tiles of
// TILE_SEC, only for the part on screen, and kept per file and level. Pure maths here; the decoding is injected.

export const BASE_PER_SEC = 50; // the overview in rec.peaks
export const LEVEL_PER_SEC = [BASE_PER_SEC, 150, 450, 1350]; // peak pairs per second; level 0 is the overview
export const TILE_SEC = 16;
const MAX_TILES = 300; // ~50 MB at the finest level
const EXACT_BIN = 512; // a bin of more samples than this is read with a stride (the same shortcut computePeaks takes)
export const MAX_CACHED_SAMPLES = 48e6; // ~190 MB of Float32: one 18 minute song. shortcut: a longer file keeps the overview only

/** The level whose peaks are at least as dense as the screen: level 0 up to the overview's own density (so the
 * look at the default zoom is unchanged), then the first level with one pair or more per screen pixel. */
export function levelFor(pxPerSec) {
  if (!(pxPerSec > BASE_PER_SEC)) return 0;
  for (let i = 1; i < LEVEL_PER_SEC.length; i++) if (LEVEL_PER_SEC[i] >= pxPerSec) return i;
  return LEVEL_PER_SEC.length - 1;
}

/** Tile numbers [first, last] that cover seconds [from, to) at a level. */
export function tilesFor(from, to) {
  const a = Math.max(0, Math.floor(from / TILE_SEC));
  const b = Math.max(a, Math.ceil(to / TILE_SEC) - 1);
  return [a, b];
}

/** Min/max pairs of one tile: `perSec` bins a second, from sample (tile * TILE_SEC * sampleRate) on. */
export function computeTile(samples, sampleRate, perSec, tile) {
  const bins = TILE_SEC * perSec;
  const out = new Float32Array(bins * 2);
  const binLen = sampleRate / perSec;
  const base = tile * TILE_SEC * sampleRate;
  for (let b = 0; b < bins; b++) {
    const s0 = Math.floor(base + b * binLen);
    const s1 = Math.min(samples.length, Math.floor(base + (b + 1) * binLen));
    let lo = 0;
    let hi = 0;
    const step = Math.max(1, Math.floor((s1 - s0) / EXACT_BIN));
    for (let i = s0; i < s1; i += step) {
      const v = samples[i];
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    out[b * 2] = lo;
    out[b * 2 + 1] = hi;
  }
  return out;
}

/**
 * The detail store. `getBlob(id)` gives a file's data, `decode(blob)` gives { samples (mono Float32Array), sampleRate }.
 * get(rec, level, from, to, onReady) -> { perSec, range(t0, t1) -> [lo, hi] } when every tile for the span is there,
 * else null (and onReady is called once the file is decoded, so the caller can ask again).
 */
export function createWaveDetail({ getBlob, decode, maxSamples = MAX_CACHED_SAMPLES }) {
  const decoded = new Map(); // id -> { samples, sampleRate }, oldest first
  const loading = new Map(); // id -> Promise
  const failed = new Set();
  const tiles = new Map(); // `${id}|${level}|${tile}` -> Float32Array

  function remember(id, d) {
    decoded.delete(id);
    if (d.samples.length > maxSamples) return false;
    decoded.set(id, d);
    let total = 0;
    for (const v of decoded.values()) total += v.samples.length;
    for (const k of [...decoded.keys()]) {
      if (total <= maxSamples || k === id) break;
      total -= decoded.get(k).samples.length;
      decoded.delete(k);
    }
    return true;
  }

  function load(id, onReady) {
    let p = loading.get(id);
    if (!p) {
      p = Promise.resolve()
        .then(() => getBlob(id))
        .then((blob) => (blob ? decode(blob) : null))
        .then((d) => {
          if (!d || !remember(id, d)) failed.add(id);
        })
        .catch(() => failed.add(id))
        .finally(() => loading.delete(id));
      loading.set(id, p);
    }
    p.then(() => !failed.has(id) && onReady && onReady());
  }

  function get(rec, level, from, to, onReady) {
    if (!rec || level < 1 || failed.has(rec.id)) return null;
    const d = decoded.get(rec.id);
    if (!d) {
      load(rec.id, onReady);
      return null;
    }
    decoded.delete(rec.id); // most recently used goes last
    decoded.set(rec.id, d);
    const perSec = LEVEL_PER_SEC[level];
    const [a, b] = tilesFor(from, to);
    const got = [];
    for (let t = a; t <= b; t++) {
      const key = `${rec.id}|${level}|${t}`;
      let tile = tiles.get(key);
      if (!tile) {
        tile = computeTile(d.samples, d.sampleRate, perSec, t);
        tiles.set(key, tile);
        if (tiles.size > MAX_TILES) tiles.delete(tiles.keys().next().value);
      }
      got.push(tile);
    }
    const binsPerTile = TILE_SEC * perSec;
    const last = Math.ceil((d.samples.length / d.sampleRate) * perSec);
    return {
      perSec,
      range(t0, t1) {
        let lo = 0;
        let hi = 0;
        const e = Math.min(last - 1, Math.ceil(t1 * perSec));
        for (let k = Math.max(0, Math.floor(t0 * perSec)); k <= e; k++) {
          const tile = got[Math.floor(k / binsPerTile) - a];
          if (!tile) continue;
          const i = (k % binsPerTile) * 2;
          if (tile[i] < lo) lo = tile[i];
          if (tile[i + 1] > hi) hi = tile[i + 1];
        }
        return [lo, hi];
      },
    };
  }

  return { get, has: (id) => decoded.has(id), forget: (id) => decoded.delete(id) };
}

/** The real decoder: the whole file once, to mono at 44.1 kHz (as the overview was made). */
export async function decodeMono(blob) {
  const Ctx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const audio = await new Ctx(1, 2, 44100).decodeAudioData(await blob.arrayBuffer());
  const ch0 = audio.getChannelData(0);
  let mono = ch0;
  if (audio.numberOfChannels > 1) {
    const ch1 = audio.getChannelData(1);
    mono = new Float32Array(ch0.length);
    for (let i = 0; i < ch0.length; i++) mono[i] = (ch0[i] + ch1[i]) * 0.5;
  }
  return { samples: mono, sampleRate: audio.sampleRate };
}
