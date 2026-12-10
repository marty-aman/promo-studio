// Effect settings for the lyric motion effects: pulse timing and size, shake, glitch, neon flicker, wave,
// bounce, the poster's slam and the tunnel's speed. Saved as lyricStyle.fx (and a line's own line.fx);
// the pulse tempo is lyricStyle.tempo (see tempo.js gridOf). Every setting missing means "as before":
// the multipliers default to 1 and the maths multiplies by them, so old projects render exactly as they did.
// Pure functions only, so they are unit tested.
import { beatEnvelope } from './core.js';
import { gridOf } from './tempo.js';
import { WIPE_DIRS, TRACK_DIRS, FLASH_LOOKS, LETTER_MODES } from './lyricanim.js';

/** How often the pulse hits, in beats. */
export const DIVISIONS = [
  ['1', 'Every beat'],
  ['2', 'Every 2 beats'],
  ['0.5', 'Every half beat'],
  ['4', 'Every bar (4 beats)'],
  // other bar lengths (3/4, 5/4, 6/8, 7/4, 9/8, 11/8…): the pulse counts beats from the first one, it does not read the tab's bars
  ['3', 'Every 3 beats'],
  ['5', 'Every 5 beats'],
  ['6', 'Every 6 beats'],
  ['7', 'Every 7 beats'],
  ['8', 'Every 8 beats'],
  ['9', 'Every 9 beats'],
  ['11', 'Every 11 beats'],
];
const DIV_VALUES = [1, 2, 0.5, 4, 3, 5, 6, 7, 8, 9, 11];

const pct = (v) => `${Math.round(v * 100)}%`;
const times = (v) => `×${(+v).toFixed(2)}`;

/**
 * Every setting: [default, min, max, step, label, format]. Multipliers (×1 = as before) for the old constants,
 * so the defaults reproduce today's look exactly.
 */
