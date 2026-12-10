// The editor side of linked audio layers (linkedaudio.js): the setting, the add step, and the inspector notes and
// buttons (Unlink, "Split sound to its own layer"). Kept out of panels.js so that file takes only one-line hooks.
import { h, button, toast, section } from './dom.js';
import { loadSettings, saveSettings, findClip } from './state.js';
import { media } from './media.js';
import { linkClipAudio, wantsLinkedAudio, unlinkClip, unlinkBlock, blockOf, findLinkedClip } from './linkedaudio.js';

/** "Add each video's sound as its own audio layer" (on unless turned off in the Audio tab). */
export const linkAudioOn = () => loadSettings().linkAudio !== false;

/** Inside the store.update that adds a clip: give it its sound layer when the setting, the project and the file allow it. */
export function linkNewClip(d, rec, clipId) {
  if (wantsLinkedAudio(d, rec, linkAudioOn())) linkClipAudio(d, clipId);
}

/** The Audio tab's switch. */
export function linkAudioToggle() {
  const box = h('input', { type: 'checkbox', 'data-k': 'link-audio' });
  box.checked = linkAudioOn();
  box.addEventListener('change', () => {
    const s = loadSettings();
    s.linkAudio = box.checked;
    saveSettings(s);
  });
  return h('label', { class: 'toggle', title: 'A new video clip gets a second row under it with its sound and waveform. Off while the edit has a song.' }, box, h('span', {}, 'Add each video’s sound as its own audio layer'));
}

/** Clip inspector: the "Clip sound" section. `volume` is the existing volume slider. */
export function clipSoundSection({ store, ui, sel, volume }) {
  const p = store.get();
  const clip = findClip(p, sel.id).clip;
  const block = blockOf(p, clip);
  if (block) {
    return section(
      'Clip sound',
      h('p', { class: 'muted small' }, 'This clip’s sound is on its own audio layer under it. It moves and trims with the clip. Change its volume, fades and mute on that layer.'),
      h('div', { class: 'row wrap' },
        button('Select the sound', () => ui.select({ type: 'audio', id: block.id }), { iconName: 'music', variant: 'sm' }),
        button('Unlink', () => (store.update((d) => unlinkClip(d, sel.id)), toast('Unlinked: the sound stays where it is and no longer follows this clip.')), { iconName: 'unlock', variant: 'sm', title: 'Move or trim the sound and the clip separately' }),
      ),
    );
  }
  const rec = media.get(clip.mediaId);
  const none = rec && (rec.noAudio || rec.waveError === 'none');
  return section(
    'Clip sound',
    volume,
    none ? h('p', { class: 'muted small' }, 'This video has no sound.') : button('Split sound to its own layer', () => splitSound(store, sel.id), { iconName: 'music', variant: 'sm', title: 'Make the sound its own audio layer under the clip (volume 1 when the clip is muted). The clip is then muted so nothing plays twice.' }),
  );
}

/** Give an existing clip its sound as a linked audio layer. */
export function splitSound(store, clipId) {
  let made = null;
  store.update((d) => {
    made = linkClipAudio(d, clipId);
  });
  toast(made ? 'The sound is now its own audio layer under the clip.' : 'This clip already has its sound on a layer.');
  return made;
}

/** Audio inspector: a note for a linked block with an Unlink button; null for an ordinary block. */
export function linkedBlockNote({ store, a }) {
  const p = store.get();
  if (!a.linkId || !findLinkedClip(p, a.linkId)) return null;
  return h('div', { class: 'linked-note' },
    h('p', { class: 'muted small' }, 'Linked to its clip: it moves and trims with the clip. Dragging or trimming this block, or changing its timing here, cuts it loose so you can start the sound early or late (a J or L cut).'),
    button('Unlink', () => (store.update((d) => unlinkBlock(d, d.audioTracks.find((x) => x.id === a.id))), toast('Unlinked.')), { iconName: 'unlock', variant: 'sm' }),
  );
}

/** For a timing edit of a linked block in the inspector: cut it loose first. */
export function unlinkFor(d, a) {
  if (a && a.linkId) unlinkBlock(d, a);
}
