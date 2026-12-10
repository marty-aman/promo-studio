import test from 'node:test';
import assert from 'node:assert/strict';
import { meterFor } from '../js/storagemeter.js';
import { linkDecision } from '../js/desktop.js';

test('storage meter: the Mac app shows the disk and never warns on the browser quota; a browser names its own limit', () => {
  const GB = 1073741824;
  const mac = meterFor({ usage: 49 * GB, quota: 50 * GB, disk: { free: 400 * GB, total: 1000 * GB } });
  assert.equal(mac.source, 'disk');
  assert.match(mac.text, /400 GB free of 1000 GB/);
  assert.equal(mac.warn, false, 'origin quota at 98 % does not warn when the disk has room');
  assert.doesNotMatch(mac.text, /50 GB/);
  assert.match(mac.note, /nearly full: link big files/, 'copied files near the quota are explained, not a warning');
  assert.equal(meterFor({ usage: 1, quota: 50 * GB, disk: { free: 1 * GB, total: 500 * GB } }).warn, true, 'a nearly full disk does warn');
  const web = meterFor({ usage: 1 * GB, quota: 50 * GB });
  assert.equal(web.source, 'browser');
  assert.match(web.note, /browser’s limit, not Promo Studio’s/);
  assert.match(web.text, /50\.0 GB/);
  assert.equal(meterFor({ usage: null, quota: null }).pct, null);
});

test('link choice "all" links every video from the Mac app and nothing in a browser', () => {
  assert.equal(linkDecision({ kind: 'video', size: 5, onDisk: true, choice: 'all', desktopApp: true }), 'link');
  assert.equal(linkDecision({ kind: 'video', size: 5, onDisk: true, choice: 'all', desktopApp: false }), 'copy');
  assert.equal(linkDecision({ kind: 'video', size: 5, onDisk: false, choice: 'all', desktopApp: true }), 'copy');
});