export const FX_FIELDS = {
  // pulse on the beat ('beat' animation, the poster's pulse, the tunnel's frames)
  div: [1, 0.5, 4, 0.5, 'Pulse every', null],
  len: [1, 0.25, 4, 0.05, 'Pulse length', times],
  pulse: [1, 0, 4, 0.05, 'Pulse size', pct],
  // shake (any lyric style; off unless you turn it up)
  shake: [0, 0, 1, 0.01, 'Shake amount', pct],
  shakeSpeed: [1, 0.1, 4, 0.05, 'Shake speed', times],
  // glitch: the word jitter, the colour split, how often it fires after the start
  glitchAmt: [1, 0, 4, 0.05, 'Glitch amount', pct],
  glitchSpeed: [1, 0.1, 4, 0.05, 'Glitch speed', times],
  glitchRate: [1, 0, 5, 0.1, 'Glitch how often', times],
  // neon flicker
  neonFlicker: [1, 0, 4, 0.05, 'Flicker-on length', times],
  neonHum: [1, 0, 5, 0.1, 'Glow hum amount', pct],
  neonSpeed: [1, 0.1, 4, 0.05, 'Glow hum speed', times],
  // wave
  waveAmt: [1, 0, 4, 0.05, 'Wave height', pct],
  waveSpeed: [1, 0.1, 4, 0.05, 'Wave speed', times],
  waveSpread: [1, 0, 4, 0.05, 'Wave spread', times],
  // words drop & bounce
  bounceHeight: [1, 0, 3, 0.05, 'Drop height', pct],
  bounceTime: [1, 0.25, 4, 0.05, 'Bounce length', times],
  // kinetic poster
  slamShake: [1, 0, 5, 0.1, 'Slam shake', pct],
  slamSpeed: [1, 0.1, 4, 0.05, 'Slam shake speed', times],
  // 3D tunnel
  tunnelSpeed: [1, 0, 4, 0.05, 'Tunnel speed', times],
  // wipe reveal entrance: which way it uncovers (lyricanim.js WIPE_DIRS) and how long it takes
  wipeDir: [0, 0, 3, 1, 'Wipe direction', (v) => WIPE_DIRS[Math.round(v)] || WIPE_DIRS[0]],
  wipeLen: [1, 0.25, 4, 0.05, 'Wipe length', times],
  // tracking entrance: wide to tight or tight to wide, and how wide
  trackDir: [0, 0, 1, 1, 'Letter spacing', (v) => TRACK_DIRS[Math.round(v)] || TRACK_DIRS[0]],
  trackAmt: [1, 0, 3, 0.05, 'Spacing amount', pct],
  // flash hit (style.hit): how strong, white or inverted
  flashAmt: [1, 0.1, 1, 0.05, 'Flash strength', pct],
  flashLook: [0, 0, 1, 1, 'Flash look', (v) => FLASH_LOOKS[Math.round(v)] || FLASH_LOOKS[0]],
  // ghost echo (style.echo): how visible, how big, how far
  echoAmt: [1, 0, 3, 0.05, 'Echo strength', pct],
  echoSize: [1, 0, 3, 0.05, 'Echo size', times],
  echoDist: [1, 0, 4, 0.05, 'Echo distance', times],
  // wave 2: per-letter stagger entrance (which way the letters come in, and the gap between letters)
  letterMode: [0, 0, 2, 1, 'Letters move', (v) => LETTER_MODES[Math.round(v)] || LETTER_MODES[0]],
  letterStagger: [1, 0, 3, 0.05, 'Letter stagger', times],
  // build then hold entrance: the size of the last word, which lands and stays
  holdSize: [1.2, 1, 2, 0.05, 'Last word size', times],
  // horizontal ticker display: where the crawl speed comes from, how fast, and the gap between lines
  tickerLock: [1, 0, 1, 1, 'Crawl pace', (v) => (Math.round(v) ? 'Tempo (one line per bar)' : 'Set by hand')],
  tickerSpeed: [1, 0.1, 4, 0.05, 'Crawl speed', times],
  tickerGap: [1, 0.3, 4, 0.05, 'Gap between lines', times],
  // scatter exit: how far the words fly and how much they spin
  scatterDist: [1, 0.2, 3, 0.05, 'Scatter distance', times],
  scatterSpin: [1, 0, 3, 0.05, 'Scatter spin', times],
  // smoke / ash exit: how high the letters rise, how blurred they get, how far apart they start
  ashDrift: [1, 0, 3, 0.05, 'Smoke rise', times],
  ashBlur: [1, 0, 3, 0.05, 'Smoke blur', times],
  ashStagger: [1, 0, 2, 0.05, 'Ash stagger', times],
  // cut-paper strips: how tilted, mixed fonts on or off, how hard they jump on the beat
  paperTilt: [1, 0, 3, 0.05, 'Strip tilt', times],
  paperFonts: [0, 0, 1, 1, 'Mixed fonts', (v) => (Math.round(v) ? 'On' : 'Off')],
  paperJump: [1, 0, 3, 0.05, 'Jump on the beat', pct],
};
// settings that pick one of a few choices (a slider with named stops): saved as whole numbers
const STEP_FIELDS = ['wipeDir', 'trackDir', 'flashLook', 'letterMode', 'tickerLock', 'paperFonts'];
export const SHAKE_DIRS = [['both', 'All ways'], ['x', 'Side to side'], ['y', 'Up and down']];

/** A setting's value: the line's or style's own, else its default. */
export const fxv = (fx, key) => {
  const v = fx && fx[key];
  return typeof v === 'number' && Number.isFinite(v) ? v : FX_FIELDS[key][0];
};

/**
 * A clean copy of a saved fx object: known keys only, numbers kept in range, junk dropped. null when empty.
 * explicit: keep "Shake on the beat" off and "All ways" too (a look's own fx, lookapply.js: they must win over the
 * shared settings underneath, so they are written out even at their defaults).
 */
