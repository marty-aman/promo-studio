// Multi-line text: a line break the user types (Enter in the text box) starts a new row on screen.
// The word layouts in renderer.js take words from here and start a new row before every word listed in `brk`.
// Text with no line break gives the same words as before (split on whitespace), so older projects render identically.

/** Words of `text` and the set of word indexes that must start a new row (a typed line break sits before them). */
export function wordsWithBreaks(text) {
  const words = [];
  const brk = new Set();
  const rows = String(text ?? '').split(/\r\n|\r|\n/);
  rows.forEach((row) => {
    const ws = row.split(/\s+/).filter(Boolean);
    if (!ws.length) return; // an empty row adds no word to hang a break on
    if (words.length) brk.add(words.length);
    words.push(...ws);
  });
  return { words, brk };
}

export const LINE_HEIGHT = 1.12; // the spacing the text layers always had
export const lineHeightOf = (v) => (Number.isFinite(v) && v >= 0.8 && v <= 2.5 ? v : LINE_HEIGHT);
export const ALIGNS = ['left', 'center', 'right'];
export const alignOf = (v) => (ALIGNS.includes(v) ? v : 'center');
