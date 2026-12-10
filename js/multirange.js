// Several export ranges: pick parts of the edit (all the verses, every clip, any moments) and export each as its own
// file in one go. Nothing here knows about a song: a range is just a start and an end on the edit's timeline.
// p.rangeExport = { ranges: [{ id, label, start, end, on, cap, endCard }], caption, endCard }, absent in old saves.
//   cap: null = the project-wide caption, { mode: 'own', text } or { mode: 'none' };
//   endCard: null = the project-wide choice, true / false = this range's own.
//   caption: the project-wide caption (the same look settings as the section text, minus the per-section list);
//   endCard (set level): whether ranges get the end card after them by default.
// The single export range (js/exportrange.js, p.exportRange) is separate and unchanged. Pure; unit tested.
import { uid, layoutClips } from './core.js';
import { MIN_RANGE, toFrame } from './exportrange.js';
import { resolveRangeTokens, hasRangeToken } from './rangetoken.js';
import { cleanSectionText, defaultSectionText, sectionTextItem, addSectionText } from './sectiontext.js';

export const MAX_RANGES = 60;
const r3 = (x) => +(+x).toFixed(3);
const fin = (v) => (v === null || v === undefined || v === '' ? null : Number.isFinite(+v) ? +v : null);

/** The project-wide caption: the section-text settings without the per-section list. */
export function defaultCaption() {
  const { sections, ...rest } = defaultSectionText();
  return rest;
}
const cleanCaption = (raw) => {
  const { sections, ...rest } = cleanSectionText(raw);
  return rest;
};

export const defaultSet = () => ({ ranges: [], caption: defaultCaption(), endCard: false });

function cleanRangeItem(r) {
  if (!r || typeof r !== 'object') return null;
  const start = fin(r.start);
  const end = fin(r.end);
  if (start === null || end === null || start < 0) return null;
  const cap = r.cap && r.cap.mode === 'own' ? { mode: 'own', text: String(r.cap.text || '').slice(0, 300) } : r.cap && r.cap.mode === 'none' ? { mode: 'none' } : null;
  return {
    id: typeof r.id === 'string' && r.id ? r.id : uid('rng'),
    label: String(r.label || '').slice(0, 60),
    start: r3(start),
    end: r3(end),
    on: r.on !== false,
    cap,
    endCard: r.endCard === true || r.endCard === false ? r.endCard : null,
  };
}

/** A saved set (any age or shape) with every field filled in, or null when the project has none. */
export function cleanRangeSet(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const seen = new Set();
  const ranges = [];
  for (const r of Array.isArray(raw.ranges) ? raw.ranges : []) {
    const c = cleanRangeItem(r);
    if (!c || seen.has(c.id) || ranges.length >= MAX_RANGES) continue;
    seen.add(c.id);
    ranges.push(c);
  }
  return { ranges, caption: cleanCaption(raw.caption), endCard: raw.endCard === true };
}

/** The project's set, or an empty one. */
export const getSet = (p) => cleanRangeSet(p && p.rangeExport) || defaultSet();

/** Draft helper: make sure the draft has a set and return it for changing. */
export function ensureSet(d) {
  d.rangeExport = cleanRangeSet(d.rangeExport) || defaultSet();
  return d.rangeExport;
}

/**
 * A range clamped to the edit: { start, end, length, error }. `error` says why it cannot be exported
 * (too short, or it lies outside the edit).
 */
export function resolve(p, r) {
  const dur = Math.max(0, +(p && p.duration) || 0);
  const start = r3(Math.min(Math.max(+r.start || 0, 0), dur));
  const end = r3(Math.min(Math.max(+r.end || 0, 0), dur));
  const length = r3(end - start);
  let error = '';
  if (+r.start >= dur) error = `starts at the end of the edit (${dur.toFixed(2)} s). Move it earlier.`;
  else if (end <= start) error = 'ends before it starts. Move the end later, or the start earlier.';
  else if (length < MIN_RANGE - 1e-9) error = `is only ${length.toFixed(2)} seconds. Make it at least ${MIN_RANGE} seconds.`;
  return { start, end, length, error };
}

/** The ranges a go would export (turned on), each with its place in the list and a message when it cannot be exported. */
export function enabledRanges(p) {
  const set = getSet(p);
  return set.ranges.map((r, i) => ({ r, i })).filter((x) => x.r.on).map(({ r, i }) => ({ r, index: i, ...resolve(p, r) }));
}

