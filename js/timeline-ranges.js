// The several export ranges on the timeline ruler: coloured bands (click to select, drag an edge or the band to change
// it) and, with the Ranges button on (or Alt held), drag across the ruler to make a new range. The timeline calls
// these four functions; the rest of the timeline is untouched. See multirange.js for the data.
import { h } from './dom.js';
import { MIN_RANGE, toFrame } from './exportrange.js';
import { getSet, setTimes, addRange, rangeName, resolve } from './multirange.js';

export const RANGE_COLORS = ['#ff7a59', '#4cc2ff', '#8be28b', '#ffd400', '#c58bff', '#ff8bd0', '#52e0c4', '#ffa94d'];
const LANE = 8; // px each stacked band takes on the ruler
const LANES = 3;

/** Band elements for the ruler, `s` pixels per second. Overlapping ranges stack. */
export function rangeBands(p, s, ui) {
  const set = getSet(p);
  const out = [];
  const laneEnds = [];
  const ghost = ui.rangeGhost;
  const list = set.ranges.map((r, i) => ({ r, i, v: resolve(p, r) })).filter((x) => x.v.length > 0);
  if (ghost) list.push({ r: { id: '', on: true, label: '' }, i: list.length, v: { start: ghost.start, end: ghost.end, length: ghost.end - ghost.start }, ghost: true });
  for (const x of [...list].sort((a, b) => a.v.start - b.v.start)) {
    let lane = laneEnds.findIndex((e) => e <= x.v.start + 1e-6);
    if (lane < 0) lane = laneEnds.length < LANES ? laneEnds.length : LANES - 1;
    laneEnds[lane] = x.v.end;
    const color = RANGE_COLORS[x.i % RANGE_COLORS.length];
    const sel = !x.ghost && ui.rangeSel === x.r.id;
    const band = h(
      'div',
      {
        class: `tl-mr${x.r.on ? '' : ' off'}${sel ? ' sel' : ''}${x.ghost ? ' ghost' : ''}`,
        style: { left: `${x.v.start * s}px`, width: `${Math.max(2, x.v.length * s)}px`, bottom: `${lane * LANE}px`, '--mr': color },
        dataset: { op: 'mr-move', id: x.r.id },
        title: x.ghost ? 'New range' : `${rangeName(x.r, x.i)}${x.r.on ? '' : ' (off)'}: click to select, drag to move, drag an edge to change it`,
        role: 'img',
        'aria-label': x.ghost ? 'New range' : `Export range ${x.i + 1}: ${rangeName(x.r, x.i)}`,
      },
      x.ghost ? null : h('i', { class: 'mr-h l', dataset: { op: 'mr-start', id: x.r.id } }),
      x.ghost ? null : h('i', { class: 'mr-h r', dataset: { op: 'mr-end', id: x.r.id } }),
      x.ghost ? null : h('span', {}, String(x.i + 1)),
    );
    out.push(band);
  }
  return out;
}

/**
 * A pointer went down on the ruler. Returns the drag to start (op 'mrange') or null to leave it to the timeline.
 * `t` is the time under the pointer.
 */
export function rangeDown(e, p, t, ui) {
  const onRuler = e.target.closest && e.target.closest('[data-track="ruler"]');
  if (!onRuler) return null;
  const el = e.target.closest('[data-op^="mr-"]');
  if (el) {
    const r = getSet(p).ranges.find((x) => x.id === el.dataset.id);
    if (!r) return null;
    return { op: 'mrange', part: el.dataset.op.slice(3), id: r.id, x0: e.clientX, t0: t, orig: { start: r.start, end: r.end } };
  }
  if (ui.rangePick || e.altKey) return { op: 'mrange', part: 'new', x0: e.clientX, t0: t, orig: null };
  return null;
}

/** The pointer moved past the slop. `at` = time under the pointer, `snapT` = the timeline's snapping. */
export function rangeMove(drag, at, { p, store, ui, snapT, render }) {
  const dur = p.duration;
  if (drag.part === 'new') {
    const a = toFrame(Math.min(Math.max(snapT(drag.t0), 0), dur));
    const b = toFrame(Math.min(Math.max(snapT(at), 0), dur));
    ui.rangeGhost = { start: Math.min(a, b), end: Math.max(a, b) };
    return render();
  }
  const dt = at - drag.t0;
  const o = drag.orig;
  let times;
  if (drag.part === 'start') times = { start: Math.min(Math.max(snapT(o.start + dt), 0), o.end - MIN_RANGE) };
  else if (drag.part === 'end') times = { end: Math.max(Math.min(snapT(o.end + dt), dur), o.start + MIN_RANGE) };
  else {
    const len = o.end - o.start;
    const a = Math.min(Math.max(snapT(o.start + dt), 0), Math.max(0, dur - len));
    times = { start: a, end: a + len };
  }
  // both sides at once for a move: setTimes checks the length, which a move keeps
  store.update((d) => {
    if (times.start !== undefined && times.end !== undefined) {
      const set = d.rangeExport;
      const r = set && set.ranges.find((x) => x.id === drag.id);
      if (r) Object.assign(r, { start: toFrame(times.start), end: toFrame(times.end) });
    } else setTimes(d, drag.id, times);
  }, `drag:mrange:${drag.id}:${drag.part}`);
}

/**
 * The pointer came up. Returns true when this drag was a range one (handled). A click or drag on a band selects it, a drag
 * across the ruler in pick mode adds a range, a plain click there moves the playhead as it always did.
 */
export function rangeUp(drag, e, { store, engine, ui, refresh }) {
  if (drag.op !== 'mrange') return false;
  const ghost = ui.rangeGhost;
  ui.rangeGhost = null;
  if (e.type !== 'pointerup') {
    refresh();
    return true;
  }
  if (drag.part === 'new') {
    if (ghost && ghost.end - ghost.start >= MIN_RANGE - 1e-9) {
      let id = null;
      store.update((d) => {
        const res = addRange(d, { start: ghost.start, end: ghost.end });
        id = res.id || null;
      });
      if (id) ui.rangeSel = id;
    } else engine.seek(Math.max(0, drag.t0));
  } else ui.rangeSel = drag.id;
  refresh();
  return true;
}
