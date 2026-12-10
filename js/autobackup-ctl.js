// The automatic backups as the app uses them: picks where the copies go (the Mac app's backup folder, or this
// browser's storage with an optional folder on disk), runs the timer, and backs up when the app closes and before
// risky actions. The rules and the engine are in autobackup.js; the UI is in autobackup-ui.js.
import { createBackupEngine, loadPrefs, savePrefs, stripSecrets, ago } from './autobackup.js';
import { idbStore, memoryStore, fileStore, fsaOps, desktopOps, mirrorStore, savedFolder, saveFolder } from './backupstore.js';
import { desktop } from './desktop.js';

let ctl = null;
/** The running controller, or null before startAutoBackup (the Projects dialog asks for it). */
export const controller = () => ctl;

const TICK_MS = 30000;
const TOAST_EVERY = 10 * 60000;
const BIG_CHANGES = 5; // backups since the last download that make the web banner offer one
const INFO_KEY = 'pvm.manager.backupInfo.v1';

export const canPickFolder = () => !desktop && typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function';

/** The settings a backup carries: the app settings object without any key, secret or token. */
export const settingsForBackup = (loadSettings) => stripSecrets(loadSettings() || {});

/**
 * deps: { build() -> Promise<string> (the backup text), apply(text) -> Promise (put it in place), toast(msg, kind, ms),
 *         onChange?() }
 */
export function startAutoBackup(deps) {
  if (ctl) return ctl;
  let prefs = loadPrefs();
  let folder = { handle: null, name: '', needsPermission: false }; // web: the optional folder on disk
  let warnedAt = 0;
  let lastFail = '';

  const base = desktop && desktop.backups ? fileStore(desktopOps(desktop.backups), 'folder') : typeof indexedDB !== 'undefined' ? idbStore() : memoryStore();
  let current = base;
  const store = {
    put: (...a) => current.put(...a),
    list: () => current.list(),
    get: (id) => current.get(id),
    remove: (id) => current.remove(id),
  };

  const failToast = (msg) => {
    lastFail = msg;
    const t = Date.now();
    if (t - warnedAt > TOAST_EVERY) {
      warnedAt = t;
      deps.toast(msg, 'error', 9000);
    }
    deps.onChange && deps.onChange();
  };
  const engine = createBackupEngine({
    store,
    build: deps.build,
    prefs: () => prefs,
    onFail: failToast,
    onChange: () => {
      if (!engine.lastError) lastFail = '';
      deps.onChange && deps.onChange();
    },
  });

  async function useFolder(handle) {
    const ops = fsaOps(handle);
    current = mirrorStore(base, fileStore(ops, 'folder'), (e) => failToast(`Backup to the folder failed: ${(e && e.message) || e}.`));
    folder = { handle, name: handle.name, needsPermission: false };
  }
  async function loadFolder() {
    if (!canPickFolder()) return;
    const h = await savedFolder();
    if (!h) return;
    let perm = 'prompt';
    try {
      perm = await h.queryPermission({ mode: 'readwrite' });
    } catch {
      perm = 'denied';
    }
    if (perm === 'granted') await useFolder(h);
    else folder = { handle: h, name: h.name, needsPermission: true };
  }
  const ready = loadFolder().catch(() => {});

  const lastDownloadAt = () => {
    try {
      return (JSON.parse(localStorage.getItem(INFO_KEY)) || {}).lastBackupAt || 0;
    } catch {
      return 0;
    }
  };

  let timer = null;
  const tick = () => ready.then(() => engine.tick()).catch(() => {});
  timer = setInterval(tick, TICK_MS);
  setTimeout(tick, 4000);

  // closing the page: the last changes, best effort (a browser may not finish an async write)
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && prefs.on && engine.close().catch(() => {}));
  if (desktop && desktop.backups && desktop.backups.onClosing) desktop.backups.onClosing(() => Promise.race([engine.close(), new Promise((r) => setTimeout(r, 4500))]));

  ctl = {
    engine,
    ready,
    get prefs() {
      return { ...prefs };
    },
    setPrefs(patch) {
      prefs = { ...prefs, ...patch };
      savePrefs(prefs);
      deps.onChange && deps.onChange();
      if (prefs.on) tick();
    },
    get lastError() {
      return lastFail;
    },
    get folder() {
      return { ...folder, supported: canPickFolder(), desktop: !!desktop };
    },
    /** A backup right now (also used by "Back up now"). Resolves meta or null (failure already toasted). */
    now: () => engine.run('manual', { force: true }),
    /** Before a risky action: a backup that is kept even when nothing changed. Never throws, never blocks on failure. */
    guard: (reason) => engine.guard(reason).catch(() => null),
    async last() {
      return engine.last().catch(() => null);
    },
    /** "Last backup 3 min ago", or why there is none. */
    async statusText() {
      if (!prefs.on) return 'Automatic backups are off';
      const l = await engine.last();
      if (lastFail) return `Last backup failed: ${lastFail.replace(/^Backup failed: /, '')}`;
      return l ? `Last backup ${ago(l.at)}` : 'No backup yet';
    },
    /** Web only: true when many changes were backed up since the last downloaded file. */
    async bigChange() {
      if (desktop || folder.handle) return false;
      const list = await engine.list().catch(() => []);
      return list.filter((e) => e.at > lastDownloadAt()).length >= BIG_CHANGES;
    },
    /** Mac app: choose another folder (native dialog) or go back to the default. Web: pick a folder (needs a click). */
    async chooseFolder() {
      if (desktop && desktop.backups) {
        const r = await desktop.backups.pickDir();
        deps.onChange && deps.onChange();
        return !!r;
      }
      if (!canPickFolder()) return false;
      const handle = await window.showDirectoryPicker({ id: 'pvm-backups', mode: 'readwrite' });
      await saveFolder(handle);
      await useFolder(handle);
      await engine.run('manual', { force: true });
      deps.onChange && deps.onChange();
      return true;
    },
    async allowFolder() {
      if (!folder.handle) return false;
      const p = await folder.handle.requestPermission({ mode: 'readwrite' });
      if (p !== 'granted') return false;
      await useFolder(folder.handle);
      deps.onChange && deps.onChange();
      return true;
    },
    async resetFolder() {
      if (desktop && desktop.backups) await desktop.backups.reset();
      else {
        await saveFolder(null);
        current = base;
        folder = { handle: null, name: '', needsPermission: false };
      }
      deps.onChange && deps.onChange();
    },
    /** The Mac app's folder facts ({ dir, free, total, isDefault }) or null. */
    info: () => (desktop && desktop.backups ? desktop.backups.info().catch(() => null) : Promise.resolve(null)),
    reveal: () => (desktop && desktop.backups ? desktop.backups.reveal() : Promise.resolve(false)),
    restore: (id) => engine.restore(id, deps.apply),
    stop: () => clearInterval(timer),
  };
  return ctl;
}
