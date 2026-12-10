// The edit's link to a song, kept apart from its soundtrack. Pure: works on a project (or a draft) only.
//
// An edit has two song fields. `managerSongId` is the song you are working on (its lyrics, charts and files are
// offered); `song` is the soundtrack, which is also the clock the lyrics, charts and beats are timed on. Neither
// needs the other, and an edit needs neither. Old saves keep working: nothing here adds a required field.
import { setOff } from './itemoff.js';
import { hasSongParts } from './core.js';

/** Every song for the Song picker, titles A to Z: [{ id, title, hasAudio }] (a song without a song file is listed too). */
export function songChoices(songs, audioOf = (s) => s.audioId) {
  return (songs || [])
    .map((s) => ({ id: s.id, title: s.title || 'Untitled song', hasAudio: !!audioOf(s) }))
    .sort((a, b) => a.title.localeCompare(b.title));
}

/** Is this a brand-new edit (nothing on the timeline, no lyrics, no soundtrack)? The soundtrack box starts ticked then. */
export function isEmptyEdit(p) {
  return !((p.clips || []).length || (p.layers || []).length || (p.lyrics || []).length || (p.texts || []).length || (p.audioTracks || []).length || p.song);
}

/** Is the soundtrack hidden (its row's eye is off)? */
export const soundtrackHidden = (p) => !!(p.song && p.layerVis && p.layerVis.song === false);

/** Does the soundtrack play, and is it this audio file? */
export const soundtrackIs = (p, mediaId) => !!(p.song && mediaId && p.song.mediaId === mediaId && !soundtrackHidden(p));

/**
 * Take the soundtrack off. The soundtrack is the clock lyrics, charts, beats and tempos are timed on, so it only
 * goes for real when that clock is the plain one (starts at 0, no parts): the times stay where they are. Otherwise it
 * is hidden (muted in the preview and the files) and everything stays in place; "Show soundtrack" brings it back.
 * Returns 'removed', 'hidden' or '' (there was none).
 */
export function removeSoundtrack(d) {
  if (!d.song) return '';
  if (!(d.song.offset || 0) && !hasSongParts(d.song)) {
    d.song = null;
    if (d.layerVis) delete d.layerVis.song;
    return 'removed';
  }
  setOff(d, { type: 'song' }, true);
  return 'hidden';
}

/** Show a hidden soundtrack again. */
export function showSoundtrack(d) {
  if (d.song) setOff(d, { type: 'song' }, false);
}

/**
 * What the Song control shows: { kind, song }. 'linked' (picked), 'file' (found by the soundtrack's file, an older
 * edit), 'own' (a soundtrack that is no song of yours) or 'none'. `byFile(songs, mediaId)` finds a song by its file.
 */
export function songState(p, songs, byFile = () => null) {
  const list = songs || [];
  const linked = p.managerSongId && list.find((s) => s.id === p.managerSongId);
  if (linked) return { kind: 'linked', song: linked };
  if (p.song && !p.songLinkOff) {
    const s = byFile(list, p.song.mediaId);
    if (s) return { kind: 'file', song: s };
  }
  return p.song ? { kind: 'own', song: null } : { kind: 'none', song: null };
}

/** Point the edit at a song (or '' for none). The soundtrack is not touched. */
export function linkSong(d, songId) {
  d.managerSongId = songId || '';
  if (songId) delete d.songLinkOff;
  else d.songLinkOff = true; // "No song": an older edit's soundtrack file does not bring one back by itself
}
