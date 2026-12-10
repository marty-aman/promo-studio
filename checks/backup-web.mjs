// Browser check for automatic backups (web build) in headless Firefox: node checks/backup-web.mjs [--quick]
// Runs at 1440 and 390 px: enable backups, change a project, a backup appears (real timer on the 1440 run),
// delete a project then restore it from Recently deleted, restore a backup and confirm the state, a failing
// store toasts without blocking, the Projects dialog says "Last backup", and the storage meter names the browser's limit.
import { spawn } from 'node:child_process';
import { launchFirefox } from './bidi.mjs';

const quick = process.argv.includes('--quick');
const PORT = 8791;
const server = spawn('node', ['server.js'], { env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
let pass = 0;
const fails = [];
const ok = (cond, msg) => (cond ? (pass++, console.log(`  ok  ${msg}`)) : (fails.push(msg), console.log(`  FAIL ${msg}`)));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function run(width, height, label) {
  console.log(`\n== ${label} ${width}x${height}`);
  const b = await launchFirefox({ width, height });
  const q = (e) => b.eval(e);
  const until = async (expr, what, ms = 20000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      try {
        if (await q(expr)) return true;
      } catch {
        /* page busy */
      }
      await wait(250);
    }
    ok(false, `timeout: ${what}`);
    return false;
  };
  const click = (sel, text) =>
    q(`(() => { const els = [...document.querySelectorAll(${JSON.stringify(sel)})]; const el = ${text ? `els.find((e) => e.textContent.trim().startsWith(${JSON.stringify(text)}) || e.getAttribute('aria-label') === ${JSON.stringify(text)} || e.title === ${JSON.stringify(text)})` : 'els[0]'}; if (!el) return false; el.click(); return true; })()`);
  const list = `window.__pvmBackups.engine.list()`;
  const band = (name) => `__pvm.manager.workspace().artists.some((a) => a.band.name === ${JSON.stringify(name)})`;
  try {
    await b.navigate(`http://127.0.0.1:${PORT}/#manager`);
    await until(`document.body.classList.contains('ready')`, 'app ready', 60000);
    ok(await q(`!!window.__pvmBackups`), 'the backups controller is running');
    ok((await q(`window.__pvmBackups.prefs.on`)) === true, 'on by default');
    ok((await q(`window.__pvmBackups.folder.desktop`)) === false, 'web build (not the Mac app)');

    await q(`(localStorage.setItem('pvm.settings.v1', JSON.stringify({ autoLyrics: false, youtubeKey: 'AIzaSECRET1', spotifySecret: 'SHHH2', lastfmKey: 'K3' })), 1)`);
    // Settings: Backups
    ok(await click('.mgr-tools button', 'Backups'), 'Manager has a Backups button');
    await until(`!!document.querySelector('dialog.backups-dialog[open]')`, 'dialog opens');
    await until(`!!document.querySelector('[data-k=backup-status]')`, 'dialog rendered');
    ok(await q(`document.querySelector('[data-k=backup-status]').textContent.length > 0`), 'status line shown');
    await click('dialog.backups-dialog button', 'Back up now');
    await until(`document.querySelectorAll('.backups-row').length >= 1`, 'a backup row appears after Back up now');
    const row = await q(`document.querySelector('.backups-row').textContent`);
    ok(/artist/.test(row) && /settings/.test(row), `row says what it holds (${row.slice(0, 90)})`);
    ok(/Back up now/.test(row), 'row says why');
    ok(await q(`/Last backup (just now|\\d+ min ago)/.test(document.querySelector('[data-k=backup-status]').textContent)`), 'Last backup line in the dialog');
    ok(await q(`(() => { const d = document.querySelector('dialog.backups-dialog'); return d.scrollWidth <= d.clientWidth + 1; })()`), 'dialog has no horizontal overflow');
    await b.screenshot(`/tmp/ab1-web-${width}-dialog.png`);
    await q(`(() => { const s = document.querySelector('[data-k=backup-interval]'); s.value = '1'; s.dispatchEvent(new Event('change', { bubbles: true })); const k = document.querySelector('[data-k=backup-keep]'); k.value = '5'; k.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    ok((await q(`JSON.stringify([window.__pvmBackups.prefs.intervalMin, window.__pvmBackups.prefs.keep])`)) === '[1,5]', 'interval 1 min and keep 5 saved');
    ok(await q(`JSON.parse(localStorage.getItem('pvm.autobackup.v1')).keep === 5`), 'saved in the browser');
    await q(`(() => { const d = document.querySelector('dialog.backups-dialog'); d.close(); d.remove(); return 1; })()`);

    // a project change: save the open edit to Projects under a name
    await q(`(__pvm.store.update((d) => { d.name = 'Check A'; }), 1)`);
    await q(`(__pvm.ui.openProjects(), 1)`);
    await until(`!!document.querySelector('dialog.projects-dialog[open]')`, 'projects dialog');
    ok(await q(`!!document.querySelector('[data-k=projects-backup-status]')`), 'Projects dialog has the Last backup line');
    await until(`/Last backup/.test(document.querySelector('[data-k=projects-backup-status]').textContent)`, 'status text filled');
    ok(await until(`/Browser storage: .*browser’s, not Promo Studio’s/.test(document.querySelector('.projects-storage').textContent)`, 'meter names the browser limit', 8000), 'storage meter says the limit is the browser’s');
    await click('dialog.projects-dialog button', 'Save to Projects');
    await until(`!!document.querySelector('dialog.ask-dialog input')`, 'name box');
    await q(`(() => { const i = document.querySelector('dialog.ask-dialog input'); i.value = 'Check A'; i.form.requestSubmit(); return 1; })()`);
    await until(`!!document.querySelector('.projects-item')`, 'project listed');
    ok(await q(`document.querySelectorAll('.projects-item').length === 1`), 'one project saved');

    // the manager changes too; the timer makes a backup that holds both (real timer: up to about 100 s)
    await q(`(__pvm.manager.store.update((d) => { d.band.name = 'Band Before'; }), 1)`);
    const n0 = await q(`${list}.then((l) => l.length)`);
    if (!quick && width === 1440) ok(await until(`${list}.then((l) => l.some((e) => e.reason === 'timer' && e.holds.projects >= 1))`, 'the timer made a backup holding the project', 130000), 'the timer made a backup with the project in it');
    else await q(`window.__pvmBackups.now().then(() => 1)`);
    const n1 = await q(`${list}.then((l) => l.length)`);
    ok(n1 > n0, `a backup appeared after the change (${n0} -> ${n1})`);
    const last = await q(`${list}.then(async (l) => JSON.parse(await window.__pvmBackups.engine.get(l[0].id)))`);
    ok(last.projects && last.projects.video.length === 1 && last.projects.video[0].name === 'Check A', 'the backup holds the Projects library');
    ok(last.settings && last.settings.autoLyrics === false, 'the backup holds the settings');
    ok(!/AIzaSECRET1|SHHH2|"K3"|youtubeKey|spotifySecret/.test(JSON.stringify(last)), 'and no API key or secret anywhere in it');
    ok(last.artists.some((a) => a.band && a.band.name === 'Band Before'), 'and the manager data');

    // delete the project, then restore it from Recently deleted
    ok(await click('.projects-item button', 'Delete Check A'), 'delete button');
    await until(`!document.querySelector('.projects-item')`, 'project gone from the list');
    ok(await q(`/Recently deleted \\(1\\)/.test(document.querySelector('[data-k=recently-deleted] summary').textContent)`), 'Recently deleted (1)');
    ok(await q(`${list}.then((l) => l.some((e) => e.reason === 'before-delete'))`), 'a backup was kept before the delete');
    await q(`(document.querySelector('[data-k=recently-deleted]').open = true, 1)`);
    ok(await click('[data-deleted] button', 'Restore'), 'Restore in Recently deleted');
    await until(`!!document.querySelector('.projects-item')`, 'project back');
    ok(await q(`document.querySelector('.projects-item strong').textContent.includes('Check A')`), 'the project is back with its name');
    await b.screenshot(`/tmp/ab1-web-${width}-projects.png`);
    await q(`(() => { const d = document.querySelector('dialog.projects-dialog'); d.close(); d.remove(); return 1; })()`);

    // restore a backup: change the band name, restore the older backup; the state returns and a safety backup exists
    await q(`(__pvm.manager.store.update((d) => { d.band.name = 'Band After'; }), 1)`);
    ok(await q(band('Band After')), 'changed after the backup');
    await click('.mgr-tools button', 'Backups');
    await until(`!!document.querySelector('dialog.backups-dialog[open]')`, 'dialog reopens');
    await until(`document.querySelectorAll('.backups-row').length >= 2`, 'rows');
    const id = await q(`${list}.then(async (l) => { for (const e of l) { if (e.reason !== 'before-delete' && JSON.parse(await window.__pvmBackups.engine.get(e.id)).artists.some((a) => a.band.name === 'Band Before')) return e.id; } return null; })`);
    ok(!!id, 'found the backup that has Band Before');
    ok(await q(`(() => { const r = document.querySelector('[data-backup=${JSON.stringify(id)}]'); const b = r && [...r.querySelectorAll('button')].find((x) => x.textContent.trim() === 'Restore'); if (!b) return false; b.click(); return true; })()`), 'clicked Restore (the driver accepts the confirm)');
    await until(band('Band Before'), 'state restored');
    ok(await q(`!(${band('Band After')})`), 'the later change is gone after the restore');
    await until(`${list}.then((l) => l.some((e) => e.reason === 'before-restore'))`, 'safety backup');
    ok(await q(`${list}.then(async (l) => { const s = l.find((e) => e.reason === 'before-restore'); return JSON.parse(await window.__pvmBackups.engine.get(s.id)).artists.some((a) => a.band.name === 'Band After'); })`), 'the safety backup holds what was there before the restore');
    ok(await q(`!!document.querySelector('.mgr-undo') && !document.querySelector('.mgr-undo').hidden`), 'the Manager offers Undo restore too');

    // a failing store: a toast, no throw, work goes on
    await q(`(() => { window.__realPut = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = function () { throw new DOMException('full', 'QuotaExceededError'); }; return 1; })()`);
    ok((await q(`window.__pvmBackups.now()`)) === null, 'Back up now returns null when storage is full');
    ok(await q(`/Backup failed: the disk or the browser storage is full/.test(document.getElementById('toast').textContent)`), 'a failure toast says why');
    await q(`(__pvm.manager.store.update((d) => { d.band.name = 'Still works'; }), 1)`);
    ok(await q(band('Still works')), 'work is not blocked by the failure');
    await q(`(IDBObjectStore.prototype.put = window.__realPut, 1)`);
    ok(!!(await q(`window.__pvmBackups.now().then((m) => m && m.id)`)), 'backups work again after the failure');
    await b.screenshot(`/tmp/ab1-web-${width}-final.png`);
  } catch (e) {
    ok(false, `exception: ${e.message}`);
  } finally {
    b.close();
  }
}

try {
  await wait(1500);
  await run(1440, 900, 'desktop width');
  await run(390, 844, 'phone width');
} finally {
  server.kill();
}
console.log(`\n${pass} passed, ${fails.length} failed`);
if (fails.length) console.log(fails.map((f) => ` - ${f}`).join('\n'));
process.exit(fails.length ? 1 : 0);
