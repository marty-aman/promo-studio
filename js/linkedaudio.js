// A video clip and its sound as a separate audio layer. Light linking: a clip and an audio block (p.audioTracks)
// that share a `linkId` move, trim, split, copy and are deleted together. Nothing here runs on its own: each edit
// path calls syncLinked(d) (or the helper it needs) inside its own store.update, so a project with no linkId is
// never touched, and an orphan (a block whose clip is gone) is left as an ordinary audio block, never deleted.
// Pure functions on a project draft `d`; no browser APIs.
import { layoutClips, uid } from './core.js';

export const LINK_FADE = 0.05; // the same short fade a clip's own sound has (exportplan clipSound, engine _sync)
const r3 = (n) => +n.toFixed(3);
const copy = (x) => JSON.parse(JSON.stringify(x));

/** Where a linked clip is: { clip, layer (null on the main track), start }. */
export function findLinkedClip(d, linkId) {
  if (!linkId) return null;
  const laid = layoutClips(d.clips || []).find((l) => l.clip.linkId === linkId);
  if (laid) return { clip: laid.clip, layer: null, start: laid.start };
  for (const layer of d.layers || []) {
    if (layer.type !== 'video') continue;
    const clip = (layer.clips || []).find((c) => c.linkId === linkId);
    if (clip) return { clip, layer, start: clip.start };
  }
  return null;
}

/** The audio block linked to a clip, or undefined. */
export const blockOf = (d, clip) => (clip && clip.linkId ? (d.audioTracks || []).find((a) => a.linkId === clip.linkId) : undefined);

/** True when the project has any linked block (the cheap check every edit path starts with). */
export const hasLinks = (d) => (d.audioTracks || []).some((a) => a.linkId);

/**
 * Make every linked block follow its clip (start, source in-point, length, speed). A project with no links is not
 * touched, and a block the user chose to desync (a.desync) is left where it is until it is re-synced.
 */
export function syncLinked(d) {
  if (!hasLinks(d)) return d;
  for (const a of d.audioTracks) {
    const f = a.linkId && !a.desync && findLinkedClip(d, a.linkId);
    if (!f) continue;
    a.start = r3(f.start);
    a.in = f.clip.in || 0;
    a.duration = f.clip.duration;
    a.speed = f.clip.speed || 1;
  }
  return d;
}

/**
 * Is this block silent because of its clip: the clip is turned off, or its video layer is hidden (a clip's own
 * sound is silent then, so a linked block must be too, in the preview and in both exports).
 */
export function linkedSilent(d, a) {
  if (!a.linkId) return false;
  const f = findLinkedClip(d, a.linkId);
  return !!f && (!!f.clip.disabled || (!!f.layer && f.layer.visible === false));
}

/** The key of the timeline row a linked clip's sound sits in ('main' for the Video track, else the layer's id). */
export const rowKeyOf = (f) => (f.layer ? f.layer.id : 'main');

/** Hiding or muting a row of linked sound: the layerVis key (see state.isVisible). */
export const linkedRowVis = (key) => `linked:${key}`;

/** The linked blocks to draw: Map(row key -> [{ a, f }]) in clip order, plus the ids of their clips. */
export function linkedGroups(d) {
  const rows = new Map();
  const clips = new Set();
  if (!hasLinks(d)) return { rows, clips };
  for (const a of d.audioTracks) {
    const f = a.linkId && findLinkedClip(d, a.linkId);
    if (!f) continue;
    const k = rowKeyOf(f);
    if (!rows.has(k)) rows.set(k, []);
    rows.get(k).push({ a, f });
    clips.add(f.clip.id);
  }
  for (const list of rows.values()) list.sort((x, y) => x.a.start - y.a.start);
  return { rows, clips };
}

/**
 * Should a video that is being added get its sound as its own layer? `enabled` is the setting; a project with a
 * soundtrack already has its sound (unless `withSong`, the "Also when the edit has a song" setting), and a file known to have none gets no empty layer.
 * A file whose sound could not be read (waveError skipped/failed) still gets one: it may well have sound.
 */
