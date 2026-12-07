import assert from 'node:assert/strict';
import { close, ev, session } from './browser.mjs';

// Run Chromium with --use-fake-device-for-media-stream and
// --use-fake-ui-for-media-stream. Inject PCM into the worklet's client port;
// the websocket fixture supplies the transcription and server's order reply.
function installFixture() {
  const realFetch = window.fetch;
  window.fetch = (input, options) => {
    const path = new URL(input, location.href).pathname;
    if (path === '/v1/date/session')
      return Promise.resolve(Response.json({ sessionId: 'fixture', socketPath: '/mock-date', token: 'fixture' }));
    if (path.startsWith('/v1/date/speech/'))
      return Promise.resolve(new Response(null, { status: 404 }));
    return realFetch(input, options);
  };
  window.AudioWorkletNode = class extends GainNode {
    constructor(context) {
      super(context);
      this.port = window.orderMic = {};
    }
  };
  window.orderPackets = [];
  window.WebSocket = class extends EventTarget {
    static OPEN = 1;
    static CLOSING = 2;
    readyState = 0;
    bufferedAmount = 0;
    constructor() {
      super();
      queueMicrotask(() => { this.readyState = 1; this.dispatchEvent(new Event('open')); });
    }
    send(data) {
      if (typeof data !== 'string') {
        window.orderPackets.push({ type: 'pcm', bytes: data.byteLength });
        return;
      }
      const packet = JSON.parse(data);
      window.orderPackets.push(packet);
      if (packet.type !== 'audio.end') return;
      const { sessionId, turnId } = packet;
      const send = payload => this.onmessage?.({ data: JSON.stringify({ sessionId, turnId, ...payload }) });
      queueMicrotask(() => {
        send({ type: 'transcript.final', text: 'Pode me trazer um risoto, por favor?' });
        send({ type: 'order.accepted', itemId: 'bistro-risoto', name: 'Risoto de cogumelos', complete: true });
      });
    }
    close() { this.readyState = 3; this.onclose?.(); }
  };
}

const page = await session('?venue=bistro', `(${installFixture})()`);
try {
  const start = await ev(page.send, `(() => {
    const { date } = window.__wde, stage = date.active();
    const menu = stage.group.getObjectByName('menu');
    const point = menu.getWorldPosition(menu.position.clone());
    const held = stage.grabNear('qa-order', point, menu.quaternion.clone(), point);
    date.tick(1/30);
    const waiter = stage.group.getObjectByName('Venue actor 5');
    return { held, time: date.getView().time, phase: date.getView().session.phase, menu: stage.observe().menu,
      position: waiter.position.toArray() };
  })()`);
  assert.equal(start.held, true, JSON.stringify(start));
  assert.equal(start.menu.waiterNearby, true, JSON.stringify(start));
  const result = await ev(page.send, `(async () => {
    const { date } = window.__wde;
    const voice = date.voice();
    for (let attempt = 0; !window.orderMic?.onmessage && attempt < 120; attempt++)
      await new Promise(resolve => setTimeout(resolve, 50));
    if (!window.orderMic?.onmessage) throw new Error('worklet was not connected');
    const feed = (value, frames) => {
      for (let frame = 0; frame < frames; frame++)
        window.orderMic.onmessage({ data: new Int16Array(320).fill(value).buffer });
    };
    voice.tick(false);
    feed(6000, 25);
    if (!voice.state().recording) throw new Error('VAD did not open the turn');
    voice.tick(true);
    if (voice.state().recording || voice.state().busy) throw new Error('interrupted recording remained open');
    voice.tick(false);
    feed(6000, 30);
    for (let frame = 0; frame < 50; frame++) feed(0, 1);
    for (let step = 0; voice.state().busy && step < 120; step++)
      await new Promise(resolve => setTimeout(resolve, 25));
    const stage = date.active();
    const accepted = { orders: date.getView().orders, message: voice.state().message,
      ready: stage.observe().menu.waiterNearby, busy: voice.state().busy };
    stage.release('qa-order', false);
    const waiter = stage.group.getObjectByName('Venue actor 5');
    const tray = stage.group.getObjectByName('Pedido na bandeja');
    const milestones = [];
    let previous = '';
    let onTray = false, served = null, approachSeconds = null, visible = 0;
    for (let step = 0; step < 1200; step++) {
      date.tick(1/30);
      const item = stage.group.getObjectByName('Risoto de cogumelos');
      const activity = waiter.userData.activity;
      const parent = item?.parent?.name ?? '';
      const phase = date.getView().session.phase;
      const key = [activity, parent, phase].join('/');
      if (key !== previous) {
        milestones.push({ time: (step + 1) / 30, activity, parent, phase, position: waiter.position.toArray() });
        previous = key;
      }
      if (waiter.visible) visible++;
      if (approachSeconds === null && waiter.userData.activity === 'waiting')
        approachSeconds = (step + 1) / 30;
      if (tray.getObjectByName('Risoto de cogumelos')) onTray = true;
      if (item?.parent?.name === 'cantina-spaghetti') {
        served = { time: (step + 1) / 30, parent: item.parent.name };
        break;
      }
    }
    return { accepted, onTray, served, approachSeconds, visible, milestones,
      packets: window.orderPackets.filter(packet => packet.type !== 'pcm') };
  })()`);
  assert.deepEqual(result.accepted.orders.map(order => order.id), ['bistro-risoto']);
  assert.equal(result.accepted.busy, false);
  assert.match(result.accepted.message, /Pedido anotado · Risoto de cogumelos/);
  assert.equal(result.packets.filter(packet => packet.type === 'audio.end').length, 1);
  assert.ok(result.packets.find(packet => packet.type === 'date.context').world.menu.waiterNearby);
  assert.ok(result.approachSeconds < 9 && result.approachSeconds > 0, JSON.stringify(result));
  assert.ok(result.onTray);
  assert.equal(result.served?.parent, 'cantina-spaghetti', JSON.stringify(result));
  console.log(JSON.stringify({ approachSeconds: result.approachSeconds, served: result.served,
    acknowledgement: result.accepted.message, observedTray: result.onTray }));
} finally {
  await close(page);
}
