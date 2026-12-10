// The app side of "Completed" (see manager/completed.js): saving finished exports on a song, and marking Video Studio
// projects completed. Built once in app.js; the Manager gets it as studio.completed, the Video Studio as ui.finishedExport.
//
// Where a finished short's file goes:
//   - a browser export (a Blob) up to KEEP_MAX_BYTES is added to the media library like any other media, so it plays
//     and downloads from the song page, and is part of backups and Export everything with the rest of the library;
//   - a bigger one, or one the Mac app already wrote to a file on disk (no Blob in memory), keeps its details only
//     (title, length, size, format, where it was saved, a small picture); the file stays where it is.
import { toast } from './dom.js';
import { addMedia } from './media.js';
import { projectStore } from './projectstore.js';
import { askCompleted } from './completed-ui.js';
import { addShorts, markedCompleted, unmarked, formatText, projectSongId, KEEP_MAX_BYTES } from './manager/completed.js';

const HIDE_KEY = 'pvm.projects.hideCompleted';

/** A small JPEG of a canvas (or '' when it cannot be read). */
export function canvasThumb(canvas, w = 120) {
  try {
    if (!canvas || !canvas.width) return '';
    const t = document.createElement('canvas');
    t.width = w;
    t.height = Math.max(1, Math.round((canvas.height / canvas.width) * w));
    t.getContext('2d').drawImage(canvas, 0, 0, t.width, t.height);
    return t.toDataURL('image/jpeg', 0.6);
  } catch {
    return '';
  }
}

/** A small JPEG of a frame of a video Blob, or '' when the browser cannot show it. */
export function blobThumb(blob, w = 120) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const v = document.createElement('video');
    const end = (v2) => {
      URL.revokeObjectURL(url);
      resolve(v2 || '');
    };
    const timer = setTimeout(() => end(''), 4000);
    v.muted = true;
    v.preload = 'auto';
    v.onloadeddata = () => {
      v.currentTime = Math.min(0.5, (v.duration || 1) / 2);
    };
    v.onseeked = () => (clearTimeout(timer), end(frameOf(v, w)));
    v.onerror = () => (clearTimeout(timer), end(''));
    v.src = url;
  });
}
function frameOf(v, w) {
  try {
    const t = document.createElement('canvas');
    t.width = w;
    t.height = Math.max(1, Math.round((v.videoHeight / (v.videoWidth || 1)) * w));
    t.getContext('2d').drawImage(v, 0, 0, t.width, t.height);
    return t.toDataURL('image/jpeg', 0.6);
  } catch {
    return '';
  }
}

/**
 * deps: { manager: () => the Manager, projects (createVideoProjects), store (the edit), canvas, setMode(name) }
 */
