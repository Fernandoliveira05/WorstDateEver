#!/usr/bin/env node
import WebSocket from 'ws';
const page = 'http://127.0.0.1:4190/?perf';
const cdp = 'http://127.0.0.1:9222';
const targetResponse = await fetch(`${cdp}/json/new?${encodeURIComponent(page)}`, { method: 'PUT' });
const target = await targetResponse.json();
const socket = new WebSocket(target.webSocketDebuggerUrl);
let seq = 0; const pending = new Map();
socket.on('message', raw => { const m = JSON.parse(raw.toString()); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result); } });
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
    const room = document.getElementById('room');
    const bedroom = scene.components['wde-bedroom'].bedroom;
    const { scenePhysics, date, root } = bedroom;
    const count = obj => { let m=0, sk=0, l=0, v=0; obj.traverse(o=>{ if(o.isMesh){m++; if(o.visible)v++;} if(o.isSkinnedMesh)sk++; if(o.isLight)l++; }); return {meshes:m, visibleMeshes:v, skinned:sk, lights:l}; };
    const whereIs = () => ({
      rootParent: root.parent ? (root.parent.name || root.parent.type || root.parent.uuid) : null,
      rootInRoom: (() => { let f=false; room.object3D.traverse(o=>{ if(o===root)f=true; }); return f; })(),
      rootInScene: (() => { let f=false; scene.object3D.traverse(o=>{ if(o===root)f=true; }); return f; })(),
      roomCount: count(room.object3D),
      sceneCount: count(scene.object3D)
    });
    const before = whereIs();
    date.start({ schemaVersion:1, phase:'exit', avatarGender:'male', preference:'all', matchId:'rafa', substance:'none' });
    const deadline = performance.now() + 60000;
    while (!date.active() && performance.now() < deadline) await new Promise(r=>setTimeout(r,100));
    await new Promise(r=>setTimeout(r,2000));
    const venue = date.active();
    const after = whereIs();
    after.venueGroupCount = count(venue.group);
    // physics: does scenePhysics.world step during date? sample a body, call bedroom.tick, see if moved
    let physicsMoved = null;
    try {
      const body = scenePhysics.world.bodies.find(b => b.type === 2);
      if (body) {
        const p0 = [body.position.x, body.position.y, body.position.z];
        // manually step once and see
        const beforeStep = [body.position.x, body.position.y, body.position.z];
        scenePhysics.tick(1/60);
        const afterStep = [body.position.x, body.position.y, body.position.z];
        physicsMoved = { beforeStep, afterStep, tickCalledDirectly: true };
      }
    } catch (e) { physicsMoved = { error: String(e) }; }
    return { before, after, physicsMoved };
  })()`, returnByValue: true, awaitPromise: true
});
if (result.exceptionDetails) console.error('EXC', JSON.stringify(result.exceptionDetails).slice(0, 3000));
else console.log(JSON.stringify(result.result.value, null, 2));
await send('Page.close').catch(() => {}); socket.close(); process.exit(0);