/** First problem with turning the set into files, as a message ('' = good to go). */
export function setProblem(p) {
  const on = enabledRanges(p);
  if (!on.length) return 'Turn on at least one range.';
  const bad = on.find((x) => x.error);
  return bad ? `${rangeName(bad.r, bad.index)} ${bad.error}` : '';
}

export const rangeName = (r, i) => (r.label && r.label.trim() ? r.label.trim() : `Range ${i + 1}`);

/** Change one range's start and/or end (seconds). Frame-snapped, clamped to the edit, kept at least MIN_RANGE long. '' or a message. */
export function setTimes(d, id, { start, end }) {
  const set = ensureSet(d);
  const r = set.ranges.find((x) => x.id === id);
  if (!r) return 'That range is gone.';
  const a = start === undefined ? r.start : toFrame(Math.min(Math.max(+start, 0), d.duration));
  const b = end === undefined ? r.end : toFrame(Math.min(Math.max(+end, 0), d.duration));
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 'Type a time like 1:02.50 or 62.15 (second 62, frame 15).';
  if (b - a < MIN_RANGE - 1e-9) return start !== undefined && end === undefined ? `The start must be at least ${MIN_RANGE} seconds before the end (${b.toFixed(2)}).` : `The end must be at least ${MIN_RANGE} seconds after the start (${a.toFixed(2)}).`;
  r.start = a;
  r.end = b;
  return '';
}

/** Add a range at the end of the list (or after `after`). Returns { id } or { error }. */
export function addRange(d, { start, end, label = '', after = null }) {
  const set = ensureSet(d);
  if (set.ranges.length >= MAX_RANGES) return { error: `That is the most ranges (${MAX_RANGES}). Remove one first.` };
  const a = toFrame(Math.min(Math.max(+start || 0, 0), d.duration));
  const b = toFrame(Math.min(Math.max(+end || 0, 0), d.duration));
  if (b - a < MIN_RANGE - 1e-9) return { error: `A range must be at least ${MIN_RANGE} seconds long inside the edit.` };
  const item = { id: uid('rng'), label: String(label).slice(0, 60), start: a, end: b, on: true, cap: null, endCard: null };
  const at = after ? set.ranges.findIndex((x) => x.id === after) + 1 : set.ranges.length;
  set.ranges.splice(at, 0, item);
  return { id: item.id };
}

export function duplicateRange(d, id) {
  const set = ensureSet(d);
  const r = set.ranges.find((x) => x.id === id);
  if (!r) return { error: 'That range is gone.' };
  if (set.ranges.length >= MAX_RANGES) return { error: `That is the most ranges (${MAX_RANGES}). Remove one first.` };
  const copy = { ...structuredClone(r), id: uid('rng'), label: r.label ? `${r.label} copy` : '' };
  set.ranges.splice(set.ranges.indexOf(r) + 1, 0, copy);
  return { id: copy.id };
}

export function removeRange(d, id) {
  const set = ensureSet(d);
  set.ranges = set.ranges.filter((x) => x.id !== id);
}

/** Move a range up (-1) or down (+1) the list. */
export function moveRange(d, id, dir) {
  const set = ensureSet(d);
  const i = set.ranges.findIndex((x) => x.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= set.ranges.length) return false;
  [set.ranges[i], set.ranges[j]] = [set.ranges[j], set.ranges[i]];
  return true;
}

/** Quick fill: every clip on the main track becomes a range (the cuts). [{ start, end, label }] */
export function rangesFromCuts(p) {
  return layoutClips(p.clips || [])
    .filter((l) => l.end - l.start >= MIN_RANGE)
    .map((l, i) => ({ start: r3(l.start), end: r3(Math.min(l.end, p.duration)), label: `Clip ${i + 1}` }))
    .filter((x) => x.end - x.start >= MIN_RANGE);
}

/** Quick fill: equal parts of `secs` seconds from the start to the end of the picture (before the end card). A short last part joins the one before. */
export function rangesEvery(p, secs) {
  const step = Math.max(MIN_RANGE, +secs || 0);
  const to = p.endCard && p.endCard.enabled ? Math.max(0, p.duration - p.endCard.duration) : p.duration;
  const out = [];
  for (let t = 0; t < to - 1e-6; t += step) out.push({ start: r3(t), end: r3(Math.min(t + step, to)), label: `Part ${out.length + 1}` });
  if (out.length > 1 && out[out.length - 1].end - out[out.length - 1].start < MIN_RANGE) {
    const last = out.pop();
    out[out.length - 1].end = last.end;
  }
  return out;
}

