// Settings: Backups. One dialog for the automatic backups: on/off, how often, how many to keep, the folder, "Back up
// now", the list of copies (restore, download) and, on the web, a banner that offers a download after big changes.
import { h, icon, button, toast, download } from './dom.js';
import { guardDialog } from './closeable.js';
import { fmtBytes } from './medialight.js';
import { controller, canPickFolder } from './autobackup-ctl.js';
import { INTERVALS, KEEP_CHOICES, REASONS, describeHolds, ago } from './autobackup.js';

const when = (t) => new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const tagged = (el, k) => (el.setAttribute('data-k', k), el);
const every = (m) => (m === 1 ? 'every minute' : m < 60 ? `every ${m} minutes` : 'every hour');

/** Open the dialog. Does nothing when the backups are not running (the web build before the app has started). */
export function openBackups() {
  const ctl = controller();
  if (!ctl) return null;
  document.querySelectorAll('dialog.backups-dialog').forEach((d) => d.remove());
  const dlg = h('dialog', { class: 'projects-dialog backups-dialog', 'aria-label': 'Backups' });
  const body = h('div', { class: 'projects-body backups-body' });
  const close = () => (dlg.close(), dlg.remove());
  const requestClose = guardDialog(dlg, close);
  dlg.append(h('div', { class: 'projects-head' }, h('h2', {}, icon('download', 18), ' Settings: Backups')), body); // guardDialog adds the close (x) button
  document.body.append(dlg);
  dlg.showModal();

  let busy = false;
  const guarded = (fn) => async () => {
    if (busy) return;
    busy = true;
    try {
      await fn();
    } catch (e) {
      if (!(e && e.name === 'AbortError')) toast(`Backups: ${(e && e.message) || e}`, 'error', 6000);
    }
    busy = false;
    render();
  };

  async function render() {
    const p = ctl.prefs;
    const list = await ctl.engine.list().catch(() => []);
    const info = await ctl.info();
    const f = ctl.folder;
    const status = await ctl.statusText();
    const big = await ctl.bigChange();

    const onBox = h('input', { type: 'checkbox', checked: p.on, 'data-k': 'backup-on', onchange: (e) => ctl.setPrefs({ on: e.target.checked }) });
    const interval = h('select', { 'aria-label': 'How often', 'data-k': 'backup-interval', onchange: (e) => ctl.setPrefs({ intervalMin: +e.target.value }) }, INTERVALS.map((m) => h('option', { value: m, selected: m === p.intervalMin }, every(m))));
    const keep = h('select', { 'aria-label': 'How many to keep', 'data-k': 'backup-keep', onchange: (e) => ctl.setPrefs({ keep: +e.target.value }) }, KEEP_CHOICES.map((n) => h('option', { value: n, selected: n === p.keep }, `the last ${n}`)));

    let where;
    if (f.desktop) {
      where = h(
        'div',
        { class: 'backups-where' },
        h('p', { class: 'small' }, h('strong', {}, 'Folder: '), h('span', { 'data-k': 'backup-dir' }, info ? info.dir : '…'), info && info.free != null ? h('span', { class: 'muted' }, ` · ${fmtBytes(info.free)} free of ${fmtBytes(info.total)}`) : null),
        h(
          'div',
          { class: 'row' },
          button('Change folder…', guarded(() => ctl.chooseFolder()), { variant: 'sm' }),
          info && !info.isDefault ? button('Use the default folder', guarded(() => ctl.resetFolder()), { variant: 'sm ghost' }) : null,
          button('Open folder', guarded(() => ctl.reveal()), { variant: 'sm ghost' }),
        ),
      );
    } else if (f.supported) {
      where = h(
        'div',
        { class: 'backups-where' },
        h('p', { class: 'small' }, h('strong', {}, 'Copies in this browser'), f.handle ? [' and in the folder ', h('strong', { 'data-k': 'backup-dir' }, f.name)] : ' (small, kept with your projects). Pick a folder to keep them on disk too.'),
        h('div', { class: 'row' }, f.needsPermission ? button(`Allow “${f.name}” again`, guarded(() => ctl.allowFolder()), { variant: 'sm primary' }) : null, button(f.handle ? 'Change folder…' : 'Back up to a folder…', guarded(() => ctl.chooseFolder()), { variant: 'sm' }), f.handle ? button('Stop using the folder', guarded(() => ctl.resetFolder()), { variant: 'sm ghost' }) : null),
      );
    } else {
      where = h('p', { class: 'small muted' }, 'This browser cannot write to a folder, so the copies stay in its own storage (small). Download a backup file now and then; Chrome and Edge can also back up to a folder.');
    }

    const rows = list.map((e) =>
      h(
        'li',
        { class: 'backups-row', 'data-backup': e.id },
        h('span', { class: 'backups-when' }, h('strong', {}, when(e.at)), h('span', { class: 'muted tiny' }, ` ${ago(e.at)} · ${REASONS[e.reason] || e.reason}`)),
        h('span', { class: 'muted tiny backups-holds' }, `${fmtBytes(e.bytes)} · ${describeHolds(e.holds || {})}`),
        h(
          'span',
          { class: 'row backups-btns' },
          button(
            'Restore',
            guarded(async () => {
              if (!confirm(`Restore the backup from ${when(e.at)}?\n\nYour manager data is replaced by it. Saved projects in it are added next to yours. A backup of what is here now is made first, so you can come back.`)) return;
              const r = await ctl.restore(e.id);
              if (r.ok) toast('Backup restored. What you had before is in the list as “Before a restore”.', 'info', 6000);
              else toast(r.error, 'error', 8000);
            }),
            { variant: 'sm', iconName: 'upload' },
          ),
          button(
            'Download',
            guarded(async () => {
              download(new Blob([await ctl.engine.get(e.id)], { type: 'application/json' }), `promo-studio-${e.id}`);
            }),
            { variant: 'sm ghost', iconName: 'download' },
          ),
        ),
      ),
    );

    body.replaceChildren(
      ...[
        h('p', { class: 'backups-status', role: 'status', 'data-k': 'backup-status' }, status),
        big ? h('div', { class: 'backups-banner', role: 'note', 'data-k': 'backup-banner' }, icon('download', 16), h('span', {}, 'You have changed a lot since the last backup file you downloaded. The copies in this browser are lost if the browser clears its data, so download one now.'), button('Download a backup file', guarded(() => downloadNow()), { variant: 'sm primary' })) : null,
        h('label', { class: 'toggle' }, onBox, h('span', {}, 'Back up automatically')),
        h('div', { class: 'row backups-opts' }, h('label', {}, 'Back up ', interval), h('label', {}, 'Keep ', keep, ' and one a day for 14 days')),
        where,
        h('div', { class: 'row' }, tagged(button('Back up now', guarded(async () => (await ctl.now()) && toast('Backed up.')), { iconName: 'download', variant: 'primary' }), 'backup-now'), canPickFolder() || f.desktop ? null : button('Download a backup file', guarded(() => downloadNow()), { variant: 'sm', iconName: 'download' })),
        h('p', { class: 'muted tiny' }, 'A backup holds your Manager data, your Projects (saved edits and designs) and your settings. It leaves out API keys and the media files themselves: those stay where they are, and a backup names them so they can be found again.'),
        h('h3', { class: 'storage-h' }, `Backups (${list.length})`),
        list.length ? h('ul', { class: 'backups-list' }, rows) : h('p', { class: 'muted small' }, 'No backups yet.'),
      ].filter(Boolean),
    );
  }

  async function downloadNow() {
    const m = await ctl.now();
    if (!m) return;
    download(new Blob([await ctl.engine.get(m.id)], { type: 'application/json' }), `promo-studio-${m.id}`);
    try {
      const k = 'pvm.manager.backupInfo.v1';
      localStorage.setItem(k, JSON.stringify({ ...(JSON.parse(localStorage.getItem(k)) || {}), lastBackupAt: Date.now() }));
    } catch {
      /* storage full: the banner may show again */
    }
  }

  render();
  return { dialog: dlg, refresh: render };
}
