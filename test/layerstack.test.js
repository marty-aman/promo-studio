// The renderer draws video layers and graphics layers in the order of project.layers (bottom first), so dragging a
// layer above another on the timeline changes what covers what in the preview and the export (both use renderFrame).
import test from 'node:test';
import assert from 'node:assert/strict';
import { renderFrame } from '../js/renderer.js';
import { newProject } from '../js/state.js';
import { defaultVizLayer } from '../js/viz.js';

// a canvas context that accepts any call and property
const fakeCtx = () => {
  const store = {};
  const fn = () => new Proxy(function () {}, { get: (_, k) => (k === 'addColorStop' ? () => {} : undefined), apply: () => undefined });
  return new Proxy(store, {
    get: (o, k) => (k in o ? o[k] : k === 'canvas' ? { width: 100, height: 100 } : k === 'measureText' ? () => ({ width: 10 }) : ['createLinearGradient', 'createRadialGradient', 'createPattern'].includes(k) ? fn : () => {}),
    set: (o, k, v) => ((o[k] = v), true),
  });
};

const vlayer = (id, mediaId) => ({ id, type: 'video', name: id, visible: true, opacity: 1, blend: 'source-over', clips: [{ id: `${id}c`, mediaId, kind: 'video', start: 0, in: 0, duration: 5, speed: 1, fit: 'cover', zoom: 1, posX: 0, posY: 0, panX: 0, panY: 0, rotate: 0, flip: false, volume: 0 }] });
const viz = (id) => ({ ...defaultVizLayer(), id, type: 'viz', name: id, visible: true });

/** The order things were drawn in, by layer id, for a project with these layers. */
function order(layers) {
  const p = newProject();
  p.duration = 5;
  p.endCard.enabled = false;
  p.layers = layers;
  const seq = [];
  const env = {
    sourceFor: (clip) => (seq.push(clip.id.replace(/c$/, '')), null),
    viz: (l) => (seq.push(l.id), null),
    preview: false,
  };
  renderFrame(fakeCtx(), 100, 100, p, 1, env);
  return seq;
}

test('a project with video layers under its graphics layers draws them in that order, as before', () => {
  assert.deepEqual(order([vlayer('A', 'mA'), vlayer('B', 'mB'), viz('V')]), ['A', 'B', 'V']);
});

test('a video layer above a graphics layer draws over it', () => {
  assert.deepEqual(order([viz('V'), vlayer('A', 'mA')]), ['V', 'A']);
  assert.deepEqual(order([vlayer('A', 'mA'), viz('V'), vlayer('B', 'mB')]), ['A', 'V', 'B']);
});

test('reordering two video layers swaps which one is drawn last (on top)', () => {
  assert.deepEqual(order([vlayer('B', 'mB'), vlayer('A', 'mA')]), ['B', 'A']);
});