export function cleanFx(fx, { explicit = false } = {}) {
  if (!fx || typeof fx !== 'object') return null;
  const out = {};
  for (const [k, [, min, max]] of Object.entries(FX_FIELDS)) {
    const n = typeof fx[k] === 'string' ? parseFloat(fx[k]) : fx[k];
    if (typeof n !== 'number' || !Number.isFinite(n)) continue;
    out[k] = k === 'div' ? (DIV_VALUES.includes(n) ? n : 1) : Math.max(min, Math.min(max, STEP_FIELDS.includes(k) ? Math.round(n) : n));
  }
  if (fx.shakeBeat === true || (explicit && fx.shakeBeat === false)) out.shakeBeat = fx.shakeBeat;
  if (SHAKE_DIRS.some(([d]) => d === fx.shakeDir) && (explicit || fx.shakeDir !== 'both')) out.shakeDir = fx.shakeDir;
  return Object.keys(out).length ? out : null;
}

/**
 * Saved effect settings made safe on load (normalizeProject): junk dropped, numbers in range, an empty fx
 * removed; the same for a look's own fx (line.style.fx, from a look theme) and a line's per-word settings
 * (line.wordFx). Lines without fx are passed through
 * as they are. Returns { lyricStyle, lyrics }.
 */
export function cleanLyricFx(lyricStyle, lyrics) {
  const st = { ...lyricStyle };
  if ('fx' in st) {
    const c = cleanFx(st.fx);
    if (c) st.fx = c;
    else delete st.fx;
  }
  if (st.tempo && !(st.tempo.bpm > 0)) delete st.tempo;
  const list = Array.isArray(lyrics)
    ? lyrics.map((l) => {
        if (l && l.style && typeof l.style === 'object' && 'fx' in l.style) {
          const c = cleanFx(l.style.fx, { explicit: true });
          const { fx, ...st2 } = l.style;
          l = { ...l, style: c ? { ...st2, fx: c } : st2 };
        }
        if (l && 'wordFx' in l) {
          const w = cleanWordFx(l.wordFx);
          const { wordFx, ...rest } = l;
          l = w ? { ...rest, wordFx: w } : rest;
        }
        if (!l || !('fx' in l)) return l;
        const c = cleanFx(l.fx);
        const { fx, ...rest } = l;
        return c ? { ...rest, fx: c } : rest;
      })
    : lyrics;
  return { lyricStyle: st, lyrics: list };
}

/** Which effects a lyric style moves with, so the Effect settings group shows only those. */
export function fxGroups(style) {
  const display = style.display || 'line';
  const anim = style.animation || 'none';
  const g = [];
  if (display === 'poster' || display === 'tunnel' || (display === 'line' && anim === 'beat')) g.push('pulse');
  if (display === 'line' && ['glitch', 'neon', 'wave', 'bounce'].includes(anim)) g.push(anim);
  // wave 1 animations (lyricanim.js): the wipe and tracking entrances, the flash hit and the ghost echo (style.hit,
  // style.echo: a look theme never sets them, so its own settings stay as they were)
  if (display === 'line' && (anim === 'wipe' || anim === 'tracking')) g.push(anim);
  if (display === 'line' && style.hit) {
    if (style.hit === 'div' && !g.includes('pulse')) g.unshift('pulse');
    g.push('flash');
  }
  if (display === 'line' && style.echo) g.push('echo');
  // wave 2 (lyricanim.js, exits.js): the entrances by id, the ticker display, the scatter and ash exits
  if (display === 'line' && ['letters', 'buildhold', 'paper'].includes(anim)) g.push(anim);
  if (display === 'ticker') g.push('ticker');
  if (display === 'line' && ['scatter', 'ash'].includes(style.outAnimation)) g.push(style.outAnimation);
  if (display === 'poster') g.push('slam');
  if (display === 'tunnel') g.push('tunnel');
  g.push('shake');
  return g;
}

