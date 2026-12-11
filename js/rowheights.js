// The height of each timeline row, kept in the project as an optional `rowH` field: { rowKey: px }. The key is a
// layer's id, or the name of a fixed row (video, lyrics, song, endcard, audio:<id>, a video's linked sound row).
// A project without `rowH` (every old save) draws every row at its usual height, and a row dragged back to its usual
// height drops its entry, so a project that was never resized has no field at all.

export const ROW_MIN = 10; // a collapsed row: a thin line
export const ROW_MAX = 320;
export const ROW_THIN = 18; // at or under this the row is drawn as a collapsed line (no labels)

/** The height a row is drawn at: the saved one when valid, else `base`. */
export function rowHeight(p, key, base) {
  const v = key && p && p.rowH ? p.rowH[key] : null;
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(ROW_MAX, Math.max(ROW_MIN, Math.round(v))) : base;
}

/** Save a row's height on `draft` (a project being edited). px null, or equal to `base`, forgets it. */
export function setRowHeight(draft, key, px, base) {
  if (!key) return;
  const rh = { ...(draft.rowH || {}) };
  const v = px == null ? null : Math.min(ROW_MAX, Math.max(ROW_MIN, Math.round(px)));
  if (v == null || v === base) delete rh[key];
  else rh[key] = v;
  if (Object.keys(rh).length) draft.rowH = rh;
  else delete draft.rowH;
}

/** Forget every row height. Returns true when there was something to forget. */
export function clearRowHeights(draft) {
  const had = !!draft.rowH;
  delete draft.rowH;
  return had;
}
