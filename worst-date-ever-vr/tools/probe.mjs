#!/usr/bin/env node
// Baseline probe: date-entry long tasks + night/day + date steady state.
import WebSocket from 'ws';

const page = 'http://127.0.0.1:4190/?perf';
const cdp = 'http://127.0.0.1:9222';

const targetResponse = await fetch(`${cdp}/json/new?${encodeURIComponent(page)}`, { method: 'PUT' });
const target = await targetResponse.json();
const socket = new WebSocket(target.webSocketDebuggerUrl);
let seq = 0;
const pending = new Map();
socket.on('message', raw => {
  const m = JSON.parse(raw.toString());
  if (m.id && pending.has(m.id)) {
    const { resolve, reject } = pending.get(m.id);
    pending.delete(m.id);
    m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result);
  }
});
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++seq;
  pending.set(id, { resolve, reject });
  socket.send(JSON.stringify({ id, method, params }));
});
await new Promise((res, rej) => { socket.once('open', res); socket.once('error', rej); });
await send('Runtime.enable');
await send('Page.enable');

// Wait for bedroom load.
for (let i = 0; i < 400; i++) {
  const r = await send('Runtime.evaluate', {
    expression: `!!document.getElementById('loading')?.hidden && !!document.querySelector('a-scene')?.components?.['wde-bedroom']?.bedroom`,
    returnByValue: true
  });
  if (r.result.value) break;
  if (i === 399) throw new Error('bedroom never loaded');
  await new Promise(r => setTimeout(r, 250));
}
// settle first frames
await new Promise(r => setTimeout(r, 2000));

const result = await send('Runtime.evaluate', {
  expression: `(async () => {
    const scene = document.querySelector('a-scene');
    const bedroom = scene.components['wde-bedroom'].bedroom;
    const { scenePhysics, date, root, scenery, node } = bedroom;
    const renderer = scene.renderer;
    const info = renderer.info;

    const counts = () => {
      let meshes = 0, skinned = 0, lights = 0, points = 0, spots = 0, dirs = 0, shadowLights = 0;
      scene.object3D.traverse(o => {
        if (o.isMesh) meshes++;
        if (o.isSkinnedMesh) skinned++;
        if (o.isLight) { lights++; if (o.isPointLight) points++; if (o.isSpotLight) spots++; if (o.isDirectionalLight) dirs++; if (o.castShadow) shadowLights++; }
      });
      return { meshes, skinned, lights, points, spots, dirs, shadowLights };
    };
    const stat = () => ({ drawCalls: info.render.calls, triangles: info.render.triangles, programs: info.programs?.length ?? -1, ...counts() });

    // --- measure frame CPU (bedroom idle, day) ---
    async function frameCpu(ms) {
      const samples = [];
      let prev = performance.now();
      const end = prev + ms;
      while (performance.now() < end) {
        const now = performance.now();
        samples.push(now - prev);
        prev = now;
        await new Promise(r => requestAnimationFrame(r));
      }
      samples.sort((a,b)=>a-b);
      const avg = samples.reduce((a,b)=>a+b,0)/samples.length;
      return { avg: +avg.toFixed(2), p95: +samples[Math.floor(samples.length*0.95)].toFixed(2), max: +samples.at(-1).toFixed(2), frames: samples.length };
    }

    // --- install longtask observer ---
    const longtasks = [];
    const t0 = performance.now();
    const obs = new PerformanceObserver(list => {
      for (const e of list.getEntries()) longtasks.push({ start: Math.round(e.startTime - t0), dur: Math.round(e.duration) });
    });
    obs.observe({ type: 'longtask', buffered: true });

    const out = {};
    out.bedroomDay = { frameCpu: await frameCpu(2000), stat: stat() };

    // --- night ---
    // storyTime phase mapping: use scenery.setTime directly
    const nightStat = (async () => {
      scenery.setTime(2, false);
      await new Promise(r => setTimeout(r, 1500));
      const s = { frameCpu: await frameCpu(2000), stat: stat() };
      scenery.setTime(0, false);
      await new Promise(r => setTimeout(r, 800));
      return s;
    })();
    out.night = await nightStat;

    // --- date entry ---
    longtasks.length = 0;
    const dateT0 = performance.now();
    date.start({ schemaVersion:1, phase:'exit', avatarGender:'male', preference:'all', matchId:'rafa', substance:'none' });
    // wait until venue mounts (date.active() truthy) or 60s
    const deadline = performance.now() + 60000;
    while (!date.active() && performance.now() < deadline) {
      await new Promise(r => setTimeout(r, 100));
    }
    const dateElapsed = performance.now() - dateT0;
    // let venue settle
    await new Promise(r => setTimeout(r, 3000));
    out.dateEntry = {
      elapsedMs: Math.round(dateElapsed),
      longtasks: longtasks.map(t => ({...t})),
      longtaskCount: longtasks.length,
      totalBlocking: longtasks.reduce((a,b)=>a+(b.dur>50?b.dur-50:0),0),
      maxLongTask: Math.max(0, ...longtasks.map(t=>t.dur))
    };
    // date running frame cpu
    out.dateRunning = { frameCpu: await frameCpu(3000), stat: stat() };
    // bedroom detached?
    out.structural = {
      bedroomDetached: root.parent === null,
      venueMounted: !!date.active(),
      dateGroupName: date.active()?.group?.name ?? null
    };
    obs.disconnect();
    return out;
  })()`,
  returnByValue: true, awaitPromise: true
});
if (result.exceptionDetails) {
  console.error('EXC', JSON.stringify(result.exceptionDetails).slice(0, 3000));
} else {
  console.log(JSON.stringify(result.result.value, null, 2));
}
await send('Page.close').catch(() => {});
socket.close();
process.exit(0);
