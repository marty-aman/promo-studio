// Automatic backups: rolling copies of the Manager data, the Projects library and the settings, so a mistake never
// costs more than a few minutes. Same file format as "Back up" on the Manager (artists.js workspaceBackup), plus a
// `settings` key. The media itself is never in a backup (it is listed by name, as the manual backup does).
//
// This module holds the rules and the engine; where the copies are kept is a `store` (backupstore.js):
//   store.put(id, text, meta), store.list() -> [meta], store.get(id) -> text, store.remove(id)
// Everything here is plain JS with no DOM, so test/autobackup.test.js runs it as it is.

export const DEFAULTS = Object.freeze({ on: true, intervalMin: 5, keep: 20, dailyDays: 14 });
export const INTERVALS = [1, 5, 15, 30, 60];
export const KEEP_CHOICES = [5, 10, 20, 50, 100];
const PREFS_KEY = 'pvm.autobackup.v1';

/** Why a backup was made, in words. */
export const REASONS = { timer: 'Automatic', quit: 'On closing', manual: 'Back up now', 'before-restore': 'Before a restore', 'before-delete': 'Before a delete', 'before-import': 'Before an import' };

/** Settings of the backups (on/off, minutes between, how many to keep). Never throws. */
export function loadPrefs(storage = globalThis.localStorage) {
  let raw = null;
  try {
    raw = JSON.parse(storage.getItem(PREFS_KEY));
  } catch {
    raw = null;
  }
  const r = raw && typeof raw === 'object' ? raw : {};
  const num = (v, min, max, d) => (Number.isFinite(+v) && +v >= min && +v <= max ? Math.round(+v) : d);
  return { on: r.on !== false, intervalMin: num(r.intervalMin, 1, 1440, DEFAULTS.intervalMin), keep: num(r.keep, 1, 500, DEFAULTS.keep), dailyDays: DEFAULTS.dailyDays };
}
export function savePrefs(p, storage = globalThis.localStorage) {
  try {
    storage.setItem(PREFS_KEY, JSON.stringify({ on: p.on !== false, intervalMin: p.intervalMin, keep: p.keep }));
    return true;
  } catch {
    return false;
  }
}

const SECRET = /key|secret|token|passw|credential|bearer|authoriz|client[-_]?id/i;
/** A copy of `v` with every field that looks like a key, secret or token left out (deep). Backups never carry them. */
export function stripSecrets(v) {
  if (Array.isArray(v)) return v.map(stripSecrets);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).filter(([k]) => !SECRET.test(k)).map(([k, x]) => [k, stripSecrets(x)]));
  return v;
}

const pad = (n) => String(n).padStart(2, '0');
/** 2026-12-10 in the person's own time zone. */
export const dayKey = (t) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

/**
 * Which backups to keep: the newest `keep`, plus the newest one of each of the last `dailyDays` days. `entries`:
 * [{ id, at }] in any order. Resolves { keep: [...], drop: [...] } (both newest first).
 */
export function pickRetained(entries, { keep = DEFAULTS.keep, dailyDays = DEFAULTS.dailyDays, now = Date.now() } = {}) {
  const sorted = [...entries].sort((a, b) => b.at - a.at);
  const keepIds = new Set(sorted.slice(0, Math.max(1, keep)).map((e) => e.id));
  const oldest = new Date(now);
  oldest.setHours(0, 0, 0, 0);
  oldest.setDate(oldest.getDate() - (dailyDays - 1));
  const seen = new Set();
  for (const e of sorted) {
    const day = dayKey(e.at);
    if (e.at >= +oldest && !seen.has(day)) {
      seen.add(day);
      keepIds.add(e.id);
    }
  }
  return { keep: sorted.filter((e) => keepIds.has(e.id)), drop: sorted.filter((e) => !keepIds.has(e.id)) };
}

/** What a backup text holds, for the list: { artists, songs, projects, designs, settings }. */
export function holdsOf(text) {
  try {
    const j = JSON.parse(text);
    const artists = Array.isArray(j.artists) ? j.artists : [];
    return {
      artists: artists.length,
      songs: artists.reduce((n, a) => n + ((a && a.songs) || []).length, 0),
      projects: j.projects && Array.isArray(j.projects.video) ? j.projects.video.length : 0,
      designs: j.projects && Array.isArray(j.projects.photo) ? j.projects.photo.length : 0,
      settings: !!(j.settings && Object.keys(j.settings).length),
    };
  } catch {
    return { artists: 0, songs: 0, projects: 0, designs: 0, settings: false };
  }
}

/** A short sentence for a backup's contents: "2 artists, 14 songs, 3 projects, 1 design, settings". */
export function describeHolds(h) {
  const n = (c, w) => (c ? `${c} ${w}${c === 1 ? '' : 's'}` : '');
  return [n(h.artists, 'artist'), n(h.songs, 'song'), n(h.projects, 'project'), n(h.designs, 'design'), h.settings ? 'settings' : ''].filter(Boolean).join(', ') || 'empty';
}

