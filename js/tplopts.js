// Template options: the one shared step every template offers (Start > Templates and themes > each card's
// "Template options"): total length, which clips are used (and their order), a count (beats per cut) and the
// texts a template writes. Which of these a template honours is declared in SCHEMA below, so a template only
// lists what it supports. Settings are kept per template in project.templateOptions[templateId], which saves
// with the project, the project library, project files and backups like any other project field.
// Pure apart from the project draft it changes; unit tested. With no options set nothing here runs, so a
// template makes exactly what it always made.
import { uid, beatCutPlan } from './core.js';

export const MIN_LEN = 5;
export const MAX_LEN = 180;
const BEATS = { min: 1, max: 8 };

const LEN = { min: MIN_LEN, max: MAX_LEN };
/** Per template: what its options step offers. Anything not listed is a look template: length + clips from the edit. */
const LOOK = { length: LEN, clips: 'lane' };
const SCHEMA = {
  // look templates with a text of their own (the stamp / hook line)
  hype: { ...LOOK, texts: [{ key: 'stamp', index: 0, label: 'Stamp text' }] },
  countdown: { ...LOOK, texts: [{ key: 'stamp', index: 0, label: 'Stamp text' }] },
  riff: { ...LOOK, texts: [{ key: 'hook', index: 0, label: 'Hook text' }] },
  challenge: { ...LOOK, texts: [{ key: 'hook', index: 0, label: 'Hook text' }] },
  // the small-band intro: four text beats and the clips it cuts between
  hello: {
    length: { min: 8, max: 45 },
    clips: 'lane',
    beats: { ...BEATS, def: 4 },
    texts: [
      { key: 'hey', index: 0, label: 'Line 1 (who you are)' },
      { key: 'what', index: 1, label: 'Line 2 (what you are)' },
      { key: 'fun', index: 2, label: 'Line 3 (what you do)' },
      { key: 'say', index: 3, label: 'Closing prompt' },
    ],
  },
  // song templates (songtemplates.js): the song's own footage is the clip pool
  'st-game': { length: LEN },
  'st-mv': { length: LEN },
  'st-footage': { length: LEN, clips: 'footage', beats: { ...BEATS, def: 4 } },
  'st-chorus': { length: LEN, clips: 'footage', beats: { ...BEATS, def: 2 } },
  'st-bloodslam': { length: LEN, clips: 'footage' },
  'st-glowslam': { length: LEN, clips: 'footage' },
  'st-stage': { length: LEN, clips: 'footage' },
  'st-coversheet': { length: LEN },
  'st-screamclean': { length: LEN, clips: 'footage' },
  'st-tourticker': { length: LEN, clips: 'footage' },
  'st-ashdissolve': { length: LEN, clips: 'footage' },
  'st-ransom': { length: LEN },
};

/** What template `id` honours: { length?: {min,max}, clips?: 'lane'|'footage', beats?: {min,max,def}, texts?: [{key,index,label}] }. */
export const schemaFor = (id) => SCHEMA[id] || LOOK;

const num = (v) => (v === null || v === '' || v === undefined ? NaN : +v);
const r3 = (x) => +(+x).toFixed(3);

/** Keep only what the template supports, in range. Returns {} when nothing is set (= the template's own defaults). */
export function cleanOptions(id, raw, { maxLen = null } = {}) {
  const s = schemaFor(id);
  const o = {};
  if (!raw || typeof raw !== 'object') return o;
  const L = num(raw.length);
  if (s.length && Number.isFinite(L)) o.length = r3(Math.min(Math.min(s.length.max, maxLen || Infinity), Math.max(s.length.min, L)));
  if (s.clips && Array.isArray(raw.clips)) {
    const ids = [...new Set(raw.clips.filter((x) => typeof x === 'string' && x))];
    if (ids.length) o.clips = ids;
  }
  const B = num(raw.beats);
  if (s.beats && Number.isFinite(B)) o.beats = Math.round(Math.min(s.beats.max, Math.max(s.beats.min, B)));
  if (s.texts && raw.texts && typeof raw.texts === 'object') {
    const texts = {};
    for (const f of s.texts) {
      const v = typeof raw.texts[f.key] === 'string' ? raw.texts[f.key].trim() : '';
      if (v) texts[f.key] = v.slice(0, 80);
    }
    if (Object.keys(texts).length) o.texts = texts;
  }
  return o;
}

/** The remembered options for a template on project `p`, cleaned. */
export const savedOptions = (p, id, lim) => cleanOptions(id, p && p.templateOptions && p.templateOptions[id], lim);

/** Remember (or with {} forget) a template's options on the draft. */
export function saveOptions(d, id, raw) {
  const o = cleanOptions(id, raw);
  d.templateOptions = { ...(d.templateOptions || {}) };
  if (Object.keys(o).length) d.templateOptions[id] = o;
  else delete d.templateOptions[id];
  if (!Object.keys(d.templateOptions).length) delete d.templateOptions;
  return o;
}

// ---------------------------------------------------------------- clips

/** A list of library records, kept to the picked ids in the picked order (unknown ids dropped; none left = the list as it was). */
export function pickRecs(recs, ids) {
  if (!ids || !ids.length) return recs;
  const out = ids.map((id) => recs.find((r) => r.id === id)).filter(Boolean);
  return out.length ? out : recs;
}