/** The settings each group shows. */
export const GROUP_FIELDS = {
  pulse: ['div', 'len', 'pulse'],
  glitch: ['glitchAmt', 'glitchSpeed', 'glitchRate'],
  neon: ['neonFlicker', 'neonHum', 'neonSpeed'],
  wave: ['waveAmt', 'waveSpeed', 'waveSpread'],
  bounce: ['bounceHeight', 'bounceTime'],
  slam: ['slamShake', 'slamSpeed'],
  tunnel: ['tunnelSpeed'],
  shake: ['shake', 'shakeSpeed'],
  wipe: ['wipeDir', 'wipeLen'],
  tracking: ['trackDir', 'trackAmt'],
  flash: ['flashAmt', 'flashLook'],
  echo: ['echoAmt', 'echoSize', 'echoDist'],
  letters: ['letterMode', 'letterStagger'],
  buildhold: ['holdSize'],
  ticker: ['tickerLock', 'tickerSpeed', 'tickerGap'],
  scatter: ['scatterDist', 'scatterSpin'],
  ash: ['ashDrift', 'ashBlur', 'ashStagger'],
  paper: ['paperTilt', 'paperFonts', 'paperJump'],
};
export const GROUP_LABEL = { pulse: 'Pulse on the beat', glitch: 'Glitch', neon: 'Neon flicker', wave: 'Wave', bounce: 'Drop & bounce', slam: 'Poster slam', tunnel: 'Tunnel', shake: 'Shake', wipe: 'Wipe reveal', tracking: 'Tracking', flash: 'Flash hit', echo: 'Ghost echo', letters: 'Letter stagger', buildhold: 'Build then hold', ticker: 'Ticker', scatter: 'Scatter exit', ash: 'Smoke / ash exit', paper: 'Paper strips' };

/** Does the lyric beat need its own maths (own tempo, division or length), or is it the frame's beat? */
export const ownBeat = (style, fx) => !!(style && style.tempo && style.tempo.bpm > 0) || fxv(fx, 'div') !== 1 || fxv(fx, 'len') !== 1;

/**
 * Beat envelope with a division: 1 on a pulse, decaying like beatEnvelope until the next one.
 * grid: { beats, period?, first? } or null (the old 120 BPM grid from 0). div: pulses every `div` beats
 * (0.5 = on each beat and halfway between). Whole divisions count from the grid's first beat (`first`,
 * else the first beat), so "Every bar" lands on the beat you set as the first one.
 */
export function divEnvelope(grid, ts, div = 1, decay = 9) {
  const beats = grid && grid.beats && grid.beats.length ? grid.beats : null;
  if (div === 1) return beatEnvelope(beats || undefined, ts, decay);
  let last;
  if (beats) {
    if (ts < beats[0]) return 0;
    let lo = 0;
    let hi = beats.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (beats[mid] <= ts) lo = mid;
      else hi = mid - 1;
    }
    if (div < 1) {
      const step = beats[lo + 1] !== undefined ? beats[lo + 1] - beats[lo] : lo > 0 ? beats[lo] - beats[lo - 1] : grid.period || 0.5;
      const half = beats[lo] + step / 2;
      last = ts >= half ? half : beats[lo];
    } else {
      const n = Math.round(div);
      const period = grid.period || (beats.length > 1 ? beats[1] - beats[0] : 0.5);
      const k0 = Number.isFinite(grid.first) ? Math.round((grid.first - beats[0]) / period) : 0;
      let i = lo - ((((lo - k0) % n) + n) % n);
      if (i < 0) return 0;
      last = beats[i];
    }
  } else {
    if (ts < 0) return 0;
    const p = 0.5 * div;
    last = Math.floor(ts / p) * p;
  }
  return Math.exp(-(ts - last) * decay);
}

/**
 * The beat (0..1) the lyrics move to at song time ts. `frameBeat` is the frame's project beat: used unchanged
 * when nothing is set, so old projects keep their exact look.
 */
