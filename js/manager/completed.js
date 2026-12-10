// A song's "Completed" area: finished shorts (exported or uploaded videos, saved on the song as song.completed.shorts)
// and completed Video Studio projects. A completed project is NOT copied: the project stays in the Projects library and
// carries one flag, entry.completed = { songId, at }; the song page lists the projects whose flag names the song.
// Pure functions, unit tested.
import { mid } from './model.js';

/** Where a finished short goes. Canvas = Spotify Canvas loop. */
export const SHORT_PLATFORMS = ['TikTok', 'Reels', 'Shorts', 'Canvas', 'YouTube', 'Facebook', 'X', 'Other'];
/** A browser export bigger than this is not copied into the media library (its details are kept, the file is not). */
export const KEEP_MAX_BYTES = 400 * 1024 * 1024;
const MAX_SHORTS = 500;

export const newCompleted = () => ({ shorts: [] });

const str = (x, n) => (typeof x === 'string' ? x.slice(0, n) : '');
const num = (x) => (Number.isFinite(+x) && +x > 0 ? +x : 0);
/** Only web links are kept (a link is shown as an address to open). */
export const cleanLink = (x) => (typeof x === 'string' && /^https?:\/\/\S+$/i.test(x.trim()) ? x.trim().slice(0, 500) : '');
const iso = (x) => (typeof x === 'string' && !Number.isNaN(Date.parse(x)) ? x : '');

/**
 * One short from a save, a backup or a new record; null when it is not one.
 *   id, title, at (ISO date finished), mediaId ('' = details only), name (file name), bytes, seconds, format (text such
 *   as "9:16 · 1080×1920 · mp4"), platforms [..], link (where it was posted), notes, thumb (small picture, details-only
 *   entries), path (where the Mac app saved it, details-only entries).
 */
export function normalizeShort(x, now = new Date().toISOString()) {
  if (!x || typeof x !== 'object') return null;
  const platforms = (Array.isArray(x.platforms) ? x.platforms : []).filter((p) => SHORT_PLATFORMS.includes(p)).filter((p, i, a) => a.indexOf(p) === i);
  return {
    id: typeof x.id === 'string' && x.id ? x.id : mid('short'),
    title: str(x.title, 120).trim() || str(x.name, 120).replace(/\.[a-z0-9]+$/i, '') || 'Untitled short',
    at: iso(x.at) || now,
    mediaId: typeof x.mediaId === 'string' ? x.mediaId : '',
    name: str(x.name, 200),
    bytes: num(x.bytes),
    seconds: num(x.seconds),
    format: str(x.format, 60),
    platforms,
    link: cleanLink(x.link),
    notes: str(x.notes, 2000),
    thumb: typeof x.thumb === 'string' && x.thumb.startsWith('data:image/') && x.thumb.length < 40000 ? x.thumb : '',
    path: str(x.path, 500),
  };
}

/** A song's `completed` field from a save or backup. Older songs have none and get an empty one. */
export function normalizeCompleted(raw) {
  const seen = new Set();
  const shorts = (raw && Array.isArray(raw.shorts) ? raw.shorts : [])
    .map((s) => normalizeShort(s))
    .filter((s) => s && !seen.has(s.id) && seen.add(s.id))
    .slice(0, MAX_SHORTS);
  return { shorts };
}

export const shortsOf = (song) => (song && song.completed && Array.isArray(song.completed.shorts) ? song.completed.shorts : []);

/** Add finished shorts to a song (newest first). Returns the entries added. */
export function addShorts(song, items, now = new Date().toISOString()) {
  song.completed ||= newCompleted();
  const out = items.map((x) => normalizeShort({ ...x, at: x.at || now }, now)).filter(Boolean);
  song.completed.shorts = [...out, ...song.completed.shorts].slice(0, MAX_SHORTS);
  return out;
}

/** Change one short (title, platforms, link, notes, date). Returns the short, or null. */
export function updateShort(song, id, patch) {
  const list = shortsOf(song);
  const i = list.findIndex((s) => s.id === id);
  if (i < 0) return null;
  list[i] = normalizeShort({ ...list[i], ...patch, id }) || list[i];
  return list[i];
}

export function removeShort(song, id) {
  const list = shortsOf(song);
  const i = list.findIndex((s) => s.id === id);
  if (i < 0) return false;
  list.splice(i, 1);
  return true;
}

/** "9:16 · 1080×1920 · mp4" from an export. */
export function formatText({ aspect = '', w = 0, h = 0, ext = '' } = {}) {
  return [aspect, w && h ? `${w}×${h}` : '', ext].filter(Boolean).join(' · ');
}

// ---------------------------------------------------------------- completed projects (a flag on the Projects entry)

/** A project entry's flag: { songId, at } or null. */
export function normalizeFlag(x) {
  return x && typeof x === 'object' && typeof x.songId === 'string' && x.songId ? { songId: x.songId, at: iso(x.at) || new Date().toISOString() } : null;
}

/** The entry marked completed for a song (a new object; the entry itself is not changed). */
export const markedCompleted = (entry, songId, now = new Date().toISOString()) => ({ ...entry, completed: { songId, at: now } });
/** The entry back to a normal project. */
export function unmarked(entry) {
  const { completed, ...rest } = entry; // eslint-disable-line no-unused-vars
  return rest;
}

/** Projects marked completed for a song, the latest first. */
export const projectsOf = (entries, songId) =>
  (entries || [])
    .filter((e) => e && e.completed && e.completed.songId === songId)
    .sort((a, b) => Date.parse(b.completed.at || '') - Date.parse(a.completed.at || ''));

/** Which song a project belongs to by itself: the song it was made for, when that song is among `songs`. */
export const projectSongId = (data, songs) => (data && data.managerSongId && (songs || []).some((s) => s.id === data.managerSongId) ? data.managerSongId : '');

/** Counts for the tab and the header. */
export function completedCounts(song, entries) {
  const shorts = shortsOf(song).length;
  const projects = song ? projectsOf(entries, song.id).length : 0;
  return { shorts, projects, total: shorts + projects };
}

/** "2 shorts · 1 project" */
export function countText(c) {
  const p = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  return c.total ? [c.shorts && p(c.shorts, 'short'), c.projects && p(c.projects, 'project')].filter(Boolean).join(' · ') : 'None yet';
}

export const bytesText = (b) => (b >= 1e6 ? `${(b / 1e6).toFixed(1)} MB` : b ? `${Math.max(1, Math.round(b / 1e3))} KB` : '');
