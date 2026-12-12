// Exact waveform for the timeline when zoomed in. Every file keeps its coarse overview (rec.peaks, 50 pairs per
// second, read at load). Zoomed in past that, each screen pixel is drawn from the decoded samples it covers (min and max of
// exactly those samples), so a pixel shows its own slice of the sound and nothing from its neighbours, at any zoom, and
// the same column looks the same however the view was scrolled or zoomed into. (The old fixed levels of 150/450/1350
// pairs a second were read with floor/ceil bins that smeared a peak one bin sideways, by an amount that changed with every
// zoom step and scroll, so the waveform shimmered.) Pure maths here; the decoding is injected.

export const BASE_PER_SEC = 50; // the overview in rec.peaks
export const MAX_CACHED_SAMPLES = 48e6; // ~190 MB of Float32: one 18 minute song. shortcut: a longer file keeps the overview only

/** Whether the exact samples are used at this zoom: past the overview's own density (so the default look is unchanged). */
export const useDetail = (pxPerSec) => pxPerSec > BASE_PER_SEC;

/**
 * The detail store. `getBlob(id)` gives a file's data, `decode(blob)` gives { samples (mono Float32Array), sampleRate }.
 * get(rec, onReady) -> { range(t0, t1) -> [lo, hi] } once the file is decoded, else null (and onReady is called once it
 * is, so the caller can ask again). range() is the min and max (never closer to 0 than 0) of the samples in [t0, t1).
 */
export function createWaveDetail({ getBlob, decode, maxSamples = MAX_CACHED_SAMPLES }) {
  const decoded = new Map(); // id -> { samples, sampleRate }, oldest first
  const loading = new Map(); // id -> Promise
  const failed = new Set();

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

  function get(rec, onReady) {
    if (!rec || failed.has(rec.id)) return null;
    const d = decoded.get(rec.id);
    if (!d) {
      load(rec.id, onReady);
      return null;
    }
    decoded.delete(rec.id); // most recently used goes last
    decoded.set(rec.id, d);
    const { samples, sampleRate: sr } = d;
    return {
      range(t0, t1) {
        // the samples whose start lies in [t0, t1); a pixel narrower than a sample still takes the one it falls in, and
        // reaches to the next so a very deep zoom draws a connected line, not dots
        if (t0 * sr >= samples.length) return [0, 0];
        const a = Math.max(0, Math.ceil(t0 * sr - 1e-9));
        const b = Math.max(a + 1, Math.min(samples.length, Math.ceil(t1 * sr - 1e-9)));
        let lo = 0;
        let hi = 0;
        for (let i = a; i < b && i < samples.length; i++) {
          const v = samples[i];
          if (v < lo) lo = v;
          if (v > hi) hi = v;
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
