// Time signatures: bar maths shared by the tab, drum chart, rhythm game, MIDI and beat-line layers, and the
// edits Tab Studio makes (song time signature, a change from one bar on). Pure functions: no DOM.

export const DENOMINATORS = [2, 4, 8, 16];
export const SIG_PRESETS = ['4/4', '3/4', '6/8', '12/8', '5/4', '7/8', '2/4', '9/8', '9/4', '11/8', '5/8', '7/4', '15/16'];
export const MAX_BEATS = 32;

/** A safe [numerator 1-32, denominator 2|4|8|16] from whatever was typed or loaded. */
export function cleanSig(num, den) {
  const n = Math.max(1, Math.min(MAX_BEATS, Math.round(+num) || 4));
  const d = DENOMINATORS.includes(+den) ? +den : 4;
  return [n, d];
}
export const parseSig = (s) => {
  const m = /^\s*(\d+)\s*\/\s*(\d+)\s*$/.exec(String(s));
  return m ? cleanSig(m[1], m[2]) : null;
};
export const sigText = (ts) => `${ts[0]}/${ts[1]}`;

/**
 * How a bar's note units (the denominator's note, e.g. eighths in 9/8) group into beats.
 * Over 8ths and 16ths, threes: 6/8 is 3+3, 9/8 is 3+3+3, 15/16 is five threes; 3s then 2s for the rest
 * (7/8 is 3+2+2, 11/8 is 3+3+3+2, 5/8 is 3+2). Over halves and quarters every unit is a beat.
 */
export function beatGroups(num, den) {
  const [n, d] = cleanSig(num, den);
  if (d < 8 || n <= 3) return Array.from({ length: d < 8 ? n : 1 }, () => (d < 8 ? 1 : n));
  const out = Array.from({ length: Math.floor(n / 3) }, () => 3);
  const rest = n % 3;
  if (rest === 2) out.push(2);
  else if (rest === 1) out.splice(out.length - 1, 1, 2, 2); // 4 left after the threes: 3+1 becomes 2+2
  return out;
}

const cache = new Map();
/**
 * The pulses of one bar: [{ unit, at (0..1 of the bar), level }]. Level 0 is the downbeat, 1 a beat
 * (the start of a group), 2 a note unit inside a group (the eighths of a 9/8 beat).
 * In 4/4: four pulses, levels 0 1 1 1.
 */
export function pulses(num, den) {
  const [n, d] = cleanSig(num, den);
  const key = `${n}/${d}`;
  let out = cache.get(key);
  if (out) return out;
  out = [];
  let unit = 0;
  for (const g of beatGroups(n, d)) {
    for (let k = 0; k < g; k++, unit++) out.push({ unit, at: unit / n, level: unit === 0 ? 0 : k === 0 ? 1 : 2 });
  }
  cache.set(key, out);
  return out;
}

/** Beats a bar of this signature has (the pulses that are not inside a group). */
export const beatCount = (num, den) => pulses(num, den).filter((p) => p.level < 2).length;

/** The pulse positions of a bar from the timeline's bar entry ({ time, duration, num?, den? }); 4/4 when it has no signature. */
export const barPulses = (bar) => pulses(bar && bar.num ? bar.num : 4, bar && bar.den ? bar.den : 4);

/**
 * Pulse lines between `from` and `to` seconds: [{ time, level, bar }].
 * `bars` are the file's bars ({ time, duration, num, den }, in playing order). Past either end the first or last bar
 * repeats when `extend` is set. Without bars, `fb` = { len (s), num, den } lays bars of that length from time 0
 * (4/4 of `len` by default), the way charts without bars have always been drawn.
 */
export function gridLines(bars, from, to, { len = 2, num = 4, den = 4, extend = false } = {}) {
  const out = [];
  if (!bars || !bars.length) {
    const ps = pulses(num, den);
    const unitLen = len / ps.length;
    for (let k = Math.floor(from / len) - 1; k * len <= to; k++) {
      for (const p of ps) {
        const time = (k * ps.length + p.unit) * unitLen;
        if (time >= from && time <= to) out.push({ time, level: p.level, bar: k });
      }
    }
    return out;
  }
  const add = (t0, dur, bar, idx) => {
    for (const p of barPulses(bar)) {
      const time = t0 + dur * p.at;
      if (time >= from && time <= to) out.push({ time, level: p.level, bar: idx });
    }
  };
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    if (b.time > to) break;
    if (b.time + b.duration >= from) add(b.time, b.duration, b, i);
  }
  if (extend) {
    const last = bars[bars.length - 1];
    const first = bars[0];
    if (last.duration > 0) for (let t = last.time + last.duration, k = 0; t <= to && k < 4000; t += last.duration, k++) add(t, last.duration, last, bars.length + k);
    if (first.duration > 0) for (let t = first.time - first.duration, k = 1; t + first.duration >= from && k < 4000; t -= first.duration, k++) add(t, first.duration, first, -k);
  }
  return out;
}

