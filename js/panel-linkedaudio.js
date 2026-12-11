// The editor side of linked audio layers (linkedaudio.js): the setting, the add step, and the inspector notes and
// buttons (Unlink, "Split sound to its own layer"). Kept out of panels.js so that file takes only one-line hooks.
import { h, button, toast, section } from './dom.js';
import { loadSettings, saveSettings, findClip } from './state.js';
import { media } from './media.js';
import { linkClipAudio, wantsLinkedAudio, blockOf, findLinkedClip, desyncBlock, resyncBlock, offsetWords, clipsLackingSound, linkAllClips } from './linkedaudio.js';

/** "Add each video's sound as its own audio layer" (on unless turned off in the Audio tab). */
export const linkAudioOn = () => loadSettings().linkAudio !== false;

/** Inside the store.update that adds a clip: give it its sound layer when the setting, the project and the file allow it. */
export function linkNewClip(d, rec, clipId) {
  if (wantsLinkedAudio(d, rec, linkAudioOn(), d.linkAudioSong !== false)) {
    const made = linkClipAudio(d, clipId);
    if (made) revealId = made.id;
  }
}

let revealId = null;
/** The block just made by linkNewClip, once: the timeline scrolls its row into view (a short timeline hides new rows). */
export const takeReveal = () => {
  const id = revealId;
  revealId = null;
  return id;
};

/** Clips with sound that have no audio layer yet (silent files, clips already linked and clips whose file is gone are not counted). */
export const soundLayerGaps = (p) => clipsLackingSound(p, (id) => media.get(id));

/** "Add sound layers for all clips": every video clip with sound and no layer gets one, in one undo step. Returns how many. */
export function addSoundLayers(store) {
  let n = 0;
  store.update((d) => {
    n = linkAllClips(d, (id) => media.get(id));
  });
  toast(n ? `Added ${n} sound layer${n === 1 ? '' : 's'}.` : 'Every clip with sound already has its sound layer.');
  return n;
}

/** The inspector button for the above, or null when no clip lacks one. */
export function addAllSoundButton(store) {
  const n = soundLayerGaps(store.get()).length;
  return n ? button('Add sound layers for all clips', () => addSoundLayers(store), { iconName: 'music', variant: 'sm', title: `Give the ${n} clip${n === 1 ? '' : 's'} with sound that ${n === 1 ? 'has' : 'have'} no sound layer one, as Split sound does for a single clip. Silent videos get none.` }) : null;
}

/** The Audio tab's switch. */
export function linkAudioToggle(store) {
  const make = (k, label, title, checked, set) => {
    const box = h('input', { type: 'checkbox', 'data-k': k });
    box.checked = checked;
    box.addEventListener('change', () => set(box.checked));
    return h('label', { class: 'toggle', title }, box, h('span', {}, label));
  };
  return h('div', {},
    make('link-audio', 'Add each video’s sound as its own audio layer', 'A new video clip gets a second row under it with its sound and waveform. Videos with no sound get none.', linkAudioOn(), (on) => {
      const s = loadSettings();
      s.linkAudio = on;
      saveSettings(s);
    }),
    make('link-audio-song', 'Also when the edit has a song', 'On: a new video’s sound is added next to the song, on its own layer you can mute. Off: with a song a new video stays silent. This is per project; projects saved before this have it on when you add a video (their clips are not changed).', store.get().linkAudioSong !== false, (on) => store.update((d) => { d.linkAudioSong = on; })),
  );
}

/** Clip inspector: the "Clip sound" section. `volume` is the existing volume slider. */
export function clipSoundSection({ store, ui, sel, volume }) {
  const p = store.get();
  const clip = findClip(p, sel.id).clip;
  const block = blockOf(p, clip);
  if (block) {
    return section(
      'Clip sound',
      h('p', { class: 'muted small', 'data-k': 'link-state' }, block.desync
        ? 'Desynced: this clip’s sound is on its own audio layer and moves and trims on its own. Re-sync snaps it back to the video.'
        : 'Linked: this clip’s sound is on its own audio layer under it and moves, trims and splits with the clip. Change its volume, fades and mute on that layer.'),
      h('div', { class: 'row wrap' },
        button('Select the sound', () => ui.select({ type: 'audio', id: block.id }), { iconName: 'music', variant: 'sm' }),
        desyncButton(store, { clipId: sel.id }),
        addAllSoundButton(store),
      ),
    );
  }
  const rec = media.get(clip.mediaId);
  const none = rec && (rec.noAudio || rec.waveError === 'none');
  return section(
    'Clip sound',
    volume,
    none ? h('p', { class: 'muted small' }, 'This video has no sound.') : button('Split sound to its own layer', () => splitSound(store, sel.id), { iconName: 'music', variant: 'sm', title: 'Make the sound its own audio layer under the clip (volume 1 when the clip is muted). The clip is then muted so nothing plays twice.' }),
    addAllSoundButton(store),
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
  return h('div', { class: 'linked-note', 'data-k': 'link-state' },
    h('p', { class: 'muted small' }, a.desync
      ? 'Desynced: this sound moves and trims on its own. Re-sync snaps it back to its clip’s start, trim and speed.'
      : SYNCED_HINT),
    desyncButton(store, { blockId: a.id }),
  );
}

/** Why a synced sound does not move or trim on its own (shown instead of a silent refusal). */
export const SYNCED_HINT = 'This sound is linked to its clip: move or trim the clip and it follows. Choose Desync audio to move or trim the sound on its own.';

/**
 * Desync or re-sync the sound of a block (blockId) or of a clip (clipId): one undo step each. Desync lets the
 * sound move and trim alone; Re-sync snaps it back to its clip and says what it undid.
 */
export function toggleDesync(store, { blockId = null, clipId = null }) {
  const p = store.get();
  const clip = clipId ? findClip(p, clipId).clip : null;
  const a = blockId ? p.audioTracks.find((x) => x.id === blockId) : blockOf(p, clip);
  if (!a || !a.linkId || !findLinkedClip(p, a.linkId)) return false;
  if (!a.desync) {
    store.update((d) => desyncBlock(d, d.audioTracks.find((x) => x.id === a.id)));
    toast('Audio desynced: the sound now moves and trims on its own. Re-sync snaps it back to the video.');
    return true;
  }
  let undone = null;
  store.update((d) => {
    undone = resyncBlock(d, d.audioTracks.find((x) => x.id === a.id));
  });
  toast(`Re-synced: the sound was ${offsetWords(undone.startOff, undone.inOff)}; it is back on the video’s start.`);
  return true;
}

/** The Desync audio / Re-sync button for a linked pair (null when there is none). */
export function desyncButton(store, ids) {
  const p = store.get();
  const a = ids.blockId ? p.audioTracks.find((x) => x.id === ids.blockId) : blockOf(p, findClip(p, ids.clipId).clip);
  if (!a || !a.linkId || !findLinkedClip(p, a.linkId)) return null;
  return button(a.desync ? 'Re-sync audio' : 'Desync audio', () => toggleDesync(store, ids), {
    iconName: a.desync ? 'link' : 'unlink',
    variant: 'sm',
    title: a.desync ? 'Snap the sound back to the video’s start, trim and speed' : 'Let the sound move and trim on its own (a J or L cut, or to line it up by hand)',
  });
}
