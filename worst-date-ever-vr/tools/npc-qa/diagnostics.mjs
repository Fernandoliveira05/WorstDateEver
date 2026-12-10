// Browser ragdoll diagnostics: seated idle stability, player hand hits,
// contact/self clipping probes and recovery timing. Read-only against game code.
//
// Prerequisites (same as tools/npc-qa/README.md):
//   npm run dev                     -> http://127.0.0.1:5173/
//   chromium --headless=new --remote-debugging-port=9222 ...
// Then: node tools/npc-qa/diagnostics.mjs
// Override with QA_BASE, QA_CDP and QA_EVIDENCE (for a private port/temp dir).
import WebSocket from 'ws';
import fs from 'node:fs';
import path from 'node:path';

const CDP = process.env.QA_CDP ?? 'http://127.0.0.1:9222';
const BASE = process.env.QA_BASE ?? 'http://127.0.0.1:5173/';
const OUT = process.env.QA_EVIDENCE ?? path.resolve('docs/evidence/ragdoll/diagnostics');
const DEBUG_URL = '?venue=bistro&debug=ragdoll';
fs.mkdirSync(OUT, { recursive: true });

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function open(url) {
  const r = await fetch(`${CDP}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' });
  const target = await r.json();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  let id = 0;
  const pending = new Map();
  const logs = [];
  ws.on('message', raw => {
    const m = JSON.parse(raw.toString());
    if (m.id && pending.has(m.id)) {
      const q = pending.get(m.id);
      pending.delete(m.id);
      m.error ? q.reject(new Error(JSON.stringify(m.error))) : q.resolve(m.result);
      return;
    }
    if (m.method === 'Runtime.consoleAPICalled') {
      logs.push({ type: 'console', text: m.params.args.map(a => a.value ?? a.description ?? '').join(' ') });
    }
    if (m.method === 'Runtime.exceptionThrown') {
      logs.push({ type: 'exception', text: JSON.stringify(m.params.exceptionDetails).slice(0, 1200) });
    }
  });
  await new Promise((resolve, reject) => { ws.once('open', resolve); ws.once('error', reject); });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const messageId = ++id;
    pending.set(messageId, { resolve, reject });
    ws.send(JSON.stringify({ id: messageId, method, params }));
  });
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  return { ws, send, logs, targetId: target.id };
}

async function evaluate(send, expression) {
  const result = await send('Runtime.evaluate', {
    expression, awaitPromise: true, returnByValue: true, userGesture: true
  });
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.text + ' ' + JSON.stringify(result.exceptionDetails).slice(0, 1600));
  }
  return result.result?.value;
}

async function session() {
  const t0 = Date.now();
  const page = await open(BASE + DEBUG_URL);
  let ready = false;
  for (let i = 0; i < 200; i++) {
    if (await evaluate(page.send, '!!window.__wde')) { ready = true; break; }
    await sleep(250);
  }
  if (!ready) throw new Error('window.__wde did not appear');
  await evaluate(page.send, `(()=>{window.__wde.menu?.close?.();const g=window.__wde.scene.object3D.getObjectByName('Menu 3D');if(g)g.visible=false;return true})()`);
  await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 640, y: 420, button: 'left', clickCount: 1 });
  await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 640, y: 420, button: 'left', clickCount: 1 });
  let active = false;
  for (let i = 0; i < 200; i++) {
    if (await evaluate(page.send, '!!window.__wde.date.active()')) { active = true; break; }
    await sleep(250);
  }
  if (!active) throw new Error('date stage did not become active');
  const loadedMs = Date.now() - t0;
  // Keep the A-Frame loop out of the way; every measured step is an explicit
  // date tick so simulation time and wall time do not drift together.
  await evaluate(page.send, `(async () => {
    const { date, scene } = window.__wde;
    for (let i = 0; date.starting() && i < 120; i++) {
      date.tick(1/30);
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    if (date.starting()) throw new Error('date did not exit warm-up');
    scene.pause();
    scene.renderer.setAnimationLoop(null);
    for (let i = 0; i < 420; i++) date.tick(1/30);
  })()`);
  await evaluate(page.send, helpers);
  const info = await evaluate(page.send, `(()=>{const a=window.__wde.date.active();const np=a.npcPhysics;np.setDebug(true);const r=np.diagnosticRig(0);
    const actor=a.group.getObjectByName('Venue actor 0');
    return {phase:window.__wde.date.getView().session.phase,worldTime:+np.world.time.toFixed(3),rigs:np.rigs.size,
      state:r?.state ?? 'animation',seated:r?.seated ?? Boolean(actor.userData.activity?.startsWith('seated')),sensors:np.debugSensors().length,viewer:window.__wde.camera.object3D.getWorldPosition(new AFRAME.THREE.Vector3()).toArray(),
      actor:actor.position.toArray(),debug:np.debugState().enabled};})()`);
  return { page, loadedMs, info };
}

const helpers = `window.__qa = (() => {
  const active = () => window.__wde.date.active();
  const np = () => active().npcPhysics;
  const rig = () => [...np().rigs.values()][0];
  const r2 = v => Math.round(v * 10000) / 10000;
  const vec = v => [r2(v.x), r2(v.y), r2(v.z)];

  function bodyName(body) {
    const ud = body.userData ?? {};
    if (ud.ragdollKey) return 'ragdoll:' + ud.ragdollKey;
    if (ud.hand) return 'hand:' + ud.hand;
    if (ud.prop) return 'prop:' + (ud.prop.id ?? '?');
    if (ud.seatAnchor) return 'seat-anchor';
    if (ud.soundMaterial) return 'static:' + ud.soundMaterial;
    if (body.shapes?.some(s => s.constructor.name.includes('Plane'))) return 'ground-plane';
    return (body.mass === 0 ? 'static' : 'dynamic') + ':' + (body.id ?? '?');
  }

  function lowest(body) {
    let min = Infinity;
    for (const shape of body.shapes ?? []) {
      if (shape.halfExtents) {
        const h = shape.halfExtents;
        for (const sx of [-h.x, h.x]) for (const sy of [-h.y, h.y]) for (const sz of [-h.z, h.z]) {
          const p = body.quaternion.vmult({ x: sx + (shape.offset?.x ?? 0), y: sy + (shape.offset?.y ?? 0), z: sz + (shape.offset?.z ?? 0) });
          min = Math.min(min, body.position.y + p.y);
        }
      } else if (shape.radius != null) {
        const halfHeight = shape.height ? shape.height / 2 : shape.radius;
        min = Math.min(min, body.position.y - halfHeight);
      }
    }
    return min;
  }

  function sample() {
    const r = rig(); const w = np().world;
    if (!r) {
      const a = active(); const actor = a.group.getObjectByName('Venue actor 0');
      const bone = name => actor.getObjectByName(name)?.getWorldPosition(new AFRAME.THREE.Vector3());
      const head = bone('Head'), chest = bone('Chest'), hips = bone('Hips'), foot = bone('FootL');
      return { t: r2(w.time), state: 'animation', stateTime: 0,
        seated: Boolean(actor.userData.activity?.startsWith('seated')), muscles: false,
        muscle: 0, instability: 0, fastest: 0, comOffset: 0, supportRadius: 0, overSupport: 0,
        pelvis: vec(hips), chest: vec(chest), head: vec(head), footL: vec(foot),
        refErr: null, shapeMinY: null, shapeMinKey: null, aabbMinY: null, aabbMinKey: null,
        maxAngular: 0, maxAngularKey: null, envGap: null, envPair: null, selfGap: null,
        selfPair: null, deepEnv: 0, deepSelf: 0, ragContacts: 0, penetratingContacts: 0,
        seatAttached: false, animationOnly: true };
    }
    let shapeMin = Infinity, shapeKey = null, aabbMin = Infinity, aabbKey = null;
    let maxAngular = 0, angularKey = null;
    const ref = {};
    for (const entry of r.entries) {
      const lo = lowest(entry.body);
      if (lo < shapeMin) { shapeMin = lo; shapeKey = entry.key; }
      entry.body.updateAABB();
      if (entry.body.aabb.lowerBound.y < aabbMin) { aabbMin = entry.body.aabb.lowerBound.y; aabbKey = entry.key; }
      const spin = entry.body.angularVelocity.length();
      if (spin > maxAngular) { maxAngular = spin; angularKey = entry.key; }
      if (['pelvis', 'chest', 'head', 'handL', 'footL'].includes(entry.key)) {
        ref[entry.key] = entry.body.position.distanceTo(entry.targetPos);
      }
    }
    let envGap = Infinity, envPair = null, selfGap = Infinity, selfPair = null;
    let deepEnv = 0, deepSelf = 0, contacts = 0, ragContacts = 0;
    for (const eq of w.contacts ?? []) {
      const ka = eq.bi.userData?.ragdollKey, kb = eq.bj.userData?.ragdollKey;
      if (!ka && !kb) continue;
      ragContacts++;
      const pa = { x: eq.bi.position.x + eq.ri.x, y: eq.bi.position.y + eq.ri.y, z: eq.bi.position.z + eq.ri.z };
      const pb = { x: eq.bj.position.x + eq.rj.x, y: eq.bj.position.y + eq.rj.y, z: eq.bj.position.z + eq.rj.z };
      const gap = (pb.x - pa.x) * eq.ni.x + (pb.y - pa.y) * eq.ni.y + (pb.z - pa.z) * eq.ni.z;
      if (gap < -1e-6) contacts++;
      if (ka && kb) {
        if (gap < selfGap) { selfGap = gap; selfPair = ka + '/' + kb; }
        if (gap < -0.02) deepSelf++;
      } else {
        if (gap < envGap) { envGap = gap; envPair = (ka || kb) + '/' + bodyName(ka ? eq.bj : eq.bi); }
        if (gap < -0.02) deepEnv++;
      }
    }
    const com = r.com, support = r.support.centre;
    const offset = Math.hypot(com.x - support.x, com.z - support.z);
    return {
      t: r2(w.time), state: r.state, stateTime: r2(r.stateTime), seated: r.seated,
      muscles: r.musclesEnabled, muscle: r2(r.muscle), instability: r2(r.instability),
      fastest: r2(r.fastest ?? 0), comOffset: r2(offset), supportRadius: r.support.radius,
      overSupport: r2(Math.max(0, offset - r.supportRadius)),
      pelvis: vec(r.byKey.get('pelvis').body.position), chest: vec(r.byKey.get('chest').body.position),
      head: vec(r.byKey.get('head').body.position), footL: vec(r.byKey.get('footL').body.position),
      refErr: Object.fromEntries(Object.entries(ref).map(([k, v]) => [k, r2(v)])),
      shapeMinY: r2(shapeMin), shapeMinKey: shapeKey, aabbMinY: r2(aabbMin), aabbMinKey: aabbKey,
      maxAngular: r2(maxAngular), maxAngularKey: angularKey,
      envGap: Number.isFinite(envGap) ? r2(envGap) : null, envPair,
      selfGap: Number.isFinite(selfGap) ? r2(selfGap) : null, selfPair,
      deepEnv, deepSelf, ragContacts, penetratingContacts: contacts,
      seatAttached: Boolean(r.seatAnchor?.attached)
    };
  }

  function tick(n = 1) {
    const d = window.__wde.date;
    for (let i = 0; i < n; i++) d.tick(1 / 30);
  }

  function run(n, opts = {}) {
    const r = rig();
    const start = sample();
    const p0 = r.byKey.get('pelvis').body.position.clone();
    const h0 = r.byKey.get('head').body.position.clone();
    const c0 = r.byKey.get('chest').body.position.clone();
    const transitions = [];
    const series = [];
    let lastState = start.state, settled = 0, maxPelvis = 0, maxHead = 0, maxChest = 0;
    let maxComOffset = 0, maxInstability = 0, maxAngular = 0, maxFastest = 0;
    let minShapeY = Infinity, minShapeKey = null, minEnvGap = Infinity, minEnvPair = null;
    let minSelfGap = Infinity, minSelfPair = null, deepEnv = 0, deepSelf = 0;
    let breakTick = null;
    for (let i = 0; i < n; i++) {
      tick(1);
      const s = sample();
      maxPelvis = Math.max(maxPelvis, Math.hypot(s.pelvis[0] - p0.x, s.pelvis[1] - p0.y, s.pelvis[2] - p0.z));
      maxHead = Math.max(maxHead, Math.hypot(s.head[0] - h0.x, s.head[1] - h0.y, s.head[2] - h0.z));
      maxChest = Math.max(maxChest, Math.hypot(s.chest[0] - c0.x, s.chest[1] - c0.y, s.chest[2] - c0.z));
      maxComOffset = Math.max(maxComOffset, s.comOffset);
      maxInstability = Math.max(maxInstability, s.instability);
      maxAngular = Math.max(maxAngular, s.maxAngular);
      maxFastest = Math.max(maxFastest, s.fastest);
      if (s.shapeMinY < minShapeY) { minShapeY = s.shapeMinY; minShapeKey = s.shapeMinKey; }
      if (s.envGap != null && s.envGap < minEnvGap) { minEnvGap = s.envGap; minEnvPair = s.envPair; }
      if (s.selfGap != null && s.selfGap < minSelfGap) { minSelfGap = s.selfGap; minSelfPair = s.selfPair; }
      deepEnv = Math.max(deepEnv, s.deepEnv);
      deepSelf = Math.max(deepSelf, s.deepSelf);
      if (s.state !== lastState) {
        transitions.push({ tick: i, t: s.t, from: lastState, to: s.state,
          pelvis: s.pelvis, head: s.head, stateTime: s.stateTime });
        lastState = s.state;
        settled = 0;
      }
      if (i % 15 === 0 || s.state !== lastState) series.push({ tick: i, t: s.t, state: s.state,
        pelvis: s.pelvis, head: s.head, footL: s.footL, instability: s.instability,
        shapeMinY: s.shapeMinY, envGap: s.envGap, selfGap: s.selfGap });
      if (opts.stopAfterSeated && s.state === 'seated') {
        settled++;
        if (settled >= (opts.settleTicks ?? 45)) { breakTick = i; break; }
      }
    }
    const end = sample();
    return {
      start, end, transitions, series, breakTick,
      maxPelvisDisplacement: r2(maxPelvis), maxHeadDisplacement: r2(maxHead),
      maxChestDisplacement: r2(maxChest), maxComOffset: r2(maxComOffset),
      maxInstability: r2(maxInstability), maxAngular: r2(maxAngular), maxFastest: r2(maxFastest),
      minShapeY: r2(minShapeY), minShapeKey, minEnvGap: Number.isFinite(minEnvGap) ? r2(minEnvGap) : null,
      minEnvPair, minSelfGap: Number.isFinite(minSelfGap) ? r2(minSelfGap) : null, minSelfPair,
      deepEnv, deepSelf, durationTicks: breakTick ?? n
    };
  }

  function swipe(speed, steps) {
    const r = rig(), physics = np();
    const actor = active().group.getObjectByName('Venue actor 0');
    const chest = r ? r.byKey.get('chest').body.position :
      actor.getObjectByName('Chest').getWorldPosition(new AFRAME.THREE.Vector3());
    const camera = window.__wde.camera.object3D.getWorldPosition(new AFRAME.THREE.Vector3());
    let dx = camera.x - chest.x, dz = camera.z - chest.z;
    const length = Math.hypot(dx, dz) || 1;
    dx /= length; dz /= length;
    steps = Math.max(2, steps ?? Math.round(speed / 1.5));
    const stepDistance = speed / 30;
    const total = stepDistance * steps;
    const start = { x: chest.x + dx * (total + 0.06), y: chest.y + 0.05,
      z: chest.z + dz * (total + 0.06) };
    const end = { x: chest.x + dx * 0.06, y: chest.y + 0.05, z: chest.z + dz * 0.06 };
    physics.handContact('qa', new AFRAME.THREE.Vector3(start.x, start.y, start.z), 1 / 30);
    const firstEventIndex = physics.events.length;
    const startTime = physics.world.time;
    const rows = [];
    let firstEvent = null;
    for (let i = 1; i <= steps + 4; i++) {
      const f = Math.min(1, i / steps);
      const point = { x: start.x + (end.x - start.x) * f, y: start.y + (end.y - start.y) * f,
        z: start.z + (end.z - start.z) * f };
      const kind = physics.handContact('qa', new AFRAME.THREE.Vector3(point.x, point.y, point.z), 1 / 30);
      tick(1);
      const s = sample();
      const hand = [...physics.hands.values()].find(h => h.id === 'qa');
      if (!firstEvent && physics.events.length > firstEventIndex) {
        const ev = physics.events[physics.events.length - 1];
        firstEvent = { tick: i, t: s.t, part: ev.part, impulse: r2(ev.impulse),
          severity: r2(ev.severity), kind: ev.kind, source: ev.source,
          latencyMs: r2((s.t - startTime) * 1000) };
      }
      rows.push({ i, kind, handSpeed: r2(hand?.speed ?? 0), handPos: hand ? vec(hand.body.position) : null,
        target: [r2(point.x), r2(point.y), r2(point.z)], state: s.state, t: s.t,
        chest: s.chest, head: s.head, pelvis: s.pelvis });
    }
    physics.handContact('qa', null, 1 / 30);
    return { requestedSpeed: speed, steps, start, end, rows, firstEvent,
      events: physics.events.slice(firstEventIndex).map(ev => ({ part: ev.part,
        impulse: r2(ev.impulse), severity: r2(ev.severity), kind: ev.kind, source: ev.source })),
      startTime: r2(startTime), endTime: r2(physics.world.time) };
  }

  function render() {
    const s = window.__wde.scene;
    s.renderer.render(s.object3D, s.camera);
    return true;
  }

  return { active, np, rig, sample, tick, run, swipe, render };
})();`;

async function screenshot(page, dir, name) {
  fs.mkdirSync(dir, { recursive: true });
  await evaluate(page.send, 'window.__qa.render()');
  const shot = await page.send('Page.captureScreenshot', { format: 'png' });
  const file = path.join(dir, name + '.png');
  fs.writeFileSync(file, Buffer.from(shot.data, 'base64'));
  return file;
}

async function close(page) {
  try { await fetch(`${CDP}/json/close/${page.targetId}`, { signal: AbortSignal.timeout(3000) }); }
  finally { page.ws.close(); }
}

const results = { meta: { startedAt: new Date().toISOString(), cdp: CDP, base: BASE, out: OUT }, idle: null, hits: {} };

// ---------- seated idle ----------
{
  const { page, loadedMs, info } = await session();
  const dir = path.join(OUT, 'idle');
  await screenshot(page, dir, '000-start');
  const before = await evaluate(page.send, 'window.__qa.sample()');
  const started = Date.now();
  const run = info.rigs ? await evaluate(page.send, 'window.__qa.run(600)') : { animationOnly: true };
  const wallMs = Date.now() - started;
  const after = await evaluate(page.send, 'window.__qa.sample()');
  await screenshot(page, dir, '020-end');
  results.idle = { loadedMs, info, before, after, run, wallMs,
    simSeconds: Math.round((after.t - before.t) * 1000) / 1000,
    evidence: [path.join(dir, '000-start.png'), path.join(dir, '020-end.png')] };
  console.log('idle', JSON.stringify({ state: after.state, seated: after.seated,
    drift: run.maxPelvisDisplacement, maxHead: run.maxHeadDisplacement,
    refErr: after.refErr, minShapeY: run.minShapeY, minEnvGap: run.minEnvGap,
    minSelfGap: run.minSelfGap, maxAngular: run.maxAngular }));
  await close(page);
}

// ---------- player hand hits + clipping + recovery ----------
for (const [label, speed, steps] of [['tap', 1.5, 8], ['push', 3.0, 4], ['slap', 5.0, 2], ['punch', 8.0, 2]]) {
  const { page, loadedMs, info } = await session();
  const dir = path.join(OUT, 'hit-' + label);
  await screenshot(page, dir, '000-idle');
  const before = await evaluate(page.send, 'window.__qa.sample()');
  const started = Date.now();
  const swipe = await evaluate(page.send, `window.__qa.swipe(${speed}, ${steps})`);
  await screenshot(page, dir, '010-contact');
  const afterHit = await evaluate(page.send, 'window.__qa.sample()');
  const wallSwipe = Date.now() - started;
  const runStarted = Date.now();
  const recovery = await evaluate(page.send, 'window.__qa.run(900,{stopAfterSeated:true,settleTicks:45})');
  const wallRecovery = Date.now() - runStarted;
  const after = await evaluate(page.send, 'window.__qa.sample()');
  await screenshot(page, dir, '020-recovered');
  results.hits[label] = { label, speed, loadedMs, info, before, swipe, afterHit, recovery, after,
    wallSwipeMs: wallSwipe, wallRecoveryMs: wallRecovery,
    simHitSeconds: Math.round((swipe.endTime - swipe.startTime) * 1000) / 1000,
    simRecoverySeconds: Math.round((after.t - afterHit.t) * 1000) / 1000,
    evidence: ['000-idle.png', '010-contact.png', '020-recovered.png'].map(f => path.join(dir, f)) };
  const first = swipe.firstEvent;
  const transitions = recovery.transitions.map(t => t.to + '@' + t.t + 's');
  console.log('hit', label, JSON.stringify({ firstEvent: first, stateAfterHit: afterHit.state,
    transitions, total: after.t, maxPelvis: recovery.maxPelvisDisplacement,
    maxHead: recovery.maxHeadDisplacement, final: after.state, finalPelvis: after.pelvis,
    seatAttached: after.seatAttached, minShapeY: recovery.minShapeY,
    minEnvGap: recovery.minEnvGap, minSelfGap: recovery.minSelfGap,
    deepEnv: recovery.deepEnv, deepSelf: recovery.deepSelf }));
  await close(page);
}

results.meta.finishedAt = new Date().toISOString();
fs.writeFileSync(path.join(OUT, 'diagnostics.json'), JSON.stringify(results, null, 2));
console.log('wrote', path.join(OUT, 'diagnostics.json'));