/** The bar entry that plays at time t (the last one before t), or null. */
export function barAtTime(bars, t) {
  if (!bars || !bars.length) return null;
  let lo = 0;
  let hi = bars.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (bars[mid].time <= t) lo = mid;
    else hi = mid - 1;
  }
  return bars[lo];
}

// ---- Tab Studio edits (model = the tab editor's model: ts, tsBars, tracks[].bars) ----

const same = (a, b) => a[0] === b[0] && a[1] === b[1];
const blank = (bar) => bar.beats.every((b) => b.rest && !(b.notes && b.notes.length));

/** The signature in force at bar `bi` (the last change at or before it, else the song's). */
export function sigAt(model, bi) {
  let ts = model.ts;
  let at = -1;
  for (const [k, v] of Object.entries(model.tsBars || {})) {
    const i = Number(k);
    if (i <= bi && i > at) {
      at = i;
      ts = v;
    }
  }
  return ts;
}

/** The bar a time signature change at `bi` runs until (the next change, or the end). */
function runEnd(model, bi, count) {
  let end = count;
  for (const k of Object.keys(model.tsBars || {})) {
    const i = Number(k);
    if (i > bi && i < end) end = i;
  }
  return end;
}

/** Bars with only rests are refilled for their new signature (bars with notes keep them: the check flags them). */
function refill(model, from, to, emptyBar) {
  for (const t of model.tracks) {
    for (let i = from; i < to && i < t.bars.length; i++) {
      const m = model.marks && model.marks[i];
      if (blank(t.bars[i]) && !(m && m.pickup)) t.bars[i] = emptyBar(sigAt(model, i));
    }
  }
}

/** The song's signature (what bar 1 and every bar without a change of its own uses). */
export function setSongSig(model, ts, emptyBar) {
  model.ts = cleanSig(ts[0], ts[1]);
  const count = Math.max(0, ...model.tracks.map((t) => t.bars.length));
  refill(model, 0, runEnd(model, 0, count), emptyBar);
}

/** "Change time signature here": bar `bi` and every bar after it, until the next change. At bar 1 this is the song's signature. */
export function setBarSig(model, bi, ts, emptyBar) {
  const sig = cleanSig(ts[0], ts[1]);
  if (bi <= 0) return setSongSig(model, sig, emptyBar);
  const count = Math.max(0, ...model.tracks.map((t) => t.bars.length));
  if (!model.tsBars) model.tsBars = {};
  if (same(sig, sigAt(model, bi - 1))) delete model.tsBars[bi];
  else model.tsBars[bi] = sig;
  if (!Object.keys(model.tsBars).length) delete model.tsBars;
  refill(model, bi, runEnd(model, bi, count), emptyBar);
}

const songBarCache = new WeakMap();
/**
 * The bars of the first tab, drum chart or MIDI layer that has any, in song time ({ time, duration, num, den }),
 * or null. `barsOf(layer)` returns that layer's timeline bars. Used by layers set to "Follow the tab/MIDI".
 */
export function followBars(layers, barsOf) {
  for (const l of layers || []) {
    if (!(l.type === 'tab' || l.type === 'drums' || l.type === 'midi') || !l.mediaId) continue;
    const bars = barsOf(l);
    if (!bars || !bars.length) continue;
    const off = l.offset || 0;
    const sc = l.tempoScale || 1;
    const key = `${off}|${sc}`;
    let per = songBarCache.get(bars);
    if (!per || per.key !== key) {
      per = { key, list: bars.map((b) => ({ ...b, time: b.time / sc + off, duration: b.duration / sc })) };
      songBarCache.set(bars, per);
    }
    return per.list;
  }
  return null;
}

/** Remove the change at bar `bi`: the bars take the signature before it. False when there is none. */
export function removeBarSig(model, bi, emptyBar) {
  if (!model.tsBars || !model.tsBars[bi]) return false;
  const count = Math.max(0, ...model.tracks.map((t) => t.bars.length));
  const end = runEnd(model, bi, count);
  delete model.tsBars[bi];
  if (!Object.keys(model.tsBars).length) delete model.tsBars;
  refill(model, bi, end, emptyBar);
  return true;
}
