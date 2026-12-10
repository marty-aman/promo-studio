// Two small things the Projects dialog shows besides the list: "Last backup 3 min ago" (with a way into Settings:
// Backups) and the "Recently deleted" list (deleted or overwritten projects, kept 30 days, with Restore).
import { h, button, toast } from './dom.js';
import { controller } from './autobackup-ctl.js';
import { openBackups } from './autobackup-ui.js';
import { ago } from './autobackup.js';
import { KEEP_DAYS } from './recentdeleted.js';

/** The "Last backup …" line; fills in when the status is known. Null when the automatic backups are not running. */
export function backupLine() {
  const ctl = controller();
  if (!ctl) return null;
  const text = h('span', { 'data-k': 'projects-backup-status' }, 'Checking backups…');
  const row = h('p', { class: 'projects-backup muted tiny', role: 'status' }, text, button('Backups…', () => openBackups(), { variant: 'sm ghost' }));
  ctl.statusText().then((t) => {
    text.textContent = t;
    row.classList.toggle('warn', /failed/i.test(t));
  });
  return row;
}

/**
 * The Recently deleted fold. adapter.deleted() -> [{ key, name, at, why }] and adapter.restoreDeleted(key) -> Promise<bool>
 * (both missing: nothing is shown). `after()` draws the dialog again.
 */
export function deletedBox(adapter, after) {
  if (!adapter.deleted) return null;
  const list = adapter.deleted();
  if (!list.length) return null;
  return h(
    'details',
    { class: 'projects-deleted', 'data-k': 'recently-deleted' },
    h('summary', {}, `Recently deleted (${list.length})`),
    h('p', { class: 'muted tiny' }, `A deleted or overwritten ${adapter.noun} stays here for ${KEEP_DAYS} days. Restore puts it back in Projects.`),
    h(
      'ul',
      { class: 'deleted-list' },
      list.map((x) =>
        h(
          'li',
          { class: 'deleted-row', 'data-deleted': x.key },
          h('span', {}, h('strong', {}, x.name || 'Untitled'), h('span', { class: 'muted tiny' }, ` ${x.why === 'overwritten' ? 'overwritten' : 'deleted'} ${ago(x.at)}`)),
          button(
            'Restore',
            async () => {
              const ok = await adapter.restoreDeleted(x.key);
              toast(ok ? `Put back “${x.name || 'Untitled'}”.` : 'Could not put it back.', ok ? 'info' : 'error');
              after();
            },
            { variant: 'sm', iconName: 'upload' },
          ),
        ),
      ),
    ),
  );
}
