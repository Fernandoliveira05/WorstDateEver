#!/usr/bin/env node
// Scratch REPL for live QA: `open <url>` prints a target id; `eval <id> <file|expr>`
// evaluates in that tab; `shot <id> <png>` captures it; `close <id>`.
import WebSocket from 'ws';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
const [cmd, a, b] = process.argv.slice(2);
const cdp = process.env.CDP ?? 'http://127.0.0.1:9241';
const connect = async id => {
  const list = await (await fetch(cdp + '/json/list')).json();
  const tab = list.find(t => t.id === id);
  const socket = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise(r => socket.once('open', r));
  let n = 0; const pending = new Map();
  socket.on('message', raw => { const m = JSON.parse(raw); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    else if (process.env.LOGS && m.method === 'Runtime.consoleAPICalled') console.error('[console]', m.params.type, m.params.args.map(x => x.value ?? x.description).join(' ').slice(0, 300)); });
  const send = (method, params = {}) => new Promise(r => { const i = ++n; pending.set(i, r); socket.send(JSON.stringify({ id: i, method, params })); });
  return { socket, send };
};
if (cmd === 'open') {
  const tab = await (await fetch(`${cdp}/json/new?${encodeURIComponent(a)}`, { method: 'PUT' })).json();
  const p = await connect(tab.id);
  await p.send('Emulation.setDeviceMetricsOverride', { width: 960, height: 540, deviceScaleFactor: 1, mobile: false });
  console.log(tab.id); p.socket.close();
} else if (cmd === 'eval') {
  const p = await connect(a);
  if (process.env.LOGS) await p.send('Runtime.enable');
  const expression = existsSync(b) ? readFileSync(b, 'utf8') : b;
  const r = await p.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
  if (process.env.LOGS) await new Promise(r => setTimeout(r, Number(process.env.LOGS) || 0));
  console.log(JSON.stringify(r.result?.exceptionDetails ? r.result.exceptionDetails : r.result?.result?.value, null, 1));
  p.socket.close();
} else if (cmd === 'shot') {
  const p = await connect(a);
  const r = await p.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(b, Buffer.from(r.result.data, 'base64')); console.log(b); p.socket.close();
} else if (cmd === 'click') {
  const p = await connect(a); const [x, y] = b.split(',').map(Number);
  for (const type of ['mousePressed', 'mouseReleased']) await p.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
  p.socket.close();
} else if (cmd === 'close') { await fetch(`${cdp}/json/close/${a}`); }
process.exit(0);
