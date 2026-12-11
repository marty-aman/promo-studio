import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HOOKS, HOOK_IDS, hookFx, cleanHook, newHook, hookOrigin, hookStarts } from '../js/openinghook.js';
import { normalizeProject, newProject } from '../js/state.js';

const IDENT = { s: 1, dx: 0, dy: 0, rot: 0, blur: 0, flash: 0, dark: 0, split: 0, slice: 0 };

test('every hook is exactly identity after its duration, and before it starts', () => {
  for (const id of HOOK_IDS) {
    const hk = newHook(id);
    assert.equal(hookFx(hk, hk.duration), null, id);
    assert.equal(hookFx(hk, hk.duration + 5), null, id);
    assert.equal(hookFx(hk, -0.01), null, id);
    assert.ok(hookFx(hk, 0), id);
  }
  assert.equal(hookFx(null, 0.2), null);
  assert.equal(hookFx({ type: 'nope' }, 0.2), null);
});

test('every hook settles to the plain frame just before its end', () => {
  for (const id of HOOK_IDS) {
    const hk = newHook(id);
    const f = hookFx(hk, hk.duration - 1e-4);
    for (const k of ['dx', 'dy', 'rot', 'blur', 'flash', 'split', 'slice']) assert.ok(Math.abs(f[k] - IDENT[k]) < 2e-3, `${id} ${k} ${f[k]}`);
    if (id !== 'strobe') assert.ok(Math.abs(f.s - 1) < 2e-3, `${id} scale ${f.s}`);
  }
});

test('punch zoom: 1 at t=0, peak a fifth in, back to 1 slowly', () => {
  const hk = newHook('punch'); // 2.5 s, intensity 1, peak 1.35
  assert.equal(hookFx(hk, 0).s, 1);
  assert.ok(Math.abs(hookFx(hk, 0.5 - 1e-9).s - 1.35) < 1e-6);
  const mid = hookFx(hk, 1.5).s;
  assert.ok(mid > 1.05 && mid < 1.3, mid);
  assert.ok(hookFx(hk, 2).s < mid);
  const strong = hookFx({ ...hk, intensity: 2 }, 0.5 - 1e-9).s;
  assert.ok(Math.abs(strong - 1.7) < 1e-6);
});

test('curves are deterministic and clean() clamps', () => {
  const hk = newHook('glitch');
  assert.deepEqual(hookFx(hk, 0.31), hookFx(hk, 0.31));
  const c = cleanHook({ type: 'shake', duration: 99, intensity: -4, easing: 'x' });
  assert.equal(c.duration, 10);
  assert.equal(c.intensity, 0.25);
  assert.equal(c.easing, HOOKS.shake.ease);
  assert.equal(cleanHook({ type: 'none' }), null);
});

test('hook origin follows the exported range unless turned off', () => {
  assert.equal(hookOrigin({}, 12), 0);
  assert.equal(hookOrigin({ hook: newHook('punch') }, 12), 12);
  assert.equal(hookOrigin({ hook: { ...newHook('punch'), eachRange: false } }, 12), 0);
  assert.deepEqual(hookStarts({ hook: newHook('punch') }, [5, 5, 0]), [0, 5]);
  assert.deepEqual(hookStarts({}, [5]), []);
});

test('old saves open with no hook and keep no hook key', () => {
  const p = normalizeProject({ ...newProject() });
  assert.equal('hook' in p, false);
  const q = normalizeProject({ ...newProject(), hook: newHook('pull') });
  assert.equal(q.hook.type, 'pull');
});
