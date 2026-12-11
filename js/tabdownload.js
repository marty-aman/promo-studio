// Download a Tab Studio tab as a file (.gp or .mid), or a Guitar Pro / MIDI file from the media library as it was
// stored. Nothing here touches the media library or the tab's "not saved" state. In the Mac app a download goes
// through the same Save dialog as every other download (dom.js download(), an <a download>).
import { gpFile, midiFile } from './tabfile.js';
import { media } from './media.js';
import { download, toast } from './dom.js';

/** Hand the person the file (the browser's download, or the Mac app's Save dialog). */
export async function downloadTab(kind, model, opts = {}) {
  try {
    const f = kind === 'gp' ? await gpFile(model, opts) : midiFile(model);
    download(new Blob([f.bytes], { type: kind === 'gp' ? 'application/octet-stream' : 'audio/midi' }), f.name);
    toast(`Downloaded “${f.name}”.`, 'info', 3500);
    return f;
  } catch (e) {
    toast(e.message || 'Could not make the file.', 'error', 6000);
    return null;
  }
}

/** A Guitar Pro or MIDI file from the media library, byte for byte under its own name. */
export async function downloadMedia(rec) {
  const blob = rec && (await media.blob(rec.id));
  if (!blob) return toast(`“${rec ? rec.name : 'The file'}” isn’t available here. Use Replace missing files first.`, 'error', 6000);
  download(blob, rec.name);
  toast(`Downloaded “${rec.name}”.`, 'info', 3500);
}
