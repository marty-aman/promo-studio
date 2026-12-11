# rz1: what is resizable

Handle = thin line with a 12 px grab area, role=separator with aria-valuenow, mouse, touch and pen, arrow keys (Shift = 4x,
Home = smallest, End = largest), double-click resets that one area. Nothing changes until a handle is used: no rz-* body
class, no inline variable, no `rowH` in the project. Sizes live in localStorage `pvm.layout.v1`, per area.
Reset: Panes menu, "Reset layout sizes".

## Resized (each is an existing split or scroll area)
| Area | Axis | Kept in | Layouts |
|---|---|---|---|
| Video Studio timeline height (top edge) | vertical | localStorage tl-h / tl-h-tab / tl-h-phone | desktop, tablet, phone (not landscape phone, where the timeline is a column) |
| Timeline layer names column | horizontal | tl-head-w / tl-head-w-sheets | all |
| Timeline rows: Video, Lyrics, Song, End card, each Audio, each video's linked-sound row, every layer row (bottom edge) | vertical | the project, optional `rowH {rowKey: px}`; old saves have none and ignore it; a row dragged back to its usual height drops its entry | all |
| Video Studio tool panel and settings panel | horizontal | ws-left / ws-right | desktop only (they are sheets on tablet and phone) |
| Manager page list | horizontal | mgr-nav | desktop, over 1100 px |
| Manager Photos folder list | horizontal | mgr-ftree | desktop, over 1100 px |
| Photo Studio add panel and layer panel | horizontal | ph-left / ph-right | desktop, over 1100 px |
| Scrolling lists: Projects, Recently deleted, Backups, sound library, Storage, Relink, Swap | vertical (list max-height) | list-<class> | all |

Row heights: audio and linked rows scale their waveform with the row (waveformCanvas adds the row's change in height), so
taller rows get taller waveforms. A row at 18 px or less is thin: names and block text are hidden and the eye stays.
Home on a row handle collapses it. Not resizable: the Text row (its height follows its lane count) and the temporary
"Drop here for a new layer" zones.

## Not changed
- Tab Studio: one column of stacked tracks, no split exists (nothing invented).
- Media panel list rows and Tab Studio download buttons (other workers).
- Manager `.mgr-cols` fractions and the dialogs' own width.
- Phone: no Panes menu, so every handle resets by double-tap. `resetLayout()` is also exported.

## Notes
- Row heights of deleted layers stay in `rowH` (a few bytes) until Reset.
- Undo: a row resize is a project edit (one undo step per drag, keys coalesce). Panel and timeline sizes are not undoable.
- The dialog list wrapper (`.rz-listwrap`) is a plain block around the list, so grid gaps are unchanged.
