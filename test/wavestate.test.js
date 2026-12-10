import test from 'node:test';
import assert from 'node:assert/strict';
import { waveErrorFor, waveLabel, hasAudioTrack } from '../js/wavestate.js';

const enc = (s) => Array.from(s, (c) => c.charCodeAt(0));
const mp4 = (hasSound) => {
  const b = [0, 0, 0, 24, ...enc('ftyp'), ...enc('isom'), 0, 0, 2, 0, ...enc('isom'), ...enc('iso2')];
  b.push(0, 0, 0, 40, ...enc('moov'), 0, 0, 0, 0, 0, 0, 0, 0);
  b.push(0, 0, 0, 33, ...enc('hdlr'), 0, 0, 0, 0, 0, 0, 0, 0, ...enc('vide'));
  if (hasSound) b.push(0, 0, 0, 33, ...enc('hdlr'), 0, 0, 0, 0, 0, 0, 0, 0, ...enc('soun'));
  return new Uint8Array(b);
};

test('a file over the size limit is skipped, not silent', () => {
  assert.equal(waveErrorFor({ tooBig: true }), 'skipped');
  assert.equal(waveErrorFor({ tooBig: true, blobMissing: true }), 'skipped');
});
test('a file that could not be read at all failed', () => {
  assert.equal(waveErrorFor({ blobMissing: true }), 'failed');
});
test('decode errors: only a file with no sound track is "none"', () => {
  const enc = { name: 'EncodingError' };
  assert.equal(waveErrorFor({ error: enc, probe: false }), 'none');
  assert.equal(waveErrorFor({ error: enc, probe: null }), 'none'); // old behaviour for a format we can't read
  assert.equal(waveErrorFor({ error: enc, probe: true }), 'failed'); // has a track the browser can't decode (AC-3...)
  assert.equal(waveErrorFor({ error: new RangeError('Array buffer allocation failed'), probe: false }), 'failed');
  assert.equal(waveErrorFor({ error: null }), 'failed');
});
test('labels', () => {
  assert.equal(waveLabel('none'), 'no sound');
  assert.equal(waveLabel('skipped'), 'waveform too large');
  assert.equal(waveLabel('failed'), 'waveform unavailable');
  for (const s of ['ready', 'pending', null, undefined]) assert.equal(waveLabel(s), '');
});
test('the sound track probe', () => {
  assert.equal(hasAudioTrack(mp4(true)), true);
  assert.equal(hasAudioTrack(mp4(false)), false);
  assert.equal(hasAudioTrack(mp4(false).subarray(0, 28)), null); // no track list in what was read
  assert.equal(hasAudioTrack(mp4(false).subarray(0, 28), mp4(true).subarray(28)), true); // track list at the end
  assert.equal(hasAudioTrack(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13])), null);
  const webm = (codec) => new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, ...enc('xxxx V_VP9 xx'), ...enc(codec)]);
  assert.equal(hasAudioTrack(webm('A_OPUS')), true);
  assert.equal(hasAudioTrack(webm('')), false);
});
