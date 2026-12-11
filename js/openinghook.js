// Opening hook: an optional move on the whole composited frame (video, layers, text) for the first X seconds,
// e.g. a quick punch zoom that settles back slowly. The project carries `hook` only when one is picked; with none
// (or after its duration) the frame is drawn exactly as before. The curves are pure functions of the seconds since
// the hook started, so the preview, fast export and real-time export draw the same frame for the same time.
// The drawing reuses the canvas transform/filter calls the rest of the renderer uses; there is no second animation system.

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/** id -> label, default seconds, default intensity, whether the Easing choice applies, one-line help. */
export const HOOKS = {
  punch: { label: 'Punch zoom, then slow zoom out', dur: 2.5, ease: 'smooth', easing: true, help: 'A quick zoom in, then a slow settle back to the normal frame.' },
  push: { label: 'Slow push-in', dur: 3, ease: 'smooth', easing: true, help: 'Starts a little small and grows to the normal frame (the edges show the background color).' },
  pull: { label: 'Slow pull-out', dur: 3, ease: 'smooth', easing: true, help: 'Starts zoomed in and slowly pulls out to the normal frame.' },
  quick: { label: 'Quick zoom in', dur: 0.6, ease: 'out', easing: true, help: 'A fast zoom in from a little small.' },
  shake: { label: 'Shake hit, then settle', dur: 1, ease: 'out', easing: false, help: 'A hard camera shake that dies down.' },
  flash: { label: 'Flash, then settle', dur: 0.7, ease: 'out', easing: false, help: 'A white flash that fades to the picture.' },
  glitch: { label: 'Glitch / RGB split intro', dur: 1, ease: 'out', easing: false, help: 'Red, green and blue drift apart with torn strips, then lock together.' },
  whip: { label: 'Whip pan', dur: 0.7, ease: 'out', easing: true, help: 'The picture whips in from the side with motion blur.' },
  blur: { label: 'Blur to sharp', dur: 1.5, ease: 'smooth', easing: true, help: 'Starts blurry and focuses.' },
  strobe: { label: 'Strobe cut', dur: 1, ease: 'linear', easing: false, help: 'The picture cuts on and off like a strobe, then stays.' },
  speed: { label: 'Speed ramp feel', dur: 0.9, ease: 'out', easing: true, help: 'A fast zoom with motion blur that eases to the normal frame.' },
};
export const HOOK_IDS = Object.keys(HOOKS);
export const MIN_DUR = 0.5;
export const MAX_DUR = 10;
export const MIN_INT = 0.25;
export const MAX_INT = 2;
export const EASINGS = [['smooth', 'Smooth'], ['out', 'Fast then slow'], ['linear', 'Even']];

/** A hook object cleaned for saving, or null for none / an id this app does not know (a newer save). */
export function cleanHook(raw) {
  if (!raw || typeof raw !== 'object' || !HOOKS[raw.type]) return null;
  const d = HOOKS[raw.type];
  const num = (v, a, b, dflt) => (Number.isFinite(+v) && v !== null && v !== '' ? clamp(+v, a, b) : dflt);
  return {
    type: raw.type,
    duration: +num(raw.duration, MIN_DUR, MAX_DUR, d.dur).toFixed(2),
    intensity: +num(raw.intensity, MIN_INT, MAX_INT, 1).toFixed(2),
    easing: EASINGS.some(([k]) => k === raw.easing) ? raw.easing : d.ease,
    eachRange: raw.eachRange !== false, // exports of a range or section start the hook at their own start
  };
}

/** A fresh hook of a type with its own defaults (what picking it in the list stores). */
export const newHook = (type, keep = {}) => cleanHook({ type, eachRange: keep.eachRange });

const E = {
  smooth: (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2),
  out: (x) => 1 - Math.pow(1 - x, 3),
  linear: (x) => x,
};
const ease = (name, x) => (E[name] || E.smooth)(clamp(x, 0, 1));

// a fixed pseudo-random 0..1 from a whole number, so glitch strips are the same on every export and preview
const rnd = (n) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

