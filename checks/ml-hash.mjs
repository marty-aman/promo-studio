// Prints a hash of export stills of single-line texts (old projects), to compare mainline with the ml1 branch.
import { spawn } from 'node:child_process';
import { launchFirefox } from './bidi.mjs';
const PORT = 8952;
const server = spawn('node', ['server.js'], { env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 1500));
const b = await launchFirefox({ width: 1440, height: 900 });
try {
  await b.navigate(`http://127.0.0.1:${PORT}/#studio`);
  for (let i = 0; i < 100 && !(await b.eval(`document.body.classList.contains('ready')`).catch(() => false)); i++) await new Promise((r) => setTimeout(r, 300));
  const out = await b.eval(`(async () => {
    const { store, engine } = window.__pvm; const hs = [];
    const cases = [['NEW SINGLE OUT NOW', 'pop', true], ['a long line of words that has to wrap onto a second row because it is wide', 'none', false], ['  spaced   out ', 'fade', false], ['{date} soon', 'none', true]];
    for (const [text, animation, box] of cases) {
      store.update((d) => { d.duration = 3; d.clips = []; d.layers = []; d.lyrics = []; d.song = null; d.endCard.enabled = false;
        d.texts = [{ id: 'h', text, start: 0, end: 3, x: 50, y: 40, size: 9, font: 'Inter', color: '#ffffff', outline: '#000000', box, boxColor: '#e0182d', boxOpacity: 1, animation }]; });
      engine.seek(1.2); const bm = await createImageBitmap(await engine.snapshot('image/png'));
      const c = document.createElement('canvas'); c.width = bm.width; c.height = bm.height; const g = c.getContext('2d'); g.drawImage(bm, 0, 0);
      const d = g.getImageData(0, 0, c.width, c.height).data; let h = 2166136261; for (let i = 0; i < d.length; i++) { h ^= d[i]; h = Math.imul(h, 16777619) >>> 0; } hs.push(h);
    }
    return hs; })()`);
  console.log('HASHES', JSON.stringify(out));
} finally { b.close(); server.kill(); }
