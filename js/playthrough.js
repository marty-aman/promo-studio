// Playthrough videos kept on a song (song.files.playthroughs), their timestamp sync with the song, and "use the
// playthrough's own sound as the song". Pure functions, unit tested.
//
// A playthrough entry: { id, mediaId, label, section, pairs: [{ id, pt, song }], mode? }
//   section = the instrument group it is listed under: one of SECTIONS or a name you typed (see normalizeSection).
//   pairs  = matched moments: second `pt` of the playthrough plays what is at second `song` of the song.
//   mode   = 'piecewise' follows every pair (a take that drifts and recovers); otherwise one straight line is
//            fitted through them (offset for one pair, offset and speed for two or more).
// The music video's sync point (the video second where the song's 0:00 is, files.video.offset) is the same idea as
// one pair's offset (pt − song), so clips of a playthrough line up with the song by the same rule (clipsync.js).
// song.files.playthroughDefault = the playthrough id to use first; song.files.videoAudio = true means the song's
// sound is the default playthrough's own sound and the song file is left out of every mix.

const r3 = (x) => +(+x).toFixed(3);
const r5 = (x) => +(+x).toFixed(5);
let seq = 0;
const nid = (p) => `${p}_${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

/** Speeds outside this are taken for a mistake (a pair on the wrong beat), not a real drift. */
export const SPEED_MIN = 0.5;
export const SPEED_MAX = 2;

// ------------------------------------------------------------ pair → mapping

/** Pairs from a save or a backup: finite numbers only, at most 64, ordered by song time. */
export function normalizePairs(raw) {
  const out = (Array.isArray(raw) ? raw : [])
    .filter((p) => p && Number.isFinite(+p.pt) && Number.isFinite(+p.song))
    .slice(0, 64)
    .map((p) => ({ id: typeof p.id === 'string' && p.id ? p.id : nid('pr'), pt: r3(p.pt), song: r3(p.song) }));
  return out.sort((a, b) => a.song - b.song || a.pt - b.pt);
}

/**
 * The mapping from a playthrough's pairs: { kind: 'none'|'offset'|'linear'|'piecewise', offset, speed, songToPt, ptToSong }.
 * pt = offset + speed × song for the straight kinds (offset = the playthrough second at song 0:00, speed = playthrough
 * seconds per song second: 1.01 means the playthrough runs 1% long). `piecewise` joins the pairs with straight lines
 * and continues the first and last stretch. Pairs closer than 5 ms in song time count once.
 */
export function fitMapping(pairs, { piecewise = false } = {}) {
  const ps = normalizePairs(pairs).filter((p, i, a) => i === 0 || p.song - a[i - 1].song > 0.005);
  const line = (offset, speed) => ({ offset: r3(offset), speed: r5(speed), songToPt: (t) => offset + speed * t, ptToSong: (t) => (t - offset) / speed });
  if (!ps.length) return { kind: 'none', pairs: 0, ...line(0, 1) };
  if (ps.length === 1) return { kind: 'offset', pairs: 1, ...line(ps[0].pt - ps[0].song, 1) };
  // least squares through every pair (exact for two)
  const n = ps.length;
  const mx = ps.reduce((s, p) => s + p.song, 0) / n;
  const my = ps.reduce((s, p) => s + p.pt, 0) / n;
  let sxx = 0;
  let sxy = 0;
  for (const p of ps) {
    sxx += (p.song - mx) ** 2;
    sxy += (p.song - mx) * (p.pt - my);
  }
  let speed = sxx > 0 ? sxy / sxx : 1;
  const wild = !(speed >= SPEED_MIN && speed <= SPEED_MAX);
  speed = Math.min(SPEED_MAX, Math.max(SPEED_MIN, speed));
  const offset = my - speed * mx;
  const lin = line(offset, speed);
  const worst = ps.reduce((m, p) => Math.max(m, Math.abs(p.pt - lin.songToPt(p.song))), 0);
  if (!piecewise) return { kind: 'linear', pairs: n, worst: r3(worst), wild, ...lin };
  // between pairs: straight lines; before the first and after the last: the neighbouring stretch continues
  const seg = (a, b) => ({ a, b, k: (b.pt - a.pt) / (b.song - a.song || 1) });
  const segs = ps.slice(1).map((p, i) => seg(ps[i], p));
  const at = (t) => (t <= ps[0].song ? segs[0] : t >= ps[n - 1].song ? segs[segs.length - 1] : segs.find((s) => t < s.b.song));
  const songToPt = (t) => {
    const s = at(t);
    return s.a.pt + s.k * (t - s.a.song);
  };
  const ptToSong = (t) => {
    const sorted = segs.every((s) => s.k > 0);
    // a stretch that runs backwards can't be undone: fall back to the straight fit there
    if (!sorted) return lin.ptToSong(t);
    const s = t <= ps[0].pt ? segs[0] : t >= ps[n - 1].pt ? segs[segs.length - 1] : segs.find((x) => t < x.b.pt);
    return s.a.song + (t - s.a.pt) / s.k;
  };
  return { kind: 'piecewise', pairs: n, worst: 0, wild, offset: lin.offset, speed: lin.speed, songToPt, ptToSong };
}

/** The mapping of one playthrough entry. */
export const mappingOf = (pt) => fitMapping(pt && pt.pairs, { piecewise: !!(pt && pt.mode === 'piecewise') });

/** "The playthrough starts 2.40 s after the song's 0:00, runs 0.4% slow." */
export function describeMapping(m) {
  if (!m || m.kind === 'none') return 'Not synced yet. Add a pair of matching moments, or line them up by listening.';
  const o = m.offset;
  const start = Math.abs(o) < 0.005 ? 'The playthrough and the song start together' : o > 0 ? `The song’s 0:00 is ${o.toFixed(2)} s into the playthrough` : `The playthrough starts ${(-o).toFixed(2)} s into the song`;
  if (m.kind === 'offset') return `${start} (one pair: offset only).`;
  const pct = (m.speed - 1) * 100;
  const sp = Math.abs(pct) < 0.005 ? 'same speed' : `runs ${Math.abs(pct).toFixed(2)}% ${pct > 0 ? 'long (slower)' : 'short (faster)'} than the song`;
  const tail = m.kind === 'piecewise' ? 'following every pair' : `worst pair off by ${Math.round((m.worst || 0) * 1000)} ms`;
  return `${start}, ${sp}, ${tail}${m.wild ? '. That speed looks wrong: check the pairs' : ''}.`;
}

/**
 * Where to put a playthrough clip on the timeline so its picture and sound match the song. The edit's song starts at
 * `songOffset` seconds into the song file, so timeline 0 is song time `songOffset`. Returns { in, speed, start }:
 * the clip starts `start` seconds into the timeline and plays from its own second `in` at `speed`.
 */
export function clipForPlaythrough(m, songOffset = 0) {
  const speed = m && m.kind !== 'none' ? m.speed : 1;
  const at = (m && m.kind !== 'none' ? m.songToPt(songOffset) : songOffset) || 0;
  if (at >= 0) return { in: r3(at), speed, start: 0 };
  // the playthrough has not started yet at timeline 0
  return { in: 0, speed, start: r3(-at / speed) };
}

/** The song time at which two playheads agree, for the comparison view: song second `song` is at playthrough second … */
export const ptAt = (m, song) => (m ? m.songToPt(song) : song);
export const songAt = (m, pt) => (m ? m.ptToSong(pt) : pt);

// ------------------------------------------------------------ the song's list of playthroughs

// ------------------------------------------------------------ instrument sections

/** The built-in sections, in the order they are listed. The first four always show (as add-targets), the rest once used. */
export const SECTIONS = ['Drums', 'Guitar', 'Bass', 'Vocals', 'Keys', 'Full band', 'Other'];
export const ALWAYS_SECTIONS = SECTIONS.slice(0, 4);
export const SECTION_OTHER = 'Other';

/** A section name from a save, the page or a backup: a built-in one (any case) in its proper spelling, or your own name (30 letters at most); empty = ''. */
export function normalizeSection(raw) {
  const t = typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim().slice(0, 30) : '';
  return SECTIONS.find((x) => x.toLowerCase() === t.toLowerCase()) || t;
}

// shortcut: guessed from English words only, bass before guitar so "bass guitar" is Bass; upgrade if other languages matter
const GUESS = [
  ['Bass', /\bbass(es)?\b/i],
  ['Drums', /\b(drums?|drummer|kit|snare|percussion)\b/i],
  ['Guitar', /\b(guitars?|gtr|gtrs|guitarist|riffs?)\b/i],
  ['Vocals', /\b(vocals?|vox|vocalist|singing|singer|sings?|voice)\b/i],
  ['Keys', /\b(keys|keyboards?|piano|synths?|organ)\b/i],
  ['Full band', /\b(full band|whole band|band|live)\b/i],
];
/** The section a name suggests ("Take 2 drum cam" → Drums), else Other. */
export const guessSection = (text) => (GUESS.find(([, re]) => re.test(String(text || ''))) || [SECTION_OTHER])[0];

/** The section of an entry; entries saved before sections existed are guessed from their label. */
export const sectionOf = (pt) => normalizeSection(pt && pt.section) || guessSection(pt && pt.label);

/** The entries grouped by section: built-in ones in order, then your own in the order first used. Empty groups are left out. */
export function groupPlaythroughs(entries) {
  const by = new Map();
  for (const x of entries || []) {
    const k = sectionOf(x);
    if (!by.has(k)) by.set(k, []);
    by.get(k).push(x);
  }
  const keys = [...SECTIONS.filter((k) => by.has(k)), ...[...by.keys()].filter((k) => !SECTIONS.includes(k))];
  return keys.map((section) => ({ section, items: by.get(section) }));
}

export const newPlaythrough = (mediaId, label = '', section = '') => ({ id: nid('pt'), mediaId, label: String(label || '').slice(0, 80), section: normalizeSection(section) || SECTION_OTHER, pairs: [] });

/** Playthroughs from a save or backup (entries without a file are dropped). */
export function normalizePlaythroughs(raw) {
  return (Array.isArray(raw) ? raw : [])
    .filter((x) => x && typeof x === 'object' && typeof x.mediaId === 'string')
    .map((x) => ({
      id: typeof x.id === 'string' && x.id ? x.id : nid('pt'),
      mediaId: x.mediaId,
      label: typeof x.label === 'string' ? x.label.slice(0, 80) : '',
      section: sectionOf(x),
      pairs: normalizePairs(x.pairs),
      ...(x.mode === 'piecewise' ? { mode: 'piecewise' } : {}),
    }));
}

const list = (song) => (song && song.files && Array.isArray(song.files.playthroughs) ? song.files.playthroughs : []);
export const playthroughsOf = list;

/** A playthrough's name: the one you gave it, else its file name without the extension. */
export const playthroughName = (pt, fileName = '') => (pt && pt.label && pt.label.trim()) || String(fileName || '').replace(/\.[a-z0-9]+$/i, '') || 'Playthrough';

/**
 * Add playthroughs (skipping files the song already has); the first one becomes the default. `recs` = [{ id, name }].
 * `section` = where they go; left out, each is put where its file name points (a "…bass take.mp4" under Bass), else Other.
 */
export function addPlaythroughs(song, recs, section = '') {
  song.files ||= {};
  song.files.playthroughs ||= [];
  let n = 0;
  for (const r of recs) {
    if (song.files.playthroughs.some((x) => x.mediaId === r.id)) continue;
    song.files.playthroughs.push(newPlaythrough(r.id, '', section || guessSection(r.name)));
    n++;
  }
  if (!playthroughDefault(song) && song.files.playthroughs.length) song.files.playthroughDefault = song.files.playthroughs[0].id;
  return n;
}

/** The default playthrough (the one picked, else the first), or null. */
export function playthroughDefault(song) {
  const l = list(song);
  return l.find((x) => x.id === song.files.playthroughDefault) || l[0] || null;
}

export function removePlaythrough(song, id) {
  const f = song.files;
  if (!f || !Array.isArray(f.playthroughs)) return;
  f.playthroughs = f.playthroughs.filter((x) => x.id !== id);
  if (f.playthroughDefault === id) delete f.playthroughDefault;
  if (!f.playthroughs.length) delete f.videoAudio; // nothing left to take the sound from
}

/** Move a playthrough to another section (a built-in one or your own name). Returns true when it changed. */
export function setPlaythroughSection(song, id, section) {
  const x = list(song).find((y) => y.id === id);
  const to = normalizeSection(section) || SECTION_OTHER;
  if (!x || sectionOf(x) === to) return false;
  x.section = to;
  return true;
}

export function setDefaultPlaythrough(song, id) {
  if (list(song).some((x) => x.id === id)) song.files.playthroughDefault = id;
}

export function addPair(song, id, pt, songT) {
  const x = list(song).find((y) => y.id === id);
  if (!x || !Number.isFinite(+pt) || !Number.isFinite(+songT) || x.pairs.length >= 64) return null;
  const pair = { id: nid('pr'), pt: r3(pt), song: r3(songT) };
  x.pairs = normalizePairs([...x.pairs, pair]);
  return pair;
}

// ------------------------------------------------------------ which sound is "the song"

/**
 * The song's sound: { source: 'playthrough' | 'file' | 'none', mediaId, playthroughId }. With "Use the playthrough's
 * audio as the song" on, the default playthrough's file is the song and the song file is not used at all (so a
 * mix never has both). `has(id)` says whether a media file is in the library (a missing playthrough falls back to the song file).
 */
export function songAudioChoice(song, has = () => true) {
  const f = (song && song.files) || {};
  if (f.videoAudio) {
    const pt = playthroughDefault(song);
    if (pt && has(pt.mediaId)) return { source: 'playthrough', mediaId: pt.mediaId, playthroughId: pt.id };
  }
  if (song && song.audioId) return { source: 'file', mediaId: song.audioId, playthroughId: '' };
  return { source: 'none', mediaId: null, playthroughId: '' };
}

/** The media id the song plays, or null. */
export const songAudioId = (song, has) => songAudioChoice(song, has).mediaId;

/** Is this media file the sound of the song (its song file, or the playthrough standing in for it)? */
export const isSongSound = (song, id, has) => !!id && (songAudioChoice(song, has).mediaId === id || song.audioId === id);

/** The label that says which sound is playing. */
export function describeSongAudio(song, info = () => null) {
  const c = songAudioChoice(song, (id) => !!info(id));
  if (c.source === 'playthrough') {
    const pt = playthroughsOf(song).find((x) => x.id === c.playthroughId);
    const rec = info(c.mediaId);
    return `Song sound: the video “${playthroughName(pt, rec && rec.name)}”${song.audioId ? ' (the song file is not used)' : ''}`;
  }
  if (c.source === 'file') {
    const rec = info(c.mediaId);
    return `Song sound: the song file${rec ? ` “${rec.name}”` : ''}`;
  }
  return 'Song sound: none yet';
}

/** Turn "use the playthrough's audio as the song" on or off. Returns true when it changed. */
export function setVideoAudio(song, on) {
  song.files ||= {};
  const want = !!on && list(song).length > 0;
  if (!!song.files.videoAudio === want) return false;
  if (want) song.files.videoAudio = true;
  else delete song.files.videoAudio;
  return true;
}

/**
 * What the edit's `song` ({ mediaId, … }) should point at when the Manager song's sound is `choice`: the new media
 * id, or null when it already does (or the edit plays something else on purpose). The edit follows only between the
 * song file and the song's playthroughs, so a different file you picked by hand stays.
 */
export function followSongSource(editSong, song, choice) {
  if (!editSong || !choice.mediaId || editSong.mediaId === choice.mediaId) return null;
  const mine = new Set([song.audioId, ...playthroughsOf(song).map((x) => x.mediaId)].filter(Boolean));
  return mine.has(editSong.mediaId) ? choice.mediaId : null;
}