/** What went wrong, in words a person can act on. */
export function explainFailure(e) {
  const m = String((e && (e.message || e.name || e.code)) || e || '');
  if (/ENOSPC|QuotaExceeded|quota|full/i.test(m) || (e && e.name === 'QuotaExceededError')) return 'the disk or the browser storage is full';
  if (/ENOENT|not found|NotFoundError|missing/i.test(m)) return 'the backup folder is missing';
  if (/EACCES|EPERM|NotAllowed|permission/i.test(m)) return 'the backup folder is not writable';
  return m.slice(0, 120) || 'unknown error';
}

/** "3 min ago", "just now", "2 days ago". */
export function ago(at, now = Date.now()) {
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 45) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const hr = Math.round(m / 60);
  if (hr < 24) return `${hr} hour${hr === 1 ? '' : 's'} ago`;
  const d = Math.round(hr / 24);
  return `${d} day${d === 1 ? '' : 's'} ago`;
}

const sigOf = (text) => text.replace(/"savedAt":\s*"[^"]*",?/, ''); // the time stamp alone is not a change
let seq = 0;
const newId = (at) => `backup-${new Date(at).toISOString().replace(/[-:]/g, '').replace(/\..*$/, '').replace('T', '-')}-${(seq++ % 1000).toString().padStart(3, '0')}.json`;

/**
 * The engine. `build()` -> Promise<string> (the backup text), `prefs()` -> { on, intervalMin, keep, dailyDays },
 * `onFail(message)` is told once per failure and never blocks anything.
 */
export function createBackupEngine({ store, build, prefs = () => DEFAULTS, now = Date.now, onFail = () => {}, onChange = () => {} }) {
  let lastSig = null;
  let lastAt = 0;
  let lastError = '';
  let busy = null;

  async function rotate() {
    let list = [];
    try {
      list = await store.list();
    } catch {
      return;
    }
    const { drop } = pickRetained(list, { ...prefs(), now: now() });
    for (const e of drop) await Promise.resolve(store.remove(e.id)).catch(() => {});
  }

  async function runNow(reason, force) {
    let text;
    try {
      text = await build();
    } catch (e) {
      lastError = explainFailure(e);
      onFail(`Backup failed: ${lastError}.`);
      return null;
    }
    const sig = sigOf(text);
    if (!force && sig === lastSig) {
      lastAt = now(); // looked, nothing to save: look again after the interval, not at every tick
      return null;
    }
    const at = now();
    const meta = { id: newId(at), at, reason, bytes: text.length, holds: holdsOf(text) };
    try {
      await store.put(meta.id, text, meta);
    } catch (e) {
      lastError = explainFailure(e);
      onFail(`Backup failed: ${lastError}. Your work is not affected.`);
      onChange();
      return null;
    }
    lastSig = sig;
    lastAt = at;
    lastError = '';
    await rotate();
    onChange();
    return meta;
  }

  // one backup at a time: a second request waits for the first
  const run = (reason, { force = false } = {}) => {
    const p = (busy || Promise.resolve()).then(() => runNow(reason, force));
    busy = p.catch(() => {});
    return p;
  };

  return {
    run,
    /** Called every so often: a backup when they are on and the interval has passed (and something changed). */
    async tick() {
      const p = prefs();
      if (!p.on) return null;
      if (!lastAt) {
        const l = await Promise.resolve(store.list()).catch(() => []);
        lastAt = l.reduce((m, e) => Math.max(m, e.at), 0);
      }
      if (now() - lastAt < p.intervalMin * 60000) return null;
      return run('timer');
    },
    /** Before a risky action (delete, restore, import): a backup now, even when nothing changed. Resolves meta or null. */
    guard: (reason) => run(reason, { force: true }),
    /** When the app closes: a backup if anything changed. */
    close: () => (prefs().on ? run('quit') : Promise.resolve(null)),
    list: async () => (await store.list()).sort((a, b) => b.at - a.at),
    async last() {
      const l = await this.list().catch(() => []);
      return l[0] || null;
    },
    get lastError() {
      return lastError;
    },
    /**
     * Put a backup back. First a safety backup of what is here now; when that fails nothing is restored. `apply(text)`
     * does the restoring. Resolves { ok, safety } or { ok: false, error }.
     */
    async restore(id, apply) {
      let text;
      try {
        text = await store.get(id);
        const j = JSON.parse(text);
        if (!j || !j.promoStudioManager) throw new Error('not a backup');
      } catch (e) {
        return { ok: false, error: `That backup could not be read (${explainFailure(e)}).` };
      }
      const safety = await run('before-restore', { force: true });
      if (!safety) return { ok: false, error: 'A safety backup of what is here now could not be made, so nothing was restored.' };
      try {
        await apply(text);
      } catch (e) {
        return { ok: false, safety, error: String((e && e.message) || e) };
      }
      return { ok: true, safety };
    },
    get: (id) => store.get(id),
    remove: async (id) => {
      await store.remove(id);
      onChange();
    },
  };
}
