// Why a video has no waveform. A file whose sound was not read (too big, or the browser could not decode it) is
// not a file without sound: only 'none' may be shown as "no sound" (or lead to anything being left out).
// Pure functions; media.js does the reading and the decoding.

/** 'skipped' (not read: over the size limit), 'failed' (read but not decoded), 'none' (it has no sound track). */
export function waveErrorFor({ tooBig = false, blobMissing = false, error = null, probe = null } = {}) {
  if (tooBig) return 'skipped';
  if (blobMissing) return 'failed';
  // the browser refuses a file with no audio track with an EncodingError; a file that does have a track but
  // could not be decoded (an unusual codec, out of memory) must not be called silent
  if (error && error.name === 'EncodingError' && probe !== true) return 'none';
  return 'failed';
}

/** What the timeline writes on a block whose waveform is not drawn; '' for 'ready', 'pending' and other states. */
export function waveLabel(state) {
  if (state === 'none') return 'no sound';
  if (state === 'skipped') return 'waveform too large';
  if (state === 'failed') return 'waveform unavailable';
  return '';
}

const ascii = (s) => Array.from(s, (c) => c.charCodeAt(0));
function find(bytes, pat, from = 0) {
  const n = bytes.length - pat.length;
  outer: for (let i = from; i <= n; i++) {
    for (let k = 0; k < pat.length; k++) if (bytes[i + k] !== pat[k]) continue outer;
    return i;
  }
  return -1;
}
const SOUN = ascii('soun');
const HDLR = ascii('hdlr');
const MOOV = ascii('moov');
const WEBM_AUDIO = ['A_OPUS', 'A_VORBIS', 'A_AAC', 'A_FLAC', 'A_MPEG', 'A_PCM', 'A_AC3', 'A_EAC3'].map(ascii);

/**
 * Whether a video file has a sound track, read from the start and the end of the file (where MP4/MOV keep their
 * track list, and WebM its codec ids). true / false when sure, null when the bytes don't say.
 * shortcut: MP4 with the track list in the middle of the file, and other containers, answer null; widen when seen.
 */
export function hasAudioTrack(head, tail = new Uint8Array(0)) {
  const isMp4 = head.length > 8 && find(head.subarray(0, 12), ascii('ftyp')) === 4;
  if (isMp4) {
    let sawMoov = false;
    for (const part of [head, tail]) {
      if (find(part, MOOV) >= 0) sawMoov = true;
      for (let at = find(part, SOUN); at >= 0; at = find(part, SOUN, at + 1)) {
        if (at >= 12 && find(part.subarray(at - 12, at), HDLR) === 0) return true;
      }
    }
    return sawMoov ? false : null;
  }
  const isWebm = head.length > 4 && head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3;
  if (isWebm) {
    if (WEBM_AUDIO.some((p) => find(head, p) >= 0)) return true;
    return find(head, ascii('V_')) >= 0 ? false : null; // the track list is up front; a video track listed and no audio one
  }
  return null;
}
