// What the storage meter says, and about which number. Two different limits exist:
//  - the web build: the browser decides how much one site may keep (navigator.storage.estimate().quota). It is a
//    share of the free disk that the browser picks (Chrome: up to about 60 %), it is not an app rule, and a page
//    cannot raise it. The meter names it as the browser's.
//  - the Mac app: files over 200 MB are linked where they are and take nothing from that quota; the meter shows the
//    real disk (free and total) and only mentions the browser quota when copied files have used most of it.
import { storageLevel } from './projectlib.js';

const gb = (n) => (n >= 1073741824 ? `${(n / 1073741824).toFixed(n >= 1.07e10 ? 0 : 1)} GB` : `${Math.max(0, Math.round(n / 1048576))} MB`);

/**
 * { pct, free, warn, text, note, source: 'disk' | 'browser' }.
 * `disk`: { free, total } from the Mac app (null in a browser or when the Mac did not say).
 */
export function meterFor({ usage, quota, disk = null }) {
  const web = storageLevel(usage, quota);
  if (disk && Number.isFinite(disk.free) && Number.isFinite(disk.total) && disk.total > 0) {
    const free = disk.free;
    const warn = free < 2 * 1073741824 || free / disk.total < 0.03;
    const copiedFull = web.pct != null && web.pct >= 0.8;
    return {
      pct: Math.min(1, Math.max(0, 1 - free / disk.total)),
      free,
      warn,
      source: 'disk',
      text: `Mac disk: ${gb(free)} free of ${gb(disk.total)}${warn ? '. Almost full: free some space.' : ''}`,
      note: `Videos over 200 MB are linked where they are and use none of the browser’s storage. ${usage != null ? `Files copied into Promo Studio take ${gb(usage)}` : 'Copied files'}${quota ? ` of the ${gb(quota)} the app’s own storage may hold` : ''}.${copiedFull ? ' That share is nearly full: link big files instead of copying them (Big videos, below).' : ''}`,
    };
  }
  return {
    ...web,
    source: 'browser',
    note: quota
      ? `${gb(quota)} is how much this browser lets this site keep. It is the browser’s limit, not Promo Studio’s, and a website cannot raise it. It grows when the disk has more free space. Backups and keeping a copy of big footage on disk help; the Mac app links big videos so they use none of it.`
      : 'The browser does not say how much room this site may use.',
  };
}
