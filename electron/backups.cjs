// The Mac app's backup folder: rolling backup files the page writes (js/autobackup.js decides when and what to
// keep; this only stores, lists, reads and deletes). Plain Node, no Electron, so test/ can run it.
//
// The page names a file; the path is built here, inside the folder. Only two kinds of name are accepted:
// backup-YYYYMMDD-HHMMSS-NNN.json and the index file. The folder defaults to <userData>/Backups and can be changed
// (the choice is kept in <userData>/backup-config.json).
'use strict';
const fsp = require('node:fs/promises');
const path = require('node:path');

const NAME = /^(backup-[0-9]{8}-[0-9]{6}-[0-9]{3}\.json|backups-index\.json)$/;
const MAX_BYTES = 512 * 1024 * 1024;

function createBackups({ userData, freeBytes = async () => null }) {
  const configFile = path.join(userData, 'backup-config.json');
  let custom = null; // the folder the person chose, or null for the default
  let loaded = false;

  async function load() {
    if (loaded) return;
    loaded = true;
    try {
      const j = JSON.parse(await fsp.readFile(configFile, 'utf8'));
      if (j && typeof j.dir === 'string' && path.isAbsolute(j.dir)) custom = j.dir;
    } catch {
      custom = null;
    }
  }
  const defaultDir = () => path.join(userData, 'Backups');
  const check = (name) => {
    if (typeof name !== 'string' || !NAME.test(name)) throw new Error('Not a backup file name');
    return name;
  };

  return {
    defaultDir,
    async dir() {
      await load();
      return custom || defaultDir();
    },
    /** Use another folder (absolute, must be a folder that exists or can be made). null goes back to the default. */
    async setDir(p) {
      await load();
      if (p === null) custom = null;
      else {
        if (typeof p !== 'string' || !path.isAbsolute(p) || p.includes('\0')) throw new Error('Not an absolute folder');
        await fsp.mkdir(p, { recursive: true });
        const st = await fsp.stat(p);
        if (!st.isDirectory()) throw new Error('Not a folder');
        custom = path.resolve(p);
      }
      await fsp.mkdir(userData, { recursive: true });
      await fsp.writeFile(configFile, JSON.stringify({ dir: custom }));
      return this.dir();
    },
    /** Write one file through a temp file (a crash never leaves half a backup). Throws ENOSPC when the disk is too full. */
    async write(name, text) {
      check(name);
      if (typeof text !== 'string' || text.length > MAX_BYTES) throw new Error('Backup is too big');
      const d = await this.dir();
      await fsp.mkdir(d, { recursive: true });
      const free = await freeBytes(d);
      if (free != null && free < Buffer.byteLength(text) + 50 * 1024 * 1024) {
        const e = new Error('The disk is full');
        e.code = 'ENOSPC';
        throw e;
      }
      const tmp = path.join(d, `${name}.${process.pid}.tmp`);
      await fsp.writeFile(tmp, text);
      await fsp.rename(tmp, path.join(d, name));
      return true;
    },
    async read(name) {
      check(name);
      try {
        return await fsp.readFile(path.join(await this.dir(), name), 'utf8');
      } catch (e) {
        if (e.code === 'ENOENT' && name === 'backups-index.json') return '{}'; // no index yet: not an error
        throw e;
      }
    },
    async remove(name) {
      check(name);
      try {
        await fsp.unlink(path.join(await this.dir(), name));
      } catch (e) {
        if (e.code !== 'ENOENT') throw e;
      }
      return true;
    },
    /** [{ name, size, mtime }] of the files here (a missing folder is an empty list, not an error). */
    async list() {
      const d = await this.dir();
      let names = [];
      try {
        names = await fsp.readdir(d);
      } catch (e) {
        if (e.code === 'ENOENT') return [];
        throw e;
      }
      const out = [];
      for (const name of names) {
        if (!NAME.test(name)) continue;
        const st = await fsp.stat(path.join(d, name)).catch(() => null);
        if (st && st.isFile()) out.push({ name, size: st.size, mtime: st.mtimeMs });
      }
      return out;
    },
  };
}

module.exports = { createBackups, NAME };