/** The look of the frame `tau` seconds after the hook started: null (nothing to draw) or {s,dx,dy,rot,blur,flash,dark,split,slice,step,wrap}. */
export function hookFx(hook, tau) {
  const c = cleanHook(hook);
  if (!c || !(tau >= 0) || tau >= c.duration) return null;
  const u = tau / c.duration;
  const k = c.intensity;
  const fx = { s: 1, dx: 0, dy: 0, rot: 0, blur: 0, flash: 0, dark: 0, split: 0, slice: 0, step: 0, wrap: false };
  const e = (x) => ease(c.easing, x);
  switch (c.type) {
    case 'punch': {
      const peak = 1 + 0.35 * k;
      const a = 0.2; // the punch in takes the first fifth, the settle the rest
      fx.s = u < a ? 1 + (peak - 1) * E.out(u / a) : peak - (peak - 1) * e((u - a) / (1 - a));
      break;
    }
    case 'push':
      fx.s = 1 - 0.15 * k + 0.15 * k * e(u);
      break;
    case 'pull':
      fx.s = 1 + 0.25 * k * (1 - e(u));
      break;
    case 'quick':
      fx.s = 1 - 0.3 * k * (1 - e(u));
      fx.blur = 0.01 * k * (1 - u);
      break;
    case 'shake': {
      const env = (1 - u) * (1 - u);
      fx.dx = 0.02 * k * env * Math.sin(38 * tau);
      fx.dy = 0.02 * k * env * Math.cos(31 * tau + 1);
      fx.rot = 0.012 * k * env * Math.sin(27 * tau + 2);
      fx.s = 1 + 0.06 * k * env; // a little zoom keeps the shaking edges inside the frame
      break;
    }
    case 'flash':
      fx.flash = Math.min(1, 0.9 * k) * Math.pow(1 - e(u), 2);
      break;
    case 'glitch': {
      const step = Math.floor(tau * 15);
      const fade = 1 - e(u);
      fx.step = step;
      fx.split = 0.02 * k * fade * (0.4 + 0.6 * rnd(step + 1));
      fx.slice = 0.05 * k * fade;
      break;
    }
    case 'whip':
      fx.dx = 0.5 * k * (1 - e(u));
      fx.blur = 0.035 * k * (1 - e(u));
      fx.wrap = true;
      break;
    case 'blur':
      fx.blur = 0.04 * k * (1 - e(u));
      break;
    case 'strobe':
      fx.dark = Math.floor(tau * 12) % 2 === 1 ? Math.min(1, 0.85 * k) : 0;
      break;
    case 'speed':
      fx.s = 1 + 0.45 * k * (1 - e(u));
      fx.blur = 0.02 * k * Math.pow(1 - u, 2);
      break;
  }
  return fx;
}

/** Where the hook starts for a frame: 0, or the start of the exported range/section when the hook follows each range. */
export function hookOrigin(project, from) {
  const c = cleanHook(project && project.hook);
  return c && c.eachRange ? Math.max(0, +from || 0) : 0;
}

/** The start times (seconds) a hook shows at on the timeline: the edit's start, and each place an export range starts. */
export function hookStarts(project, rangeStarts = []) {
  const c = cleanHook(project && project.hook);
  if (!c) return [];
  const out = [0];
  if (c.eachRange) for (const s of rangeStarts) if (s > 0.001 && !out.some((o) => Math.abs(o - s) < 0.001)) out.push(s);
  return out.sort((a, b) => a - b);
}

// ------------------------------------------------------------ drawing (browser only)

const bufs = {};
function buf(name, W, H) {
  let c = bufs[name];
  if (!c) c = bufs[name] = document.createElement('canvas');
  if (c.width !== W || c.height !== H) {
    c.width = W;
    c.height = H;
  }
  const g = c.getContext('2d');
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalAlpha = 1;
  g.globalCompositeOperation = 'source-over';
  g.filter = 'none';
  g.clearRect(0, 0, W, H);
  return [c, g];
}

/** The canvas the frame is drawn on first when a hook is active (the same size as the real one). */
export const hookSource = (W, H) => buf('src', W, H);

const STRIPS = 8;
function strips(g, img, W, H, offX, fx) {
  const n = fx.slice > 0 ? STRIPS : 1;
  const sh = H / n;
  for (let i = 0; i < n; i++) {
    const so = n > 1 && rnd(fx.step * 13 + i * 7 + 3) > 0.6 ? (rnd(fx.step * 5 + i) - 0.5) * 2 * fx.slice : 0;
    g.drawImage(img, 0, i * sh, W, sh, (offX + so) * W, i * sh, W, sh);
  }
}

/** Draw the finished frame `src` onto `ctx` with the hook's look `fx` (from hookFx). */
export function drawHooked(ctx, src, W, H, fx, background = '#000') {
  ctx.save();
  ctx.fillStyle = fx.split > 0 ? '#000' : background || '#000';
  ctx.fillRect(0, 0, W, H);
  if (fx.split > 0) {
    ctx.globalCompositeOperation = 'lighter';
    [['#ff0000', -1], ['#00ff00', 0], ['#0000ff', 1]].forEach(([col, dir], i) => {
      const [tc, tg] = buf(`ch${i}`, W, H);
      tg.drawImage(src, 0, 0);
      tg.globalCompositeOperation = 'multiply';
      tg.fillStyle = col;
      tg.fillRect(0, 0, W, H);
      strips(ctx, tc, W, H, dir * fx.split, fx);
    });
  } else {
    if (fx.blur) ctx.filter = `blur(${(fx.blur * H).toFixed(1)}px)`;
    for (const wx of fx.wrap ? [-1, 0, 1] : [0]) {
      ctx.save();
      ctx.translate(W / 2 + fx.dx * W + wx * W, H / 2 + fx.dy * H);
      if (fx.rot) ctx.rotate(fx.rot);
      if (fx.s !== 1) ctx.scale(fx.s, fx.s);
      ctx.drawImage(src, -W / 2, -H / 2);
      ctx.restore();
    }
  }
  ctx.restore();
  if (fx.flash > 0 || fx.dark > 0) {
    ctx.save();
    ctx.fillStyle = fx.flash > 0 ? `rgba(255,255,255,${fx.flash.toFixed(4)})` : `rgba(0,0,0,${fx.dark.toFixed(4)})`;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }
}
