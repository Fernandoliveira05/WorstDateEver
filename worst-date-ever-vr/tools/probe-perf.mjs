#!/usr/bin/env node
import WebSocket from 'ws';
const page = 'http://127.0.0.1:4190/?perf';
const cdp = 'http://127.0.0.1:9222';
const targetResponse = await fetch(`${cdp}/json/new?${encodeURIComponent(page)}`, { method: 'PUT' });
const target = await targetResponse.json();
const socket = new WebSocket(target.webSocketDebuggerUrl);
let seq = 0; const pending = new Map();
const consoleLogs = [];
socket.on('message', raw => {
  const m = JSON.parse(raw.toString());
  if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result); return; }
  if (m.method === 'Runtime.consoleAPICalled') {
    const text = m.params.args.map(a => a.value ?? a.description ?? '').join(' ');
    if (text.includes('venue-perf') || text.includes('[wde perf]')) consoleLogs.push(text);
  }
});
const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); socket.send(JSON.stringify({ id, method, params })); });
await new Promise((res, rej) => { socket.once('open', res); socket.once('error', rej); });
await send('Runtime.enable'); await send('Page.enable');
for (let i = 0; i < 400; i++) {
  const r = await send('Runtime.evaluate', { expression: `!!document.getElementById('loading')?.hidden && !!document.querySelector('a-scene')?.components?.['wde-bedroom']?.bedroom`, returnByValue: true });
  if (r.result.value) break; if (i === 399) throw new Error('never loaded');
  await new Promise(r => setTimeout(r, 250));
}
await new Promise(r => setTimeout(r, 2000));
const result = await send('Runtime.evaluate', {
  expression: `(async () => {
    const scene = document.querySelector('a-scene');
    const bedroom = scene.components['wde-bedroom'].bedroom;
    const longtasks = [];
    const t0 = performance.now();
    const obs = new PerformanceObserver(list => { for (const e of list.getEntries()) longtasks.push({ start: Math.round(e.startTime - t0), dur: Math.round(e.duration) }); });
    obs.observe({ type: 'longtask', buffered: true });
    bedroom.date.start({ schemaVersion:1, phase:'exit', avatarGender:'male', preference:'all', matchId:'rafa', substance:'none' });
    const deadline = performance.now() + 60000;
    while (!bedroom.date.active() && performance.now() < deadline) await new Promise(r=>setTimeout(r,100));
    obs.disconnect();
    return { longtasks, maxLongTask: Math.max(0,...longtasks.map(t=>t.dur)), totalBlocking: longtasks.reduce((a,b)=>a+(b.dur>50?b.dur-50:0),0) };
  })()`, returnByValue: true, awaitPromise: true
});
if (result.exceptionDetails) console.error('EXC', JSON.stringify(result.exceptionDetails).slice(0, 2000));
else console.log('LONGTASKS', JSON.stringify(result.result.value));
console.log('--- venue-perf marks ---');
console.log(consoleLogs.join('\n'));
await send('Page.close').catch(() => {}); socket.close(); process.exit(0);
