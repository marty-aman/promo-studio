import test from 'node:test';
import assert from 'node:assert/strict';
import { stepLayer, reorderLayer, dropTarget, defaultLayerName, renameLayer, cleanName, NAME_MAX } from '../js/layerorder.js';
import { newProject, normalizeProject, createStore } from '../js/state.js';
import { duplicateItem, copyItem, pasteItem } from '../js/studioedit.js';

const mk = () => {
  const p = newProject();
  p.layers = [
    { id: 'A', type: 'video', name: 'Video layer', visible: true, clips: [] },
    { id: 'T', type: 'tab', name: 'Guitar tab', visible: true },
    { id: 'B', type: 'video', name: 'Video layer 2', visible: true, clips: [] },
    { id: 'V', type: 'viz', name: 'Visualizer', visible: true },
  ];
  return p;
};
const ids = (p) => p.layers.map((l) => l.id).join('');

test('stepLayer moves one place up (toward the top of the stack) or down and stops at the ends', () => {
  const p = mk();
  assert.equal(stepLayer(p, 'A', 1), true);
  assert.equal(ids(p), 'TABV');
  assert.equal(stepLayer(p, 'A', -1), true);
  assert.equal(ids(p), 'ATBV');
  assert.equal(stepLayer(p, 'A', -1), false);
  assert.equal(stepLayer(p, 'V', 1), false);
  assert.equal(stepLayer(p, 'nope', 1), false);
  assert.equal(ids(p), 'ATBV');
});

test('reorderLayer puts a layer above or below another, whatever their types', () => {
  const p = mk();
  assert.equal(reorderLayer(p, 'A', 'V', 'above'), true); // the video layer on top of the whole stack
  assert.equal(ids(p), 'TBVA');
  assert.equal(reorderLayer(p, 'V', 'T', 'below'), true);
  assert.equal(ids(p), 'VTBA');
  assert.equal(reorderLayer(p, 'B', 'T', 'above'), false); // already just above it
  assert.equal(reorderLayer(p, 'B', 'B', 'above'), false);
  assert.equal(reorderLayer(p, 'B', 'ghost', 'above'), false);
  assert.equal(ids(p), 'VTBA');
});

test('dropTarget picks the nearest boundary from the middle of each row group, top first', () => {
  const g = [{ id: 'V', top: 0, bottom: 40 }, { id: 'B', top: 40, bottom: 120 }, { id: 'T', top: 120, bottom: 160 }];
  assert.deepEqual(dropTarget(g, 5), { id: 'V', where: 'above', y: 0 });
  assert.deepEqual(dropTarget(g, 30), { id: 'B', where: 'above', y: 40 });
  assert.deepEqual(dropTarget(g, 90), { id: 'T', where: 'above', y: 120 }); // a video row with its sound row is one group
  assert.deepEqual(dropTarget(g, 500), { id: 'T', where: 'below', y: 160 });
  assert.equal(dropTarget([], 3), null);
});

test('a reorder is one undo step and undo restores the old order', () => {
  const store = createStore(mk());
  store.update((d) => reorderLayer(d, 'A', 'V', 'above'));
  assert.equal(ids(store.get()), 'TBVA');
  store.undo();
  assert.equal(ids(store.get()), 'ATBV');
  store.redo();
  assert.equal(ids(store.get()), 'TBVA');
});

test('the order survives a save and load; a project from before keeps its order', () => {
  const p = mk();
  reorderLayer(p, 'A', 'V', 'above');
  assert.equal(ids(normalizeProject(JSON.parse(JSON.stringify(p)))), 'TBVA');
  const old = mk();
  assert.equal(ids(normalizeProject(JSON.parse(JSON.stringify(old)))), 'ATBV');
});

test('default names number layers of one type from the second', () => {
  const p = mk();
  assert.equal(defaultLayerName(p.layers, p.layers[0]), 'Video layer');
  assert.equal(defaultLayerName(p.layers, p.layers[2]), 'Video layer 2');
  assert.equal(defaultLayerName(p.layers, p.layers[1]), 'Guitar tab');
});

test('renameLayer trims and caps the name; an empty name goes back to the default', () => {
  const p = mk();
  assert.equal(renameLayer(p, 'B', '  Crowd   shots '), 'Crowd shots');
  assert.equal(p.layers[2].name, 'Crowd shots');
  assert.equal(renameLayer(p, 'B', '   '), 'Video layer 2');
  assert.equal(renameLayer(p, 'B', 'x'.repeat(200)).length, NAME_MAX);
  assert.equal(renameLayer(p, 'ghost', 'x'), null);
  assert.equal(cleanName(null), '');
});

test('a name survives undo and redo, save and load, duplicate and copy-paste', () => {
  const store = createStore(mk());
  store.update((d) => renameLayer(d, 'B', 'Crowd'));
  store.undo();
  assert.equal(store.get().layers[2].name, 'Video layer 2');
  store.redo();
  assert.equal(store.get().layers[2].name, 'Crowd');
  assert.equal(normalizeProject(JSON.parse(JSON.stringify(store.get()))).layers[2].name, 'Crowd');
  const d = JSON.parse(JSON.stringify(store.get()));
  duplicateItem(d, { type: 'layer', id: 'B' });
  assert.ok(d.layers.some((l) => l.name === 'Crowd (copy)'));
  const c = copyItem(d, { type: 'layer', id: 'B' });
  pasteItem(d, c, { mode: 'after' });
  assert.ok(d.layers.filter((l) => /^Crowd/.test(l.name)).length >= 3);
});
