/**
 * Shared CDP helpers for the live park-date QA drives (knockdown-live,
 * park-drive). Opens ?venue=picnic in an existing headless Chromium, starts the
 * date the way tools/npc-qa/browser.mjs does and waits for the warm-up.
 *
 * The page needs this branch's date server behind the Vite /api proxy
 * (DATE_SERVER_URL, with DATE_ALLOWED_ORIGINS set to the Vite origin): an older
 * server without /api/dates/park/start answers 404 and the date never opens.
 */
import WebSocket from 'ws';

export async function open(cdp, url) {
  const response = await fetch(`${cdp}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' });
  const tab = await response.json();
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
  await new Promise((resolve, reject) => {
    socket.once('open', resolve);
    socket.once('error', reject);
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const requestId = ++id;
    pending.set(requestId, { resolve, reject });
    socket.send(JSON.stringify({ id: requestId, method, params }));
  });
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', {
    width: 1280, height: 720, deviceScaleFactor: 1, mobile: false
  });
  return { socket, send, targetId: tab.id };
}

export const evaluate = async (page, expression) => {
  const result = await page.send('Runtime.evaluate', {
    expression, awaitPromise: true, returnByValue: true, userGesture: true
  });
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.text + ' ' +
      JSON.stringify(result.exceptionDetails).slice(0, 1200));
  }
  return result.result?.value;
};
export const wait = ms => new Promise(resolve => setTimeout(resolve, ms));


export async function openParkDate(baseUrl, cdp) {
  const page = await open(cdp, `${baseUrl}/?venue=picnic`);
  for (let i = 0; i < 160; i++) {
    if (await evaluate(page, '!!window.__wde?.scene')) break;
    await wait(250);
  }
  // Same start as tools/npc-qa/browser.mjs: close the menu, click into the scene.
  await evaluate(page, `(() => { window.__wde.menu?.close?.();
    const g = window.__wde.scene.object3D.getObjectByName('Menu 3D'); if (g) g.visible = false; return true; })()`);
  for (let i = 0; i < 160; i++) {
    if (await evaluate(page, '!!window.__wde?.date?.active?.()')) break;
    if (i % 8 === 0) for (const type of ['mousePressed', 'mouseReleased'])
      await page.send('Input.dispatchMouseEvent', { type, x: 640, y: 420, button: 'left', clickCount: 1 });
    await wait(250);
  }
  await evaluate(page, `(async () => {
    const { date } = window.__wde;
    for (let i = 0; date.starting() && i < 240; i++) {
      date.tick(1 / 30);
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    if (!date.active() || date.starting()) throw new Error('date did not exit warm-up');
    return true;
  })()`);
  for (let i = 0; i < 80; i++) {
    if (await evaluate(page, 'window.__wde.scene.camera.layers.mask !== (1 << 31)')) break;
    await wait(500);
  }
  return page;
}

export async function closePage(cdp, page) {
  await fetch(`${cdp}/json/close/${page.targetId}`).catch(() => {});
  page.socket.close();
}
