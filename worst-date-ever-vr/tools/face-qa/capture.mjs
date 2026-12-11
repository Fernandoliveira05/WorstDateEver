#!/usr/bin/env node
/**
 * Headless capture harness for the face debug page.
 *
 * It talks to an already-running Chromium/Chrome with remote debugging (the
 * same CDP approach as tools/npc-qa/browser.mjs) and an already-running Vite
 * dev server:
 *
 *   npm run dev -- --port 5173
 *   chromium --headless=new --remote-debugging-port=9222 about:blank
 *   node tools/face-qa/capture.mjs --out /tmp/faces
 *
 * Arguments:
 *   --url        dev server root (default http://127.0.0.1:5173)
 *   --cdp        CDP endpoint (default http://127.0.0.1:9222)
 *   --out        screenshot directory (default /tmp/face-qa)
 *   --characters comma separated (default Bia,Caio,Rafa,Luiza)
 *   --poses      comma separated presets (default neutral,a,m,u,f,smile,blink)
 *   --panel      1 to show the debug panel (default 0)
 *   --cam        camera distance from the head in metres (default unset: the
 *                page's own 0.62 m close-up)
 *   --size       WxH (default 700x700)
 */
import WebSocket from 'ws';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const index = args.indexOf('--' + name);
  return index >= 0 ? args[index + 1] : fallback;
};
const baseUrl = option('url', 'http://127.0.0.1:5173').replace(/\/$/, '');
const cdp = option('cdp', 'http://127.0.0.1:9222').replace(/\/$/, '');
const out = option('out', '/tmp/face-qa');
const characters = option('characters', 'Bia,Caio,Rafa,Luiza').split(',');
const poses = option('poses', 'neutral,a,m,u,f,smile,blink').split(',');
const panel = option('panel', '0');
const cam = option('cam', '');
const [width, height] = option('size', '700x700').split('x').map(Number);

mkdirSync(out, { recursive: true });

function connect(tab) {
  const socket = new WebSocket(tab.webSocketDebuggerUrl);
  let id = 0;
  const pending = new Map();
  socket.on('message', raw => {
    const message = JSON.parse(raw.toString());
    if (!message.id || !pending.has(message.id)) return;
    const { resolve, reject } = pending.get(message.id);
    pending.delete(message.id);
    message.error ? reject(new Error(JSON.stringify(message.error))) : resolve(message.result);
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const requestId = ++id;
    pending.set(requestId, { resolve, reject });
    socket.send(JSON.stringify({ id: requestId, method, params }));
  });
  const evaluate = async expression => {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
    return result.result?.value;
  };
  return new Promise((resolve, reject) => {
    socket.once('open', () => resolve({ socket, send, evaluate }));
    socket.once('error', reject);
  });
}

for (const character of characters) {
  for (const pose of poses) {
    const url = `${baseUrl}/face-debug.html?c=${encodeURIComponent(character)}&preset=${encodeURIComponent(pose)}&panel=${panel}${cam ? `&cam=${encodeURIComponent(cam)}` : ''}`;
    const response = await fetch(`${cdp}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' });
    const tab = await response.json();
    const page = await connect(tab);
    await page.send('Runtime.enable');
    await page.send('Page.enable');
    await page.send('Emulation.setDeviceMetricsOverride', {
      width, height, deviceScaleFactor: 1, mobile: false
    });
    let ready = false;
    for (let attempt = 0; attempt < 80 && !ready; attempt++) {
      ready = await page.evaluate('!!window.__FACE_DEBUG__');
      if (!ready) await new Promise(resolve => setTimeout(resolve, 250));
    }
    if (!ready) throw new Error(`face debug page did not become ready: ${url}`);
    await new Promise(resolve => setTimeout(resolve, 500));
    const shot = await page.send('Page.captureScreenshot', { format: 'png' });
    const file = join(out, `face-${character.toLowerCase()}-${pose}.png`);
    writeFileSync(file, Buffer.from(shot.data, 'base64'));
    console.log(file);
    await page.send('Page.close').catch(() => {});
    page.socket.close();
  }
}
