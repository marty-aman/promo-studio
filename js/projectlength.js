// The project length follows the first video or song you add to a NEW project (pl1). Pure rules, no DOM.
//
// A project is "new" while project.durationAuto is true, it has no clips and no soundtrack, and its length is still the
// default. Typing or dragging a length, a template or a section export changes the length, and watchLengthEdits then
// turns durationAuto off, so a length somebody chose is never overwritten. Saves from before this feature have no
// durationAuto and stay not-new: nothing changes for them (state.js newProject() is unchanged on purpose: freshProject() adds the flag). After the first add the length is no longer automatic.
import { formatTime } from './core.js';
import { MAX_LENGTH } from './tlzoom.js';
import { newProject } from './state.js';

/** A blank project whose length is still automatic: the New project button and the first start. */
export const freshProject = () => ({ ...newProject(), durationAuto: true });

export const DEFAULT_LENGTH = 20;
export const MIN_LENGTH = 3;

export const CHOICES = [
  ['longest', 'The longest one'],
  ['first', 'The first one'],
  ['sum', 'All of them one after another'],
  ['custom', 'A length I type'],
];

/** True while the project has not had a length yet: empty, never set by the user or a template. */
export function isNewProject(d) {
  const hasOverlayClips = (d.layers || []).some((l) => l.type === 'video' && l.clips && l.clips.length);
  return d.durationAuto === true && !(d.clips || []).length && !d.song && !hasOverlayClips && d.duration === DEFAULT_LENGTH;
}

export const clampLength = (s) => Math.min(MAX_LENGTH, Math.max(MIN_LENGTH, +(+s || 0).toFixed(2)));

/** What the first clip of a new project looks like: a video fills the project, so it keeps its whole length unless trimmed (`len`). */
export function firstClipSeconds(rec, { from = null, len = null } = {}) {
  if (len != null) return len;
  return Math.max(0.5, +((rec.duration || 5) - (from || 0)).toFixed(2));
}

/** The song's length as it plays: from its offset to its end. */
export function songSeconds(rec, offset = 0) {
  return Math.max(0, +((rec.duration || 0) - (offset || 0)).toFixed(2));
}

/** Total length for several items added together: 'longest' | 'first' | 'sum' | 'custom' (needs `custom` seconds). */
export function pickLength(items, choice = 'longest', custom = 0) {
  const secs = items.map((i) => i.seconds);
  let v;
  if (choice === 'first') v = secs[0];
  else if (choice === 'sum') v = secs.reduce((a, b) => a + b, 0);
  else if (choice === 'custom') v = custom;
  else v = Math.max(...secs);
  return clampLength(v);
}

/** The message after an automatic length. */
export const lengthMessage = (seconds, from) => `Project length set to ${formatTime(seconds, false)} from ${from}`;

/**
 * Give a new project its length, inside the caller's store.update (so one Ctrl+Z undoes the add and the length).
 * The caller checks isNewProject(d) before it changes anything else. Returns the message, or null for an item with no length.
 */
export function applyAutoLength(d, seconds, from) {
  if (!(seconds > 0)) return null;
  d.duration = clampLength(seconds);
  d.durationAuto = false;
  return lengthMessage(d.duration, from);
}

/**
 * Mark a length as chosen when an edit of an automatic project changes it (typed, dragged, a template, a section export).
 * Swapping in a whole other project (New project, open, restore) is not such an edit: that project comes with its own flag.
 */
export function watchLengthEdits(store) {
  let last = store.get();
  store.subscribe((p, meta) => {
    const was = last;
    last = p;
    if (meta && meta.type === 'update' && was.durationAuto === true && p.durationAuto === true && p.duration !== was.duration) store.patch((d) => (d.durationAuto = false));
  });
}

/** The files of one multi-add that can give a new project its length: every video, and the first song (that is what the add makes the soundtrack). */
export function batchItems(recs) {
  const items = [];
  let song = false;
  for (const rec of recs) {
    if (!rec) continue;
    if (rec.kind === 'video') items.push({ name: rec.name, seconds: firstClipSeconds(rec) });
    else if (rec.kind === 'audio' && !song && (song = true)) items.push({ name: rec.name, seconds: songSeconds(rec) });
  }
  return items.filter((i) => i.seconds > 0);
}

/** What the length came from, for the message after the dialog. */
export const batchLabel = (choice, n) => (choice === 'first' ? 'the first of ' + n + ' files' : choice === 'sum' ? `all ${n} files together` : choice === 'custom' ? 'your choice' : `the longest of ${n} files`);