/** Replace nothing: add all of `list` ([{ start, end, label }]) to the set, up to MAX_RANGES. Returns how many went in. */
export function addMany(d, list) {
  const set = ensureSet(d);
  let n = 0;
  for (const x of list) {
    if (set.ranges.length >= MAX_RANGES) break;
    const res = addRange(d, x);
    if (!res.error) n++;
  }
  return n;
}

export const slugOf = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** File names (no extension) for the turned-on ranges, in list order: <project>-<label or number>, repeats get -2, -3… */
export function fileNames(projectName, items) {
  const base = slugOf(projectName) || 'promo';
  const used = new Map();
  return items.map(({ r, index }) => {
    const tail = slugOf(r.label) || String(index + 1).padStart(2, '0');
    let name = `${base}-${tail}`;
    const n = (used.get(name) || 0) + 1;
    used.set(name, n);
    if (n > 1) name = `${name}-${n}`;
    return name;
  });
}

/** The caption words for a range: its own, none, or the project-wide text, with {x}/{n}/{number}, {label}/{range}, {total} filled in. '' = no caption. */
export function captionWords(set, r, index, position, total) {
  const raw = r.cap ? (r.cap.mode === 'none' ? '' : r.cap.text) : set.caption.text;
  return resolveRangeTokens(raw, { x: position, total, label: rangeName(r, index) }).trim();
}

/**
 * Everything the export needs for one range, without touching the edit:
 *  { start, end, duration, endCard, caption, error }
 *  - start / end: what to hand the exporter (end includes the end card when one is added);
 *  - duration: the edit's length while it is exported (the end card follows straight after the range);
 *  - endCard: true / false = what the end card should be set to ('keep' = leave the edit's own alone);
 *  - caption: { cfg, ctx } for addSectionText, or null when there is nothing to show.
 * The part of a range that overlaps the edit's own end card is cut off at the card: the card is then added again or not,
 * as this range asks. A range that lies wholly inside the edit's end card is exported as it is.
 */
export function planRange(p, set, item, position, total, ctx = {}) {
  const { r, index } = item;
  const v = resolve(p, r);
  if (v.error) return { error: `${rangeName(r, index)} ${v.error}` };
  const card = p.endCard || {};
  const cardLen = card.duration || 0;
  const picEnd = card.enabled ? Math.max(0, p.duration - cardLen) : p.duration;
  const inFront = card.enabled && picEnd - v.start >= MIN_RANGE - 1e-9; // the range starts before the edit's end card
  const end = inFront ? Math.min(v.end, picEnd) : v.end;
  const wantCard = r.endCard === null ? set.endCard : r.endCard;
  let duration = p.duration;
  let outEnd = end;
  let endCard = 'keep';
  if (wantCard) {
    duration = r3(end + cardLen);
    outEnd = duration;
    endCard = true;
  } else if (inFront) {
    endCard = false;
  }
  const words = captionWords(set, r, index, position, total);
  let caption = null;
  if (words) {
    const cfg = cleanSectionText({ ...set.caption, text: words });
    const c = { sectionId: '', from: v.start, to: end, song: ctx.song || '', section: rangeName(r, index), artist: ctx.artist || '' };
    if (sectionTextItem(cfg, c)) caption = { cfg, ctx: c };
  }
  return { start: v.start, end: outEnd, duration, endCard, caption, pictureEnd: end, rangeCtx: { x: position, total, label: rangeName(r, index) }, error: '' };
}

/** Apply a plan to a project draft about to be exported (the caller restores the edit afterwards). */
export function applyPlan(d, plan) {
  d.duration = plan.duration;
  if (plan.rangeCtx) d.texts = (d.texts || []).map((t) => (hasRangeToken(t.text) ? { ...t, text: resolveRangeTokens(t.text, plan.rangeCtx) } : t)); // text layers: {x} = this range's number
  if (plan.endCard !== 'keep') d.endCard = { ...d.endCard, enabled: plan.endCard };
  if (plan.caption) addSectionText(d, plan.caption.cfg, plan.caption.ctx);
}