export const contentLength = (d) => +(d.duration - (d.endCard && d.endCard.enabled ? d.endCard.duration : 0)).toFixed(3);

/** One new cut of a library item. */
export function newClip(rec, start, duration) {
  const video = rec.kind === 'video';
  return {
    id: uid('clip'),
    mediaId: rec.id,
    kind: rec.kind,
    in: video ? +Math.max(0, start).toFixed(3) : 0,
    duration: video && rec.duration ? +Math.min(duration, rec.duration).toFixed(3) : +duration.toFixed(3),
    speed: 1,
    fit: 'cover',
    zoom: 1,
    panX: 0,
    panY: 0,
    rotate: 0,
    flip: false,
    volume: 0,
    filter: { preset: 'none', adjust: {} },
    transition: { type: 'none', duration: 0.3 },
    kenBurns: rec.kind === 'image' ? { fromZoom: 1.05, toZoom: 1.18, fromX: 0, toX: 0, fromY: 0, toY: 0 } : null,
  };
}

/**
 * The edit's own clips kept to the picked media, in the picked order. A picked item that is not on the timeline yet
 * gets a 3 s cut. `info(id)` gives a library record { id, kind, duration }. The timeline is filled back to its length by
 * fitLength afterwards. Returns false (nothing changed) when none of the picks can be used.
 */
export function pickLane(d, ids, info) {
  const lane = [];
  for (const id of ids) {
    const mine = d.clips.filter((c) => c.mediaId === id);
    if (mine.length) lane.push(...mine);
    else {
      const rec = info(id);
      if (rec && (rec.kind === 'video' || rec.kind === 'image')) lane.push(newClip(rec, 0, 3));
    }
  }
  if (!lane.length) return false;
  d.clips = lane;
  return true;
}

// ---------------------------------------------------------------- length

/**
 * Make the content (everything before the end card) `L` seconds: the timeline's clips are cut short or, when they
 * run out, go round again from the first; texts and the saved song part follow. The end card is kept.
 * shortcut: a repeated clip replays the same stretch of its file; use more clips (or a longer source) to avoid it.
 */
export function fitLength(d, L) {
  L = r3(L);
  const ec = d.endCard && d.endCard.enabled ? d.endCard.duration : 0;
  d.duration = r3(L + ec);
  let at = 0;
  const kept = [];
  for (const c of d.clips) {
    if (at >= L - 0.05) break;
    kept.push(c);
    at += c.duration;
  }
  if (kept.length) {
    // a sliver left over at the end joins the clip before it, so no cut flashes by
    const over = at - L;
    let last = kept[kept.length - 1];
    last.duration = r3(Math.max(0.1, last.duration - Math.max(0, over)));
    let total = kept.reduce((s, c) => s + c.duration, 0);
    const first = kept.length;
    for (let i = 0; total < L - 0.05 && i < 400; i++) {
      const src = kept[i % first];
      const copy = { ...structuredClone(src), id: uid('clip') };
      copy.duration = r3(Math.min(src.duration, L - total));
      kept.push(copy);
      total += copy.duration;
    }
    last = kept[kept.length - 1];
    if (kept.length > 1 && last.duration < 0.3) {
      kept.pop();
      kept[kept.length - 1].duration = r3(kept[kept.length - 1].duration + last.duration);
    }
    d.clips = kept;
  }
  d.texts = (d.texts || []).filter((t) => t.start < L - 0.2).map((t) => (t.end > L ? { ...t, end: r3(L) } : t));
  if (d.songPart && d.songPart.kind === 'range') {
    d.songPart.length = r3(L);
    d.songPart.to = r3((d.songPart.from || 0) + L);
  }
}

// ---------------------------------------------------------------- texts

/** The user's own words for the template's texts (by index in d.texts). Empty values keep the template's text. */
export function applyTexts(d, id, texts) {
  const s = schemaFor(id);
  if (!s.texts || !texts) return;
  for (const f of s.texts) {
    const t = (d.texts || [])[f.index];
    if (texts[f.key] && t) t.text = texts[f.key];
  }
}

/** The room a song leaves for the content: the song's length from where it starts. */
export const songRoom = (d, info) => {
  const rec = d.song && info ? info(d.song.mediaId) : null;
  return rec && rec.duration ? Math.max(MIN_LEN, +(rec.duration - (d.song.offset || 0)).toFixed(2)) : null;
};

/** Cuts of the picked clips on the beat (or every `perCut` half-seconds with no beats): [{ rec, start, duration }]. */
export function cutPlan(recs, grid, perCut, length) {
  const plan = beatCutPlan(recs.map((r) => r.id), grid, perCut, length);
  const used = new Map();
  return plan.map((step) => {
    const rec = recs.find((r) => r.id === step.mediaId);
    const n = used.get(rec.id) || 0;
    used.set(rec.id, n + 1);
    const room = rec.kind === 'video' && rec.duration ? Math.max(0, rec.duration - step.duration) : 0;
    return { rec, start: room ? (n * 2.7) % room : 0, duration: step.duration };
  });
}