export function wantsLinkedAudio(d, rec, enabled = true, withSong = false) {
  if (!enabled || !rec || rec.kind !== 'video') return false;
  if (d.song && !withSong) return false; // the soundtrack plays: only when the setting says so does a clip's sound join it
  if (rec.noAudio || rec.waveError === 'none' || rec.hasSound === false) return false;
  return true;
}

/**
 * Give the clip (already in the draft) its own audio block, with the volume it has (1 when it is muted), and
 * mute the clip itself so the sound is never doubled. Returns the block, or null when the clip is gone or has one.
 */
export function linkClipAudio(d, clipId, makeId = uid) {
  const laid = layoutClips(d.clips || []).find((l) => l.clip.id === clipId);
  let clip = laid && laid.clip;
  let start = laid ? laid.start : 0;
  if (!clip) {
    for (const layer of d.layers || []) {
      if (layer.type !== 'video') continue;
      const c = (layer.clips || []).find((x) => x.id === clipId);
      if (c) [clip, start] = [c, c.start];
    }
  }
  if (!clip || clip.kind !== 'video' || (clip.linkId && blockOf(d, clip))) return null;
  const linkId = makeId('lnk');
  const block = {
    id: makeId('aud'),
    mediaId: clip.mediaId,
    start: r3(start),
    in: clip.in || 0,
    duration: clip.duration,
    speed: clip.speed || 1,
    volume: clip.volume > 0 ? clip.volume : 1,
    fadeIn: LINK_FADE,
    fadeOut: LINK_FADE,
    linkId,
  };
  clip.linkId = linkId;
  clip.volume = 0; // the block carries the sound now
  d.audioTracks.push(block);
  return block;
}

/** Video clips with sound (per `recOf(mediaId)`) and no audio block yet. */
export const clipsLackingSound = (d, recOf) => allClips(d).filter((c) => c.kind === 'video' && !blockOf(d, c) && wantsLinkedAudio(d, recOf(c.mediaId), true, true));

/** Give every one of those its own linked audio block (the song and the per-project setting do not matter: this is asked for). Returns how many. */
export function linkAllClips(d, recOf, makeId = uid) {
  let n = 0;
  for (const c of clipsLackingSound(d, recOf)) if (linkClipAudio(d, c.id, makeId)) n++;
  return n;
}

/** Linked and following its clip (not desynced): the sound that moves and trims only with its clip. */
export const isSynced = (d, a) => !!(a && a.linkId && !a.desync && findLinkedClip(d, a.linkId));

/** Desync: the pair stays together (delete, hide, mute) but the sound moves and trims on its own. */
export function desyncBlock(d, a) {
  if (!a || !a.linkId || a.desync || !findLinkedClip(d, a.linkId)) return false;
  a.desync = true;
  return true;
}

/** How far a block sat from its clip, in words (what a re-sync undid). */
export function offsetWords(startOff, inOff = 0) {
  const w = (x) => `${Math.abs(x).toFixed(2)} s`;
  const parts = [];
  if (Math.abs(startOff) >= 0.005) parts.push(`${w(startOff)} ${startOff > 0 ? 'later' : 'earlier'} than the video`);
  if (Math.abs(inOff) >= 0.005) parts.push(`${w(inOff)} ${inOff > 0 ? 'further into' : 'earlier in'} the file`);
  return parts.length ? parts.join(', ') : 'already in line with the video';
}

/**
 * Re-sync: snap the sound back to its clip (start, in-point, length, speed). Returns { startOff, inOff } (what it
 * undid: seconds the sound was later / further into its file than the clip) or null when it was not desynced.
 */
export function resyncBlock(d, a) {
  const f = a && a.linkId && a.desync && findLinkedClip(d, a.linkId);
  if (!f) return null;
  const out = { startOff: r3(a.start - f.start), inOff: r3((a.in || 0) - (f.clip.in || 0)) };
  delete a.desync;
  syncLinked(d);
  return out;
}

