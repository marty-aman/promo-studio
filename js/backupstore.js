// Where automatic backups are kept (see autobackup.js). Every store has the same four calls:
//   put(id, text, meta), list() -> [meta], get(id) -> text, remove(id)
//   memoryStore()      tests and the no-storage fallback
//   idbStore()         this browser's own storage (small copies, a database of its own: pvm-backups)
//   fileStore(ops)     a folder: ops = { write(name, text), read(name), remove(name), list() -> [{ name, size, mtime }] }.
//                      A small index file next to the copies keeps the "what it holds" notes.
//   fsaOps(handle)     ops over a folder the person picked in a browser (File System Access)
//   desktopOps(bridge) ops over the Mac app's backup folder (window.desktop.backups)
//   mirrorStore(a, b)  a is the truth; every put and remove also goes to b, and a failure there is reported, not fatal
import { holdsOf } from './autobackup.js';

const NAME = /^backup-[0-9]{8}-[0-9]{6}-[0-9]{3}\.json$/;
const INDEX = 'backups-index.json';

export function memoryStore() {
  const m = new Map();
  return {
    kind: 'memory',
    async put(id, text, meta) {
      m.set(id, { text, meta });
    },
    async list() {
      return [...m.values()].map((x) => x.meta);
    },
    async get(id) {
      if (!m.has(id)) throw new Error('not found');
      return m.get(id).text;
    },
    async remove(id) {
      m.delete(id);
    },
  };
}

// ---------------------------------------------------------------- this browser
const DB = 'pvm-backups';
let dbp = null;
function db() {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore('meta', { keyPath: 'id' });
        req.result.createObjectStore('text', { keyPath: 'id' });
        req.result.createObjectStore('handles', { keyPath: 'id' });
      };
      req.onsuccess = () => {
        req.result.onversionchange = () => {
          req.result.close();
          dbp = null;
        };
        resolve(req.result);
      };
      req.onerror = () => reject(req.error);
    }).catch((e) => {
      dbp = null;
      throw e;
    });
  }
  return dbp;
}
const tx = (names, mode, fn) =>
  db().then(
    (d) =>
      new Promise((resolve, reject) => {
        const t = d.transaction(names, mode);
        let out;
        t.oncomplete = () => resolve(out);
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error || new Error('QuotaExceededError'));
        out = fn(...names.map((n) => t.objectStore(n)));
      }),
  );
const get = (r) => new Promise((res, rej) => ((r.onsuccess = () => res(r.result)), (r.onerror = () => rej(r.error))));

export function idbStore() {
  return {
    kind: 'browser',
    put: (id, text, meta) => tx(['meta', 'text'], 'readwrite', (m, t) => (m.put(meta), t.put({ id, text }))),
    list: () => tx(['meta'], 'readonly', (m) => get(m.getAll())).then((x) => x || []),
    get: async (id) => {
      const r = await tx(['text'], 'readonly', (t) => get(t.get(id)));
      if (!r) throw new Error('not found');
      return r.text;
    },
    remove: (id) => tx(['meta', 'text'], 'readwrite', (m, t) => (m.delete(id), t.delete(id))),
  };
}

/** The folder the person picked in this browser, kept between visits (null when none or the browser lost it). */
export async function savedFolder() {
  try {
    const r = await tx(['handles'], 'readonly', (s) => get(s.get('folder')));
    return r ? r.handle : null;
  } catch {
    return null;
  }
}
export const saveFolder = (handle) => tx(['handles'], 'readwrite', (s) => (handle ? s.put({ id: 'folder', handle }) : s.delete('folder')));

// ---------------------------------------------------------------- folders
const atOf = (name) => {
  const m = /^backup-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})-/.exec(name);
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : 0;
};

export function fileStore(ops, kind = 'folder') {
  const readIndex = async () => {
    try {
      const j = JSON.parse(await ops.read(INDEX));
      return j && typeof j === 'object' ? j : {};
    } catch {
      return {};
    }
  };
  // one index write at a time
  let writing = Promise.resolve();
  const writeIndex = (idx) => (writing = writing.catch(() => {}).then(() => ops.write(INDEX, JSON.stringify(idx))));
  return {
    kind,
    async put(id, text, meta) {
      if (!NAME.test(id)) throw new Error('bad backup name');
      await ops.write(id, text);
      const idx = await readIndex();
      idx[id] = meta;
      await writeIndex(idx).catch(() => {}); // the copy is safe; the index is rebuilt from the files when it is missing
    },
    async list() {
      const [files, idx] = await Promise.all([ops.list(), readIndex()]);
      const out = [];
      for (const f of files) {
        if (!NAME.test(f.name)) continue;
        let meta = idx[f.name];
        if (!meta) {
          let holds = holdsOf('');
          try {
            holds = holdsOf(await ops.read(f.name));
          } catch {
            /* unreadable: listed as empty */
          }
          meta = { id: f.name, at: atOf(f.name) || f.mtime || 0, reason: 'timer', bytes: f.size || 0, holds };
        }
        out.push({ ...meta, bytes: f.size || meta.bytes });
      }
      return out;
    },
    get: (id) => ops.read(id),
    async remove(id) {
      if (!NAME.test(id)) return;
      await ops.remove(id);
      const idx = await readIndex();
      if (idx[id]) {
        delete idx[id];
        await writeIndex(idx).catch(() => {});
      }
    },
  };
}

export function fsaOps(dir) {
  return {
    async write(name, text) {
      const f = await dir.getFileHandle(name, { create: true });
      const w = await f.createWritable();
      await w.write(text);
      await w.close();
    },
    async read(name) {
      return (await (await dir.getFileHandle(name)).getFile()).text();
    },
    async remove(name) {
      await dir.removeEntry(name);
    },
    async list() {
      const out = [];
      for await (const [name, h] of dir.entries()) {
        if (h.kind !== 'file' || !NAME.test(name)) continue;
        const f = await h.getFile();
        out.push({ name, size: f.size, mtime: f.lastModified });
      }
      return out;
    },
  };
}

export const desktopOps = (b) => ({ write: (n, t) => b.write(n, t), read: (n) => b.read(n), remove: (n) => b.remove(n), list: () => b.list() });

export function mirrorStore(a, b, onMirrorFail = () => {}) {
  return {
    kind: a.kind,
    mirror: b,
    async put(id, text, meta) {
      await a.put(id, text, meta);
      await b.put(id, text, meta).catch((e) => onMirrorFail(e));
    },
    list: () => a.list(),
    get: (id) => a.get(id),
    async remove(id) {
      await a.remove(id);
      await b.remove(id).catch(() => {});
    },
  };
}