export function createCompletedApi({ manager, projects, store, canvas, setMode }) {
  const songs = () => (manager() ? manager().store.get().songs.map((s) => ({ id: s.id, title: s.title })) : []);
  /** The song an export or project is most likely for: its own song, the song using its file, else the one open in the Manager. */
  const defaultSong = (p = store.get()) => {
    const m = manager();
    if (!m) return '';
    const mine = projectSongId(p, m.store.get().songs);
    if (mine) return mine;
    const byFile = p.song && m.songsWithAudio(p.song.mediaId).find((x) => m.store.get().songs.some((s) => s.id === x.song.id));
    if (byFile) return byFile.song.id;
    const cur = m.currentSong();
    return cur && m.store.get().songs.some((s) => s.id === cur.id) ? cur.id : '';
  };
  const titleOf = (songId) => (songs().find((s) => s.id === songId) || {}).title || '';

  const api = {
    songs,
    defaultSong,
    titleOf,

    /**
     * Save finished exports on a song: asks which song, titles, where it goes, link and notes. `files` =
     * [{ name, blob?, saved?: { path, bytes }, seconds, aspect, w, h, mime }]. Resolves how many were saved (0 when cancelled).
     */
    async finishedExport(files, songId = '') {
      if (!files || !files.length) return 0;
      const m = manager();
      if (!m) return 0;
      const items = files.map((f) => ({ title: String(f.title || f.name || '').replace(/\.[a-z0-9]+$/i, ''), detail: f.name }));
      const ans = await askCompleted({
        title: files.length > 1 ? `Save ${files.length} videos as completed shorts` : 'Save to this song’s completed shorts',
        okText: 'Save to the song',
        songs: songs(),
        songId: songId || defaultSong(),
        items,
        shorts: true,
        platforms: (files.find((f) => f.platforms && f.platforms.length) || {}).platforms || [],
        note: files.some((f) => !f.blob || f.blob.size > KEEP_MAX_BYTES) ? 'A file that is saved on disk (Mac app) or over 400 MB stays where it is: only its details are kept here.' : 'The video is kept in the media library, so it plays and downloads from the song.',
      });
      if (!ans) return 0;
      const recs = [];
      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        const ext = f.name && /\.(\w+)$/.exec(f.name) ? /\.(\w+)$/.exec(f.name)[1].toLowerCase() : f.mime && f.mime.includes('mp4') ? 'mp4' : 'webm';
        const base = { title: ans.titles[i] || items[i].title, name: f.name || `short.${ext}`, seconds: f.seconds || 0, format: formatText({ aspect: f.aspect, w: f.w, h: f.h, ext }), platforms: ans.platforms, link: files.length === 1 ? ans.link : '', notes: ans.notes };
        if (f.blob && f.blob.size <= KEEP_MAX_BYTES) {
          try {
            const rec = await addMedia(f.blob, base.name, { kind: 'video', source: 'export' });
            recs.push({ ...base, mediaId: rec.id, bytes: f.blob.size, seconds: base.seconds || rec.duration || 0 });
            continue;
          } catch (e) {
            toast(`Could not keep ${base.name} in the media library (${e.message || 'storage full?'}). Its details are saved.`, 'error', 6000);
          }
        }
        const thumb = f.blob ? await blobThumb(f.blob) : canvasThumb(canvas);
        recs.push({ ...base, mediaId: '', bytes: (f.saved && f.saved.bytes) || (f.blob && f.blob.size) || 0, path: (f.saved && f.saved.path) || '', thumb: thumb || canvasThumb(canvas) });
      }
      m.store.update((d) => {
        const s = d.songs.find((x) => x.id === ans.songId);
        if (s) addShorts(s, recs);
      });
      const t = titleOf(ans.songId);
      toast(`Saved ${recs.length === 1 ? `“${recs[0].title}”` : `${recs.length} videos`} to “${t}” (Completed tab).`, 'info', 5000);
      return recs.length;
    },

    // ------------------------------------------------ completed projects (a flag on the Projects entry)
    /** The entry's flag with the song's name: { songId, title, at } or null. */
    flagOf: (e) => (e && e.completed ? { ...e.completed, title: titleOf(e.completed.songId) } : null),
    async setCompleted(id, songId) {
      await projects.ready;
      const e = projectStore.get(id);
      if (!e) return false;
      if (projects.flush) await projects.flush(); // an edit that is still waiting to save goes first
      const cur = projectStore.get(id) || e;
      const ok = await projectStore.put(songId ? markedCompleted(cur, songId) : unmarked(cur));
      if (!ok) toast('Could not save that change: the browser’s storage may be full.', 'error', 6000);
      return ok;
    },
    /** Mark the OPEN project completed for a song (saving it to Projects first when it is not there yet). */
    async completeOpen(songId, name = '') {
      const p = store.get();
      await projects.ready;
      if (!(p.projectId && projectStore.get(p.projectId))) {
        if (!(await projects.saveOpen(name || p.name))) return false;
      }
      return api.setCompleted(store.get().projectId, songId);
    },
    hideCompleted: () => {
      try {
        return localStorage.getItem(HIDE_KEY) === '1';
      } catch {
        return false;
      }
    },
    setHideCompleted(on) {
      try {
        localStorage.setItem(HIDE_KEY, on ? '1' : '0');
      } catch {
        /* the choice lasts until the page closes */
      }
    },
    /** For the song page: the projects marked completed for a song, loaded from storage first. */
    async load() {
      await projects.ready;
    },
    entries: () => projectStore.all(),
    async openProject(id) {
      await projects.open(id);
      setMode('studio');
    },
    rename: (id, name) => projects.rename(id, name),
    duplicate: (id) => projects.duplicate(id), // the copy is a normal project (projects-video.js drops the flag)
    remove: (id) => projects.remove(id),
  };
  /** What the Projects dialog needs to mark and show completed projects. */
  api.completion = {
    songs,
    defaultSong: () => defaultSong(),
    titleOf,
    currentFlag: () => api.flagOf(projectStore.get(store.get().projectId)),
    markOpen: (songId, name) => api.completeOpen(songId, name),
    unmark: () => api.setCompleted(store.get().projectId, null),
    async markId(e) {
      const ans = await askCompleted({ title: `Mark “${e.name}” as completed`, okText: 'Mark completed', songs: songs(), songId: projectSongId(e.data, songs()) || defaultSong(), note: 'It stays in Projects and is listed on that song’s Completed tab.' });
      if (ans) await api.setCompleted(e.id, ans.songId);
    },
    unmarkId: (id) => api.setCompleted(id, null),
    hidden: () => api.hideCompleted(),
    setHidden: (on) => api.setHideCompleted(on),
  };
  return api;
}
