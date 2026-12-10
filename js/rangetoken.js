// The range-number token for text layers and captions: "day {x}" exports as "day 1", "day 2", ... one file per range
// of a multi-range export (multirange.js). One resolver for every text path.
//   {x}, {n}, {number}  the range's number: 1-based, counting only the ranges that are turned on, in list order
//                       (a turned-off range is skipped, so ranges 1, 3 exported are numbered 1 and 2)
//   {total}             how many ranges are turned on
//   {label}, {range}    the range's name (its label, else "Range 3"); {range} was already a name in captions
// Anything else in braces ({song}, {date}, {foo}) is left exactly as typed.
// Outside a multi-range export the editor preview shows the number of the range the playhead is inside, else 1;
// every single (non-range) export shows 1. Pure, except the one flag below.

export const RANGE_TOKEN_HINT = 'Use {x} for the range number';
export const RANGE_TOKEN_TEXT = '{x}';

const HAS = /\{(?:x|n|number|total|label|range)\}/i;
export const hasRangeToken = (s) => HAS.test(String(s || ''));

/** `ctx` = { x, total, label }; a missing field leaves its tokens as typed. */
export function resolveRangeTokens(text, ctx = {}) {
  const s = String(text == null ? '' : text);
  if (!HAS.test(s)) return s;
  const { x, total, label } = ctx;
  return s.replace(/\{(x|n|number|total|label|range)\}/gi, (m, k) => {
    k = k.toLowerCase();
    if (k === 'total') return total == null ? m : String(total);
    if (k === 'label' || k === 'range') return label == null ? m : String(label);
    return x == null ? m : String(x);
  });
}

// set by exportVideo (engine.js) while any export runs: then a text that still has a token is not a multi-range
// file (those are resolved before they are drawn), so it shows 1
export const exportState = { running: 0 };

/**
 * The context for drawing a text at timeline second `t`.
 * `items` = enabledRanges(p) from multirange.js, [{ r, index, start, end, error }].
 */
export function previewRangeCtx(items, t, nameOf) {
  const ok = items.filter((i) => !i.error);
  const at = exportState.running ? -1 : ok.findIndex((i) => t >= i.start && t < i.end);
  const k = at < 0 ? 0 : at;
  const it = ok[k];
  return { x: k + 1, total: Math.max(1, ok.length), label: it ? nameOf(it.r, it.index) : `Range ${k + 1}` };
}