/** Cut the link both ways (the block keeps its sound and the clip stays muted). Safe to call on anything. */
export function unlinkBlock(d, a) {
  if (!a || !a.linkId) return false;
  const id = a.linkId;
  delete a.linkId;
  delete a.desync;
  const f = findLinkedClip(d, id);
  if (f) delete f.clip.linkId;
  return true;
}

/** Unlink a clip from its block. */
export function unlinkClip(d, clipId) {
  for (const l of layoutClips(d.clips || [])) if (l.clip.id === clipId) return unlinkBlock(d, blockOf(d, l.clip)) || !!delete l.clip.linkId;
  for (const layer of d.layers || []) {
    const c = (layer.clips || []).find((x) => x.id === clipId);
    if (c) return unlinkBlock(d, blockOf(d, c)) || !!delete c.linkId;
  }
  return false;
}

/** The clip was split in two (parts replaced it in the draft): each half gets its own block and a new linkId. */
export function splitLinked(d, linkId, parts, makeId = uid) {
  const old = linkId && (d.audioTracks || []).find((a) => a.linkId === linkId);
  if (old && old.desync) {
    // a desynced sound has its own timing, so it can't be cut where the clip is: it stays whole, loose from both halves
    delete old.linkId;
    delete old.desync;
    for (const p of parts) delete p.linkId;
    return;
  }
  if (!old) {
    for (const p of parts) delete p.linkId;
    return;
  }
  const [l0, l1] = [makeId('lnk'), makeId('lnk')];
  parts[0].linkId = l0;
  parts[1].linkId = l1;
  old.linkId = l0;
  const second = { ...copy(old), id: makeId('aud'), linkId: l1 };
  d.audioTracks.splice(d.audioTracks.indexOf(old) + 1, 0, second);
  syncLinked(d);
}

/** What goes with a copied clip: a copy of its block (undefined when it has none). */
export const blockCopy = (d, clip) => {
  const a = blockOf(d, clip);
  return a ? copy(a) : undefined;
};

/**
 * Copies of clips (fresh ids, still carrying the original linkId) were put into the draft; `blocks` are the copied
 * blocks. Each copy that had a block gets its own block and a fresh linkId; one that had none loses the linkId.
 */
export function pasteLinked(d, newClips, blocks, makeId = uid) {
  for (const c of newClips) {
    const src = c.linkId && (blocks || []).find((a) => a.linkId === c.linkId);
    if (!src) {
      delete c.linkId;
      continue;
    }
    const linkId = makeId('lnk');
    c.linkId = linkId;
    const b = { ...copy(src), id: makeId('aud'), linkId };
    delete b.desync; // a copy starts in line with its clip
    d.audioTracks.push(b);
  }
  syncLinked(d);
}

/** Clips are about to be removed from the draft: their blocks go with them. Call before removing; `clips` is the list of clips. */
export function removeLinkedBlocks(d, clips) {
  const ids = new Set(clips.map((c) => c.linkId).filter(Boolean));
  if (ids.size) d.audioTracks = d.audioTracks.filter((a) => !ids.has(a.linkId));
}

/** Blocks were removed: the clips that pointed at them are ordinary clips again (they stay muted). */
export function dropDanglingLinks(d) {
  const have = new Set((d.audioTracks || []).map((a) => a.linkId).filter(Boolean));
  const fix = (c) => c.linkId && !have.has(c.linkId) && delete c.linkId;
  (d.clips || []).forEach(fix);
  for (const l of d.layers || []) if (l.type === 'video') (l.clips || []).forEach(fix);
}

/** Every clip (main track and video layers) in the draft. */
export function allClips(d) {
  const out = [...(d.clips || [])];
  for (const l of d.layers || []) if (l.type === 'video') out.push(...(l.clips || []));
  return out;
}