export function lyricBeat(project, fx, ts, frameBeat) {
  const st = project.lyricStyle;
  if (!ownBeat(st, fx)) return frameBeat;
  return divEnvelope(gridOf(project, st), ts, fxv(fx, 'div'), 9 / fxv(fx, 'len'));
}

/**
 * The shake offset at song time ts for text of size px: { dx, dy, rot } or null when shake is off.
 * `noise` is the renderer's frame-stable noise; `beat` scales it when "Shake on the beat" is on.
 */
export function shakeOffset(fx, ts, px, beat, noise, seed = 0) {
  const amt = fxv(fx, 'shake');
  if (!(amt > 0)) return null;
  const k = amt * (fx.shakeBeat ? beat : 1);
  const f = Math.floor(ts * 30 * fxv(fx, 'shakeSpeed'));
  const dir = fx.shakeDir || 'both';
  const r = px * 0.25 * k;
  return {
    dx: dir === 'y' ? 0 : (noise(f * 1.3 + 11 + seed) - 0.5) * 2 * r,
    dy: dir === 'x' ? 0 : (noise(f * 1.7 + 53 + seed) - 0.5) * 2 * r,
    rot: dir === 'both' ? (noise(f + 97 + seed) - 0.5) * 0.08 * k : 0,
  };
}

/** The glitch's "fires again" threshold on the noise: higher rate, more often (×1 is the old 0.93). */
export const glitchThreshold = (fx) => {
  const r = fxv(fx, 'glitchRate');
  return r === 1 ? 0.93 : Math.max(0, 1 - 0.07 * r);
};

/** Is any setting changed from its default? */
export const fxChanged = (fx) => !!cleanFx(fx);

// ---- per-word effect settings: line.wordFx = [{ i, w, shake?, pulse?, glitch?, size?, color? }]
// One entry per word you tuned (its index and the word, so editing the text marks it out of date, like key words).
// A word's own value wins over the line's, the look's and the shared settings (which lineStyle has already merged
// into the line's fx): word > line > look > song. Missing values mean "as the line", so a line with no wordFx draws
// exactly as before.

/** [default, min, max, step, label, format]; the default is only for the slider when nothing is inherited. */
export const WORD_FX_FIELDS = {
  shake: [0, 0, 1, 0.01, 'Shake amount', pct],
  pulse: [0, 0, 4, 0.05, 'Pulse size', pct],
  glitch: [0, 0, 4, 0.05, 'Glitch amount', pct],
  size: [1, 0.5, 3, 0.05, 'Size boost', times],
};
const WORD_HEX = /^#[\da-f]{6}$/i;
const wPlain = (s) => String(s).toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const wWords = (text) => String(text || '').split(/\s+/).filter(Boolean);

/** A clean copy of one saved entry ({ i, w } plus the values in range), or null when it holds no value. */
function cleanWordEntry(e) {
  if (!e || typeof e !== 'object' || !Number.isInteger(e.i) || e.i < 0 || typeof e.w !== 'string' || !e.w) return null;
  const out = { i: e.i, w: e.w };
  for (const [k, [, min, max]] of Object.entries(WORD_FX_FIELDS)) {
    const n = e[k];
    if (typeof n === 'number' && Number.isFinite(n)) out[k] = Math.max(min, Math.min(max, n));
  }
  if (typeof e.color === 'string' && WORD_HEX.test(e.color)) out.color = e.color;
  return Object.keys(out).length > 2 ? out : null;
}

/** A clean copy of a saved line.wordFx (one entry per word index, sorted), or undefined when nothing is left. */
export function cleanWordFx(list) {
  if (!Array.isArray(list)) return undefined;
  const by = new Map();
  for (const e of list) {
    const c = cleanWordEntry(e);
    if (c) by.set(c.i, c);
  }
  return by.size ? [...by.values()].sort((a, b) => a.i - b.i) : undefined;
}

