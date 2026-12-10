// Desktop check for automatic backups, run inside the Mac app's main process on Linux (the way the earlier Mac-app
// checks ran). Needs an Electron that starts here (39 does; 45 does not on this machine):
//   PVM_OFFSCREEN=1 PVM_USER_DATA=<tmp> PVM_BACKUP_DIR=<tmp2> PVM_E2E=checks/backup-desktop-e2e.cjs PVM_RESULT=<file> \
//     <electron39> --no-sandbox --disable-gpu .
// It writes one line per check to PVM_RESULT and exits with 0 when every check passed.
'use strict';
const fs = require('node:fs');
const path = require('node:path');

module.exports = ({ app, win }) => {
  const out = process.env.PVM_RESULT || '/tmp/ab1-desktop.txt';
  const dir = path.resolve(process.env.PVM_BACKUP_DIR);
  const userData = app.getPath('userData');
  let pass = 0;
  const fails = [];
  const log = (s) => fs.appendFileSync(out, `${s}\n`);
  fs.writeFileSync(out, '');
  const ok = (c, m) => {
    c ? pass++ : fails.push(m);
    log(`${c ? 'ok  ' : 'FAIL'} ${m}`);
  };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const js = (code) => win.webContents.executeJavaScript(`(async () => { return ${code}; })()`);
  const files = (d) => (fs.existsSync(d) ? fs.readdirSync(d).filter((f) => /^backup-.*\.json$/.test(f)) : []);
  const until = async (code, what, ms = 20000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      try {
        if (await js(code)) return true;
      } catch {
        /* page busy */
      }
      await wait(250);
    }
    ok(false, `timeout: ${what}`);
    return false;
  };

  (async () => {
    try {
      await until(`document.body.classList.contains('ready') && !!window.__pvmBackups`, 'app ready', 60000);
      await js(`(window.confirm = () => true, 1)`);
      ok(await js(`!!window.desktop && !!window.desktop.backups`), 'bridge has backups');
      ok((await js(`window.desktop.info().then((i) => i.capabilities.includes('backups'))`)) === true, 'capability listed');
      const info0 = await js(`window.desktop.backups.info()`);
      ok(info0.isDefault && info0.dir === path.join(userData, 'Backups'), `default folder is inside the app folder (${info0.dir})`);
      ok(info0.free > 0 && info0.total > 0, 'folder reports real disk free/total');

      // change the folder (dev hook picks PVM_BACKUP_DIR), then the first backup lands in it
      ok(await js(`window.__pvmBackups.chooseFolder()`), 'Change folder works');
      ok((await js(`window.desktop.backups.info().then((i) => i.dir)`)) === dir, 'folder changed');
      await js(`(window.__pvmBackups.setPrefs({ keep: 3, intervalMin: 1 }), 1)`);
      await until(`window.__pvmBackups.engine.list().then((l) => l.length >= 0)`, 'list');
      const first = await js(`window.__pvmBackups.now().then((m) => m && m.id)`);
      ok(!!first && files(dir).includes(first), `Back up now wrote ${first} in the backup folder`);
      ok(fs.existsSync(path.join(dir, 'backups-index.json')), 'index file written');
      const text = JSON.parse(fs.readFileSync(path.join(dir, first), 'utf8'));
      ok(text.promoStudioManager && Array.isArray(text.artists), 'file is the normal backup format');
      ok(!fs.readdirSync(dir).some((f) => f.endsWith('.tmp')), 'no half-written temp files');

      // rotation: keep 3
      for (let i = 0; i < 6; i++) {
        await js(`(__pvm.manager.store.update((d) => { d.band.name = 'Edit ${i}'; }), 1)`);
        await js(`window.__pvmBackups.now().then(() => 1)`);
        await wait(1100); // file names carry the second
      }
      ok(files(dir).length === 3, `rotation keeps 3 files (${files(dir).length})`);
      const idx = JSON.parse(fs.readFileSync(path.join(dir, 'backups-index.json'), 'utf8'));
      ok(Object.keys(idx).length === 3, 'index matches the files');

      // the timer path: interval 1 min, a change, wait for a timer backup
      await js(`(__pvm.manager.store.update((d) => { d.band.name = 'Timer edit'; }), 1)`);
      const got = await until(`window.__pvmBackups.engine.list().then((l) => l.some((e) => e.reason === 'timer'))`, 'timer backup', 120000);
      ok(got, 'the timer wrote a backup while there were changes');

      // restore with a safety backup
      await js(`(__pvm.manager.store.update((d) => { d.band.name = 'After the backup'; }), 1)`);
      const target = await js(`window.__pvmBackups.engine.list().then(async (l) => { for (const e of l) { if (JSON.parse(await window.__pvmBackups.engine.get(e.id)).artists.some((a) => a.band.name === 'Timer edit')) return e.id; } return null; })`);
      ok(!!target, 'found the backup with Timer edit');
      const r = await js(`window.__pvmBackups.restore(${JSON.stringify(target)})`);
      ok(r && r.ok, 'restore ok');
      ok(await js(`__pvm.manager.workspace().artists.some((a) => a.band.name === 'Timer edit') && !__pvm.manager.workspace().artists.some((a) => a.band.name === 'After the backup')`), 'state restored');
      const safety = files(dir).map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))).some((j) => j.artists.some((a) => a.band.name === 'After the backup'));
      ok(safety, 'the safety backup on disk holds the state before the restore');

      // delete + Recently deleted on disk-backed app
      await js(`(__pvm.store.update((d) => { d.name = 'Desk A'; }), __pvm.ui.openProjects(), 1)`);
      await until(`!!document.querySelector('dialog.projects-dialog[open]')`, 'projects dialog');
      await js(`[...document.querySelectorAll('dialog.projects-dialog button')].find((b) => b.textContent.trim() === 'Save to Projects').click()`);
      await until(`!!document.querySelector('dialog.ask-dialog input')`, 'name box');
      await js(`(() => { const i = document.querySelector('dialog.ask-dialog input'); i.value = 'Desk A'; i.form.requestSubmit(); return 1; })()`);
      await until(`!!document.querySelector('.projects-item')`, 'saved');
      await js(`[...document.querySelectorAll('.projects-item button')].find((b) => b.getAttribute('aria-label') === 'Delete Desk A').click()`);
      await until(`!!document.querySelector('[data-k=recently-deleted]')`, 'recently deleted shown');
      ok(true, 'delete shows Recently deleted');
      ok(files(dir).some((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')).projects), 'a backup holding the project was written before the delete');
      await js(`[...document.querySelectorAll('[data-deleted] button')].find((b) => b.textContent.trim() === 'Restore').click()`);
      ok(await until(`!!document.querySelector('.projects-item')`, 'restored from Recently deleted', 8000), 'project restored from Recently deleted');

      // the storage meter shows the disk, not the origin quota
      ok(await until(`/^Mac disk: .* free of /.test(document.querySelector('.projects-storage').textContent)`, 'disk meter', 8000), 'Projects dialog meter shows the Mac disk');
      const meter = await js(`document.querySelector('.projects-storage').textContent`);
      ok(!/Browser storage|\d+ GB of \d+/.test(meter), `meter does not quote the origin quota (${meter})`);
      await js(`(() => { const d = document.querySelector('dialog.projects-dialog'); d.close(); d.remove(); return 1; })()`);

      // failure: the folder is made unwritable by putting a file where the folder should be
      const failTo = path.join(userData, 'blocked');
      fs.writeFileSync(failTo, 'x');
      await js(`window.desktop.backups.reset()`);
      // default folder: block it by replacing Backups with a file
      fs.mkdirSync(path.join(userData, 'Backups'), { recursive: true });
      for (const f of fs.readdirSync(path.join(userData, 'Backups'))) fs.unlinkSync(path.join(userData, 'Backups', f));
      fs.rmdirSync(path.join(userData, 'Backups'));
      fs.writeFileSync(path.join(userData, 'Backups'), 'not a folder');
      const res = await js(`window.__pvmBackups.now()`);
      ok(res === null, 'a backup into an unusable folder returns null');
      ok(await js(`/Backup failed/.test(document.getElementById('toast').textContent)`), 'a failure toast appears');
      await js(`(__pvm.manager.store.update((d) => { d.band.name = 'Edit works'; }), 1)`);
      ok(await js(`__pvm.manager.workspace().artists.some((a) => a.band.name === 'Edit works')`), 'work is not blocked');
      fs.unlinkSync(path.join(userData, 'Backups'));
      ok(!!(await js(`window.__pvmBackups.now().then((m) => m && m.id)`)), 'works again once the folder is back');

      // closing the window makes a last backup (the app waits for it)
      await js(`window.__pvmBackups.chooseFolder()`);
      await js(`(__pvm.manager.store.update((d) => { d.band.name = 'Last words'; }), 1)`);
      const before = files(dir).length;
      app.once('quit', () => {
        const withLast = files(dir).map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))).some((j) => j.artists.some((a) => a.band.name === 'Last words'));
        ok(withLast, 'closing the window wrote a final backup with the last change');
        log(`${pass} passed, ${fails.length} failed`);
        process.exit(fails.length ? 1 : 0);
      });
      win.close();
      void before;
    } catch (e) {
      ok(false, `exception: ${e && e.stack}`);
      log(`${pass} passed, ${fails.length} failed`);
      process.exit(1);
    }
  })();
};
