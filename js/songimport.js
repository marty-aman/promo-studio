// What the "Import from song" menu offers for the song you are working on. Pure: no media is opened, only listed.
// Every action is one the editor already has (see ui.sendToEdit in app.js): this only decides what is on the menu and,
// for an empty group, why it is off.
import { studioSongFiles, stemRoleLabel } from './manager/files.js';
import { songAudioId } from './playthrough.js';

const act = (how, label, title = '') => ({ how, label, title });

/**
 * song: a Manager song (or null). Options: info(id) → { id, name, kind, duration, title? } or null (a file still in the
 * library), midis: media records of MIDI files matching the song, coverId: the song's cover (a media id in the library) or '',
 * lyrics: songLyricsPlan(song) ({ kind: 'timed' | 'text' | 'instrumental' | 'none' }).
 * Returns [{ key, label, reason, items: [{ key, label, mediaId?, lyrics?, actions: [{ how, label, title }] }] }]; a group with no
 * items has `reason`, the sentence for why it is off.
 */
export function songImportGroups(song, { info = () => null, midis = [], coverId = '', lyrics = { kind: 'none' } } = {}) {
  if (!song) return [];
  const has = (id) => !!info(id);
  const f = studioSongFiles([song], info)[0] || { video: null, footage: [], stems: [], tabs: [], playthroughs: [] };
  const soundId = songAudioId(song, has);
  const sound = soundId && info(soundId);
  const group = (key, label, items, reason) => ({ key, label, items, reason: items.length ? '' : reason });
  const clipActions = [act('layer', 'Add', 'The whole video as a new layer at the playhead, on top'), act('clip', 'Add to main track', 'Add to the end of the main video track'), act('overlay', 'On top', 'Picture-in-picture at the playhead')];
  const lyricItems = [];
  if (lyrics.kind === 'timed') lyricItems.push({ key: 'lyrics-timed', label: 'Timed lyrics', lyrics: 'timed', actions: [act('lyrics', 'Add', 'Replace the lyric lines with the song’s timed lyrics')] });
  if (String(song.lyrics || '').trim() && lyrics.kind !== 'instrumental') lyricItems.push({ key: 'lyrics-text', label: 'Lyrics text', lyrics: 'text', actions: [act('lyrics', 'At playhead', 'Add the lines at the playhead, 2.5 s a line, to tap along and time')] });
  return [
    group('audio', 'Song audio', sound ? [{ key: 'song', label: sound.name, mediaId: sound.id, actions: [act('audio', 'Add as audio', 'An extra audio layer at the playhead (use the Song control to make it the soundtrack)')] }] : [], 'No song file on this song yet'),
    group('stems', 'Stems', f.stems.map((s) => ({ key: s.id, label: `${s.role === 'other' ? 'Stem' : stemRoleLabel(s.role)}: ${s.label || s.name}`, mediaId: s.id, actions: [act('audio', 'Audio'), ...(s.role === 'drums' || s.role === 'perc' ? [act('drums', 'Drum chart')] : []), act('viz', 'Visualizer')] })), 'No stems on this song'),
    group('lyrics', 'Lyrics', lyricItems, lyrics.kind === 'instrumental' ? 'This song is marked instrumental' : 'No lyrics on this song yet'),
    group('tabs', 'Tabs and charts', f.tabs.map((t) => ({ key: t.id, label: t.title || t.name, mediaId: t.id, actions: [act('tab', 'Add', 'Show the tab on the video')] })), 'No Guitar Pro file on this song'),
    group('midi', 'MIDI', midis.filter((m) => has(m.id)).map((m) => ({ key: m.id, label: m.name, mediaId: m.id, actions: [act('midi', 'Show on video')] })), 'No MIDI file named like this song'),
    group('cover', 'Cover art', coverId && has(coverId) ? [{ key: 'cover', label: (info(coverId) || {}).name || 'Cover', mediaId: coverId, actions: [act('cover', 'Use on end card')] }] : [], 'No cover art on this song or its release'),
    group('playthroughs', 'Playthroughs', f.playthroughs.map((m) => ({ key: m.ptId || m.id, label: `${m.section}: ${m.label}`, mediaId: m.id, actions: [act('playthrough-layer', 'Add', 'As a new layer at the playhead, lined up with the song by its sync pairs; its sound stays off'), act('playthrough', 'Add to main track', 'Lined up with the song by its sync pairs; its sound stays off'), act('playthrough-pip', 'On top')] })), 'No playthroughs on this song'),
    group('video', 'Music video', f.video ? [{ key: 'mv', label: f.video.name, mediaId: f.video.id, actions: clipActions }] : [], 'No music video on this song'),
    group('footage', 'Footage', f.footage.map((m) => ({ key: m.id, label: m.note || m.name, mediaId: m.id, actions: clipActions })), 'No footage on this song'),
  ];
}
