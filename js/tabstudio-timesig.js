// Tab Studio's time signature controls: the song's signature (numerator 1-32, denominator 2/4/8/16, plus quick
// presets) and "Change time signature here" for the selected bar, with Remove. The edits are in timesig.js.
import { h, button, field } from './dom.js';
import { DENOMINATORS, SIG_PRESETS, cleanSig, parseSig, sigText, sigAt } from './timesig.js';

/** The song-level control: [number] / [select] and a presets select. `apply(ts)` makes the edit (one undo step). */
export function songTimeControl(model, apply) {
  const num = h('input', { type: 'number', min: 1, max: 32, value: model.ts[0], class: 'num ts-num', 'aria-label': 'Time signature numerator (beats per bar)', inputmode: 'numeric' });
  const den = h('select', { class: 'ts-den', 'aria-label': 'Time signature denominator (note value of a beat)' }, DENOMINATORS.map((d) => h('option', { value: d, selected: d === model.ts[1] }, String(d))));
  const go = () => apply(cleanSig(num.value, den.value));
  num.addEventListener('change', go);
  den.addEventListener('change', go);
  const cur = sigText(model.ts);
  const presets = h('select', { 'aria-label': 'Time signature presets' }, [SIG_PRESETS.includes(cur) ? null : h('option', { value: '' }, cur), ...SIG_PRESETS.map((x) => h('option', { value: x, selected: x === cur }, x))].filter(Boolean));
  presets.addEventListener('change', () => {
    const s = parseSig(presets.value);
    if (s) apply(s);
  });
  return field('Time', h('span', { class: 'ts-sig' }, num, h('span', { class: 'ts-slash' }, '/'), den, presets));
}

/** "Bar N: [n]/[d] Change from here · Remove change": `change(bar, ts)` and `remove(bar)` make the edits. */
export function barTimeRow(model, bi, change, remove) {
  const here = sigAt(model, bi);
  const has = !!(model.tsBars && model.tsBars[bi]);
  const num = h('input', { type: 'number', min: 1, max: 32, value: here[0], class: 'num ts-num', 'aria-label': 'Bar time signature numerator', inputmode: 'numeric' });
  const den = h('select', { class: 'ts-den', 'aria-label': 'Bar time signature denominator' }, DENOMINATORS.map((d) => h('option', { value: d, selected: d === here[1] }, String(d))));
  return h('div', { class: 'ts-barsig row', 'aria-label': 'Time signature change at the selected bar' },
    h('span', { class: 'muted small' }, `Bar ${bi + 1}: ${sigText(here)}${has ? ' (changed here)' : ''}`),
    num, h('span', {}, '/'), den,
    button(bi === 0 ? 'Set song time signature' : 'Change time signature here', () => change(bi, cleanSig(num.value, den.value)), { variant: 'ghost sm' }),
    has ? button('Remove change', () => remove(bi), { variant: 'ghost sm' }) : null);
}
