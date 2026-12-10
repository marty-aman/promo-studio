// A tiny WebDriver BiDi client for headless Firefox (no npm packages): used by the browser checks in checks/.
import http from 'node:http';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

function wsConnect(url) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const key = crypto.randomBytes(16).toString('base64');
    const req = http.request({ host: u.hostname, port: u.port, path: u.pathname + u.search, headers: { Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Key': key, 'Sec-WebSocket-Version': '13' } });
    req.on('upgrade', (res, sock) => {
      let buf = Buffer.alloc(0);
      let frag = [];
      const handlers = [];
      sock.on('data', (d) => {
        buf = Buffer.concat([buf, d]);
        for (;;) {
          if (buf.length < 2) return;
          const fin = buf[0] & 0x80;
          const op = buf[0] & 0x0f;
          let len = buf[1] & 0x7f;
          let off = 2;
          if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
          else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); off = 10; }
          if (buf.length < off + len) return;
          const payload = buf.subarray(off, off + len);
          buf = buf.subarray(off + len);
          if (op === 8) return sock.end();
          if (op === 9) { send(payload, 10); continue; }
          frag.push(payload);
          if (fin) { const msg = Buffer.concat(frag).toString('utf8'); frag = []; handlers.forEach((h) => h(msg)); }
        }
      });
      const send = (data, op = 1) => {
        const p = Buffer.isBuffer(data) ? data : Buffer.from(data);
        const mask = crypto.randomBytes(4);
        let head;
        if (p.length < 126) head = Buffer.from([0x80 | op, 0x80 | p.length]);
        else if (p.length < 65536) { head = Buffer.alloc(4); head[0] = 0x80 | op; head[1] = 0x80 | 126; head.writeUInt16BE(p.length, 2); }
        else { head = Buffer.alloc(10); head[0] = 0x80 | op; head[1] = 0x80 | 127; head.writeBigUInt64BE(BigInt(p.length), 2); }
        const m = Buffer.from(p);
        for (let i = 0; i < m.length; i++) m[i] ^= mask[i % 4];
        sock.write(Buffer.concat([head, mask, m]));
      };
      resolve({ send: (s) => send(s), on: (h) => handlers.push(h), close: () => sock.destroy() });
    });
    req.on('error', reject);
    req.end();
  });
}

/** Start headless Firefox and open a BiDi session. Resolves { call(method, params), eval(expr), navigate(url), close() }. */
export async function launchFirefox({ width = 1440, height = 900 } = {}) {
  const profile = mkdtempSync(path.join(tmpdir(), 'ab1-ff-'));
  const port = 9300 + Math.floor(Math.random() * 500);
  const proc = spawn('firefox', ['--headless', '--no-remote', '--profile', profile, `--remote-debugging-port=${port}`, 'about:blank'], { stdio: 'ignore' });
  let ws = null;
  for (let i = 0; i < 60 && !ws; i++) {
    await new Promise((r) => setTimeout(r, 500));
    try { ws = await wsConnect(`ws://127.0.0.1:${port}/session`); } catch { /* not up yet */ }
  }
  if (!ws) { proc.kill(); throw new Error('Firefox did not start'); }
  let id = 0;
  const waiting = new Map();
  const events = [];
  ws.on((m) => {
    const j = JSON.parse(m);
    if (j.id && waiting.has(j.id)) { const [res, rej] = waiting.get(j.id); waiting.delete(j.id); j.type === 'error' ? rej(new Error(`${j.error}: ${j.message}`)) : res(j.result); }
    else events.push(j);
  });
  const call = (method, params = {}) => new Promise((res, rej) => { const i = ++id; waiting.set(i, [res, rej]); ws.send(JSON.stringify({ id: i, method, params })); setTimeout(() => waiting.has(i) && (waiting.delete(i), rej(new Error(`timeout ${method}`))), 60000); });
  await call('session.new', { capabilities: { alwaysMatch: { unhandledPromptBehavior: { default: 'accept' } } } });
  const tree = await call('browsingContext.getTree', {});
  const context = tree.contexts[0].context;
  const api = {
    call,
    context,
    async viewport(w, h) { await call('browsingContext.setViewport', { context, viewport: { width: w, height: h } }); },
    async navigate(url) { await call('browsingContext.navigate', { context, url, wait: 'complete' }); },
    /** Evaluate an expression (awaited); resolves a plain JS value. Throws on an exception. */
    async eval(expression) {
      const r = await call('script.evaluate', { expression: `(async () => { const __v = await (${expression}); return JSON.stringify(__v === undefined ? null : __v); })()`, target: { context }, awaitPromise: true, resultOwnership: 'none' });
      if (r.type === 'exception') throw new Error(r.exceptionDetails.text + ' ' + (r.exceptionDetails.exception && JSON.stringify(r.exceptionDetails.exception.value)));
      return JSON.parse(r.result.value);
    },
    async screenshot(file) {
      const r = await call('browsingContext.captureScreenshot', { context });
      (await import('node:fs')).writeFileSync(file, Buffer.from(r.data, 'base64'));
    },
    close() { try { ws.close(); } catch {} proc.kill(); },
  };
  await api.viewport(width, height);
  return api;
}
