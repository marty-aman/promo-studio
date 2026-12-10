// "How long should the project be?": asked when several videos/songs are added to a new project at once (pl1).
import { h, button } from './dom.js';
import { formatTime } from './core.js';
import { CHOICES, pickLength, clampLength } from './projectlength.js';

const CSS = `
.pl-scrim { position: fixed; inset: 0; z-index: 9000; background: rgba(0,0,0,.55); display: flex; align-items: center; justify-content: center; padding: 12px; }
.pl-box { background: var(--panel, #16171d); color: var(--text, #ececf1); border: 1px solid var(--border, #2a2d38); border-radius: 12px; width: min(440px, 100%); max-height: 90dvh; overflow: auto; padding: 16px; display: flex; flex-direction: column; gap: 10px; }
.pl-box h3 { margin: 0; font-size: 16px; }
.pl-box label.pl-opt { display: flex; align-items: center; gap: 8px; min-height: 36px; cursor: pointer; }
.pl-box .pl-files { margin: 0; padding-left: 18px; font-size: 12px; opacity: .8; max-height: 110px; overflow: auto; }
.pl-box .pl-row { display: flex; gap: 8px; justify-content: flex-end; }
.pl-box input[type=number] { width: 90px; }
@media (max-width: 700px) {
  .pl-scrim { align-items: flex-end; padding: 0; }
  .pl-box { border-radius: 14px 14px 0 0; width: 100%; padding-bottom: max(16px, env(safe-area-inset-bottom)); }
  .pl-box label.pl-opt { min-height: 44px; }
}`;

/** Ask for the length of the project. Resolves to { choice, seconds }; Esc (or tapping outside) picks the longest. */
export function askProjectLength(items) {
  if (!document.getElementById('pl-style')) document.head.append(h('style', { id: 'pl-style' }, CSS));
  return new Promise((resolve) => {
    let choice = 'longest';
    const custom = h('input', { type: 'number', min: 3, step: 1, value: String(Math.round(Math.max(...items.map((i) => i.seconds)))), 'aria-label': 'Custom length in seconds', 'data-testid': 'pl-custom-seconds' });
    const preview = (c) => (c === 'custom' ? '' : ` (${formatTime(pickLength(items, c), false)})`);
    const opts = CHOICES.map(([id, label]) =>
      h('label', { class: 'pl-opt' },
        h('input', { type: 'radio', name: 'pl-choice', value: id, checked: id === choice, 'data-testid': `pl-${id}`, onchange: () => (choice = id) }),
        h('span', {}, label + preview(id)),
        id === 'custom' ? h('span', {}, custom, ' s') : null,
      ),
    );
    custom.addEventListener('focus', () => {
      choice = 'custom';
      scrim.querySelector('input[value=custom]').checked = true;
    });
    const done = (c) => {
      document.removeEventListener('keydown', onKey, true);
      scrim.remove();
      const ch = c || choice;
      resolve({ choice: ch, seconds: ch === 'custom' ? clampLength(custom.value) : pickLength(items, ch) });
    };
    const onKey = (e) => {
      if (e.key === 'Escape') (e.preventDefault(), e.stopPropagation(), done('longest'));
    };
    const scrim = h('div', { class: 'pl-scrim', 'data-testid': 'pl-dialog', onclick: (e) => e.target === scrim && done('longest') },
      h('div', { class: 'pl-box', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'How long should the project be?' },
        h('h3', {}, 'How long should the project be?'),
        h('ul', { class: 'pl-files' }, ...items.map((i) => h('li', {}, `${i.name} · ${formatTime(i.seconds, false)}`))),
        ...opts,
        h('div', { class: 'pl-row' }, button('Use this length', () => done(), { variant: 'primary', title: 'Esc picks the longest one' })),
      ),
    );
    document.addEventListener('keydown', onKey, true);
    document.body.append(scrim);
    scrim.querySelector('input[type=radio]').focus();
  });
}