/** Is an entry out of date (the word at its index is not the word it was set on)? */
const entryStale = (words, e) => wPlain(words[e.i]) !== wPlain(e.w) || !wPlain(e.w);

/** Did the words change since any word was tuned? */
export function wordFxStale(line) {
  const list = line && line.wordFx;
  if (!Array.isArray(list) || !list.length) return false;
  const words = wWords(line.text);
  return list.some((e) => entryStale(words, e));
}

/** The word settings that still fit the line, as a Map index -> entry, or null when there are none. */
export function wordFxOf(line) {
  const list = line && line.wordFx;
  if (!Array.isArray(list) || !list.length) return null;
  const words = wWords(line.text);
  const m = new Map();
  for (const e of list) if (e && !entryStale(words, e)) m.set(e.i, e);
  return m.size ? m : null;
}

/**
 * line.wordFx after setting word i's `key` to v (undefined or null clears that value; key null clears the word).
 * Entries that went out of date are dropped. Returns undefined when nothing is left.
 */
export function setWordFx(line, i, key, v) {
  const words = wWords(line.text);
  const keep = (Array.isArray(line.wordFx) ? line.wordFx : []).filter((e) => e && e.i !== i && !entryStale(words, e));
  if (!(i >= 0 && i < words.length)) return cleanWordFx(line.wordFx);
  const cur = (Array.isArray(line.wordFx) ? line.wordFx : []).find((e) => e && e.i === i && !entryStale(words, e));
  const next = key == null ? null : { ...(cur || {}), i, w: words[i] };
  if (next) {
    if (v == null) delete next[key];
    else next[key] = v;
  }
  return cleanWordFx(next ? [...keep, next] : keep);
}

/**
 * What a word is drawn with: { shake, pulse, glitch, size, color, own: { key: true } }. The word's own value, else the
 * line's (lineFx: the line's merged fx). Pulse and glitch count only when the line's animation uses them
 * (anim 'beat' / 'glitch'), so a fade line's word inherits no pulse; size 1 and colour null mean "as the line".
 */
export function resolveWordFx(lineFx, entry, anim) {
  const own = {};
  const pick = (k, inherited) => {
    if (entry && entry[k] != null) {
      own[k] = true;
      return entry[k];
    }
    return inherited;
  };
  return {
    shake: pick('shake', fxv(lineFx, 'shake')),
    pulse: pick('pulse', anim === 'beat' ? fxv(lineFx, 'pulse') : 0),
    glitch: pick('glitch', anim === 'glitch' ? fxv(lineFx, 'glitchAmt') : 0),
    size: pick('size', 1),
    color: pick('color', null),
    own,
  };
}

/**
 * A word's own shake, relative to the line's (so it jitters by itself while the rest of the line keeps the line's
 * shake). amt: the word's shake amount; idx: its index (a different noise seed per word). null when it adds nothing.
 */
export function wordShake(lineFx, amt, idx, ts, px, beat, noise, at = { x: 0, y: 0 }) {
  const mine = amt > 0 ? shakeOffset({ ...(lineFx || {}), shake: amt }, ts, px, beat, noise, (idx + 1) * 37.3) : null;
  const line = shakeOffset(lineFx || {}, ts, px, beat, noise);
  if (!mine && !line) return null;
  const z = { dx: 0, dy: 0, rot: 0 };
  const a = mine || z;
  const b = line || z;
  // the line's turn about the block's middle also moves a word at (x, y) by about rot × (-y, x): take that back too
  return { dx: a.dx - b.dx + b.rot * at.y, dy: a.dy - b.dy - b.rot * at.x, rot: a.rot - b.rot };
}

/**
 * A word's own pulse as a scale on top of the block's: the word ends at 1 + 0.12 × its pulse × beat, whatever the
 * line's pulse (linePulse: the line's own pulse size when the line pulses, else 0).
 */
export const wordPulseScale = (pulse, linePulse, beat) => (1 + 0.12 * pulse * beat) / (1 + 0.12 * linePulse * beat);
