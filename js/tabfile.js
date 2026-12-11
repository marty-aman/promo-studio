// The bytes and names of a Tab Studio tab as a .gp or .mid download (no screen code, so it runs in tests too).
import * as E from './tabedit.js';
import { modelToMidi } from './stemtab.js';

export const fileSlug = (s) => String(s || 'tab').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'tab';

/** The name the saved file gets: slug of the title, -draft-from-stem for a draft, -edit once it came from or went to a file. */
export function tabFileName(model, ext, { edited = false, withEdit = true } = {}) {
  const draft = model.tracks.some((t) => t.draft);
  return `${fileSlug(model.title)}${draft ? '-draft-from-stem' : ''}${withEdit && edited ? '-edit' : ''}.${ext}`;
}

/** { bytes, name } for a .gp, with the same checks as Save. Works on a copy, so the open tab is not changed. Throws a message. */
export async function gpFile(model, { edited = false } = {}) {
  const issues = E.checkModel(model);
  const bad = issues.find((i) => !i.short);
  if (bad) throw new Error(`Fix first: ${bad.message}.`);
  const copy = structuredClone(model);
  for (const t of copy.tracks) t.bars.forEach((bar, bi) => E.padBar(bar, E.barLen(copy, bi)));
  return { bytes: await E.toGpBytes(copy), name: tabFileName(model, 'gp', { edited }) };
}

/** { bytes, name } for a .mid: every track, each bar's time signature and the tempo changes. Throws when there are no notes. */
export function midiFile(model) {
  const bytes = modelToMidi(model, { musical: true });
  if (!bytes) throw new Error('There are no notes to put in a MIDI file yet.');
  return { bytes, name: tabFileName(model, 'mid', { withEdit: false }) };
}
