// Stacking order and names of the layers on the timeline. Pure: no DOM, no store.
//
// project.layers is the stack, bottom first: the LAST layer draws on top (the renderer walks it in order), and the timeline
// lists it top first (reversed). A layer's linked sound (linkedaudio.js) is a row under its video row, not a layer of its
// own, so it follows its video wherever that goes. The main video, texts, lyrics and the end card are not layers: they
// keep their places (the main video under every layer, the rest over them).
import { LAYER_TYPES } from './state.js';

export const NAME_MAX = 60;

/** Move a layer one place up (dir 1, toward the top of the stack) or down (dir -1). Returns true when it moved. */
export function stepLayer(d, id, dir) {
  const L = d.layers || [];
  const i = L.findIndex((l) => l.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= L.length) return false;
  [L[i], L[j]] = [L[j], L[i]];
  return true;
}

/**
 * Put layer `id` just above (`where` 'above') or just below ('below') layer `targetId` in the stack, as the timeline
 * shows it. Returns true when the order changed.
 */
export function reorderLayer(d, id, targetId, where) {
  const L = d.layers || [];
  const from = L.findIndex((l) => l.id === id);
  if (from < 0 || id === targetId || !L.some((l) => l.id === targetId)) return false;
  const [moved] = L.splice(from, 1);
  const t = L.findIndex((l) => l.id === targetId);
  L.splice(where === 'above' ? t + 1 : t, 0, moved);
  return L.findIndex((l) => l.id === id) !== from;
}

/**
 * Where a layer dropped at height `y` goes. groups: the layer rows top first, each { id, top, bottom } (a video row and
 * the sound row under it are one group). Returns { id, where, y } (the layer to drop beside, above or below it, and the
 * height of the line to draw), or null with no groups.
 */
export function dropTarget(groups, y) {
  if (!groups.length) return null;
  for (const g of groups) if (y < (g.top + g.bottom) / 2) return { id: g.id, where: 'above', y: g.top };
  const last = groups[groups.length - 1];
  return { id: last.id, where: 'below', y: last.bottom };
}

/** The name a layer has when nobody named it: its type, numbered from the second one of that type ("Video layer 2"). */
export function defaultLayerName(layers, L) {
  const n = (layers || []).filter((l) => l.type === L.type).indexOf(L) + 1;
  const label = (LAYER_TYPES[L.type] || { label: 'Layer' }).label;
  return n > 1 ? `${label} ${n}` : label;
}

/** Clean up a typed name: one line, trimmed, at most NAME_MAX characters. */
export const cleanName = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, NAME_MAX);

/** Name a layer; an empty name gives it its default name back. Returns the name it now has, or null for an unknown layer. */
export function renameLayer(d, id, text) {
  const L = (d.layers || []).find((l) => l.id === id);
  if (!L) return null;
  L.name = cleanName(text) || defaultLayerName(d.layers, L);
  return L.name;
}
