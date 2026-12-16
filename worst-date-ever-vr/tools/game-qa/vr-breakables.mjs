#!/usr/bin/env node
// Breakables in the playable VR game, through the real input path.
//
// IWER (?xremu=1, Quest 3 profile) in headless Chromium: enter VR with a real
// click, then for every breakable stand next to it, put the right controller
// on it, squeeze the grip, lift and either let go (drop from ~1.5 m) or swing
// and let go mid-swing (throw at the wall). Nothing calls the physics
// directly: the grab, carry, release, fracture and audio all run through the
// game loop. Records per object: grabbed, break event, fragments spawned,
// the sounds that started (decoded file, panner position vs the object) and
// a screenshot after the break.
//
//   npx vite --port 5184          (or any running build)
//   node tools/game-qa/vr-breakables.mjs [outDir] [drop|throw] [ids...]
// Env: WDE_QA_BASE (default http://localhost:5184/)
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { launchChromium, openPage, sleep } from '../perf/cdp-session.mjs';

const OUT = resolve(process.argv[2] ?? 'docs/evidence/vr-breakables');
const MODE = process.argv[3] ?? 'drop';
const IDS = process.argv.slice(4);
const BASE = process.env.WDE_QA_BASE ?? 'http://localhost:5184/';
mkdirSync(OUT, { recursive: true });
const B = `document.querySelector('a-scene').components['wde-bedroom'].bedroom`;

// Installed before the page scripts: tags decoded buffers with their file and
// logs every buffer source start with the panner it feeds and the gain on the
// way (product of GainNode values along the first path to the destination).
const AUDIO_TAP = `window.process_dbg = (prop, ph) => ({ active: prop.active, vis: prop.object.visible, held: !!prop.held,
  grab: prop.profile?.modules?.GrabProfile ? prop.profile.modules.GrabProfile.assistRadiusM : 'none', br: prop.body.boundingRadius,
  body: [prop.body.position.x, prop.body.position.y, prop.body.position.z].map(v => +v.toFixed(3)),
  palm: [ph.body.position.x, ph.body.position.y, ph.body.position.z].map(v => +v.toFixed(3)), stuck: ph.stuck, ignored: ph.ignored ? [...ph.ignored].length : null });
(() => {
  const urls = new WeakMap();
  const ab = Response.prototype.arrayBuffer;
  Response.prototype.arrayBuffer = async function () { const d = await ab.call(this); urls.set(d, this.url); return d; };
  const decode = BaseAudioContext.prototype.decodeAudioData;
  BaseAudioContext.prototype.decodeAudioData = function (data, ...rest) {
    const url = urls.get(data);
    const tag = b => { if (b && url) b.__url = url.replace(/^.*\\/assets\\//, ''); return b; };
    const r = decode.call(this, data, ...rest.map(f => typeof f === 'function' ? b => f(tag(b)) : f));
    return r?.then ? r.then(tag) : r;
  };
  const edges = new WeakMap();
  const connect = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (dest, ...rest) {
    if (dest instanceof AudioNode) { const l = edges.get(this) ?? []; l.push(dest); edges.set(this, l); }
    return connect.call(this, dest, ...rest);
  };
  window.__sounds = [];
  const start = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function (...args) {
    let panner = null, gain = 1, node = this;
    for (let i = 0; i < 24 && node; i++) {
      if (node instanceof PannerNode && !panner) panner = [node.positionX.value, node.positionY.value, node.positionZ.value];
      if (node instanceof GainNode) gain *= node.gain.value;
      node = (edges.get(node) ?? [])[0];
    }
    const b = this.buffer; let peak = 0;
    if (b) { const c = b.getChannelData(0); for (let i = 0; i < c.length; i += 7) peak = Math.max(peak, Math.abs(c[i])); }
    const ctx = this.context, l = ctx.listener;
    window.__sounds.push({ t: performance.now(), url: b?.__url ?? (b ? 'synth:' + b.duration.toFixed(2) + 's' : null),
      panner, gain: +gain.toFixed(3), peak: +peak.toFixed(3), loop: this.loop,
      listener: l.positionX ? [l.positionX.value, l.positionY.value, l.positionZ.value] : null });
    return start.apply(this, args);
  };
})();`;

const port = 9500 + Math.floor(Math.random() * 300);
const browser = await launchChromium(port, { gpu: process.env.GPU ?? 'gl', width: 1280, height: 720 });
const errors = [];
const page = await openPage(port, 'about:blank', { onLog: t => { if (/^EXCEPTION/.test(t)) errors.push(t.slice(0, 400)); } });
const ev = e => page.evaluate(e);
const gesture = e => page.send('Runtime.evaluate', { expression: e, userGesture: true, awaitPromise: true, returnByValue: true });
const report = { base: BASE, mode: MODE, at: new Date().toISOString(), objects: {}, errors };
try {
  await page.send('Page.addScriptToEvaluateOnNewDocument', { source: AUDIO_TAP });
  await page.send('Page.navigate', { url: BASE + '?xremu=1&opening=off' });
  await page.waitFor(`document.getElementById('loading')?.hidden === true && !!(${B}) && !!window.__xrDevice`, 240000, 'bedroom + IWER');
  await sleep(2000);
  await gesture(`document.getElementById('enter-vr').click()`);
  await page.waitFor(`!!window.__wde.scene.xrSession`, 30000, 'immersive session');
  await sleep(2500);
  await ev(`(() => { try { window.__wde.menu.close(); } catch {}
    const sp = ${B}.scenePhysics; window.__events = [];
    sp.events.on('catch', p => { window.__lastCatch = p.objectId; });
    const grab = sp.grab; window.__grabCalls = [];
    sp.grab = function (id, point, orientation, prop, options) { const r = grab.apply(this, arguments);
      window.__grabCalls.push({ id, prop: prop?.def?.id, remote: !!options?.remote, ok: !!r }); return r; };
    sp.events.on('impact', p => { const a = p.bodyA?.userData?.interactionId, b = p.bodyB?.userData?.interactionId;
      if (window.__watch && (a === window.__watch || b === window.__watch) && p.normalSpeed > .8) window.__events.push({ k: 'impact', t: performance.now(),
        id: a === window.__watch ? b ?? 'static' : a ?? 'static', speed: +p.normalSpeed.toFixed(2), point: p.point ? [p.point.x, p.point.y, p.point.z].map(v => +v.toFixed(2)) : null }); });
    for (const k of ['break', 'damage', 'grab', 'release', 'throw', 'latch', 'door-locked', 'door']) sp.events.on(k, p => window.__events.push({ k, t: performance.now(),
      id: p?.objectId ?? p?.id ?? p?.prop?.id ?? null, stage: p?.stage, speed: p?.normalSpeed ?? p?.impact ?? null,
      point: (p?.point ?? p?.position) ? [p.point?.x ?? p.position?.x, p.point?.y ?? p.position?.y, p.point?.z ?? p.position?.z] : null }));
    return true; })()`);

  const ids = IDS.length ? IDS : JSON.parse(await ev(`JSON.stringify([...${B}.scenePhysics.props].filter(([, p]) =>
    ['ceramic', 'glass'].includes(p.body?.material?.name) && p.active !== false).map(([id]) => id))`));
  ids.push(...(IDS.length ? [] : ['wde_132']));   // keyboard (splits in two)
  console.log('testing', MODE, ids.join(', '));

  for (const id of ids) {
    // Stand 45 cm from the object, facing -z at it, controller on the object.
    const setup = JSON.parse(await ev(`(() => {
      const T = AFRAME.THREE, w = window.__wde, d = window.__xrDevice, sp = ${B}.scenePhysics, prop = sp.props.get(${JSON.stringify(id)});
      if (!prop) return JSON.stringify({ missing: true });
      if (prop.active === false) return JSON.stringify({ inactive: true });
      const p = new T.Vector3(prop.body.position.x, prop.body.position.y, prop.body.position.z);
      const rig = w.rig.object3D;
      rig.rotation.set(0, 0, 0);
      // Walk there like the game does (head collision runs from the previous
      // head position): via the room centre, in short hops, one per frame.
      const inward = new T.Vector3(-p.x, 0, -p.z).normalize();
      const stand = new T.Vector3(p.x, 0, p.z).addScaledVector(inward, .55);
      const hops = [];
      const from = new T.Vector3(rig.position.x + d.position.x, 0, rig.position.z + d.position.z);
      const mid = new T.Vector3(0, 0, 0);
      for (const [a, b] of [[from, mid], [mid, stand]]) for (let i = 1; i <= 12; i++) hops.push(a.clone().lerp(b, i / 12));
      window.__hops = hops;
      return JSON.stringify({ at: p.toArray().map(v => +v.toFixed(3)), facing: p.z > 0 ? 1 : -1 });
    })()`));
    if (setup.missing || setup.inactive) { report.objects[id] = setup; continue; }
    await ev(`new Promise(done => { const d = window.__xrDevice, rig = window.__wde.rig.object3D; let i = 0;
      const id = setInterval(() => { const h = window.__hops[i++]; if (!h) { clearInterval(id); done(true); return; }
        rig.position.x = h.x - d.position.x; rig.position.z = h.z - d.position.z; }, 40); })`);
    // As after a teleport (stepToFloor), the physical hands start fresh.
    await ev(`${B}.scenePhysics.physicalHands.clear(); true`);
    await sleep(200);
    Object.assign(setup, JSON.parse(await ev(`(() => {
      const T = AFRAME.THREE, w = window.__wde, d = window.__xrDevice, sp = ${B}.scenePhysics, prop = sp.props.get(${JSON.stringify(id)});
      const p = new T.Vector3(prop.body.position.x, prop.body.position.y, prop.body.position.z);
      const rig = w.rig.object3D;
      // Face the object (yaw only) by turning the rig about the head.
      const head = new T.Vector3(rig.position.x + d.position.x, 0, rig.position.z + d.position.z);
      rig.rotation.set(0, Math.atan2(-(p.x - head.x), -(p.z - head.z)), 0);
      rig.position.set(head.x, 0, head.z).sub(new T.Vector3(d.position.x, 0, d.position.z).applyEuler(rig.rotation));
      rig.updateMatrixWorld(true);
      const local = rig.worldToLocal(p.clone());
      const hq = new T.Quaternion().setFromEuler(new T.Euler(-.55, 0, 0)); d.quaternion.set(hq.x, hq.y, hq.z, hq.w);
      const c = d.controllers.right;
      c.position.set(local.x, local.y + .08, local.z + .32);
      const q = new T.Quaternion().setFromEuler(new T.Euler(-.25, 0, 0));
      c.quaternion.set(q.x, q.y, q.z, q.w);
      window.__sounds.length = 0; window.__events.length = 0; window.__lastCatch = null; window.__watch = ${JSON.stringify(id)};
      return JSON.stringify({ local: local.toArray(), standGap: +head.distanceTo(new T.Vector3(p.x, 0, p.z)).toFixed(2) });
    })()`)));
    await sleep(300);
    // Move the controller so the game's palm (physical hand) sits just above
    // the object, then wait for the object to be the catch target.
    let aimed = null;
    for (let pass = 0; pass < 8; pass++) {
      aimed = JSON.parse(await ev(`(() => { const T = AFRAME.THREE, w = window.__wde, d = window.__xrDevice, sp = ${B}.scenePhysics;
        const prop = sp.props.get(${JSON.stringify(id)}), ph = sp.physicalHands.get('controller-right');
        if (!ph) return JSON.stringify({ none: true });
        const box = new T.Box3().setFromObject(prop.object);
        const reach = [.25, .18, .12, .08, .05, .03, .02, .01][${pass}];
        const head = new T.Vector3().setFromMatrixPosition(w.camera.object3D.matrixWorld);
        const toward = new T.Vector3(head.x - prop.body.position.x, 0, head.z - prop.body.position.z).normalize();
        const flat = box.max.y - box.min.y < .09 && Math.max(box.max.x - box.min.x, box.max.z - box.min.z) > .18;
        const size = box.getSize(new T.Vector3());
        // Flat things (plate, keyboard) are taken by the near edge, from just above.
        const edge = flat ? Math.max(0, Math.abs(toward.x) * size.x / 2 + Math.abs(toward.z) * size.z / 2 - .03) : 0;
        const goal = new T.Vector3(prop.body.position.x, flat ? box.max.y + .045 : prop.pull || /handle/.test(prop.def.id) || prop === sp.props.get('wde_36') ? prop.body.position.y : Math.max(box.min.y + .05, Math.min(box.max.y - .01, prop.body.position.y + .05)), prop.body.position.z).addScaledVector(toward, reach + edge);
        const palm = new T.Vector3(ph.position.x, ph.position.y, ph.position.z);
        const rig = w.rig.object3D; rig.updateMatrixWorld(true);
        const delta = rig.worldToLocal(goal.clone()).sub(rig.worldToLocal(palm.clone()));
        const c = d.controllers.right;
        if (${pass} >= ${MODE === "door" ? 2 : 4} && ph.catchTarget?.def?.id === ${JSON.stringify(id)}) return JSON.stringify({ ok: true, err: +delta.length().toFixed(3) });
        c.position.set(c.position.x + delta.x, c.position.y + delta.y, c.position.z + delta.z);
        return JSON.stringify({ err: +delta.length().toFixed(3), catch: ph.catchTarget?.def?.id ?? null, dbg: process_dbg(prop, ph) }); })()`));
      if (process.env.DEBUG) console.log('  aim', pass, JSON.stringify(aimed));
      if (aimed.ok) break;
      await sleep(250);
    }
    if (process.env.DEBUG) writeFileSync(join(OUT, `aim-${id.replace(/[^\w-]+/g, '_')}.png`), await page.screenshot());
    await ev(`window.__xrDevice.controllers.right.updateButtonValue('squeeze', 1); true`);
    await sleep(400);
    const probe = JSON.parse(await ev(`(() => { const sp = ${B}.scenePhysics, ph = sp.physicalHands.get('controller-right'), h = sp.hand.get('controller-right');
      const bp = ph?.body?.position ?? ph?.position; return JSON.stringify({ hand: h ? (h.prop?.def?.id ?? h.id ?? true) : null,
        palm: bp ? [bp.x, bp.y, bp.z].map(v => +v.toFixed(3)) : null, catch: ph?.catchTarget?.def?.id ?? null, rig: window.__wde.rig.object3D.position.toArray(), handKeys: [...sp.hand.keys()], gp: [...window.__wde.scene.xrSession.inputSources].map(s => s.handedness + ':' + (s.gamepad?.buttons?.map(b => b.value).join(',')))  }); })()`));
    let held = Boolean(probe.hand);
    let button = 'squeeze', how = 'grip';
    const result = { at: setup.at, wrongObject: held && probe.hand !== id ? probe.hand : undefined, aimed };
    if (process.env.REMOTE && held) { await ev(`window.__xrDevice.controllers.right.updateButtonValue('squeeze', 0); true`); held = false; await sleep(300); }
    if (!held || probe.hand !== id) {
      // Remote grab: step back, point the laser at it and pull the trigger.
      await ev(`window.__xrDevice.controllers.right.updateButtonValue('squeeze', 0); true`);
      await sleep(400);
      await ev(`(() => { const T = AFRAME.THREE, w = window.__wde, d = window.__xrDevice, sp = ${B}.scenePhysics, prop = sp.props.get(${JSON.stringify(id)});
        const rig = w.rig.object3D; rig.updateMatrixWorld(true);
        const box = new T.Box3().setFromObject(prop.object), size = box.getSize(new T.Vector3());
        const head = new T.Vector3().setFromMatrixPosition(w.camera.object3D.matrixWorld);
        const toward = new T.Vector3(head.x - prop.body.position.x, 0, head.z - prop.body.position.z).normalize();
        // Aim at the near rim (things stacked on top would take the ray).
        const rim = Math.max(0, Math.abs(toward.x) * size.x / 2 + Math.abs(toward.z) * size.z / 2 - .025);
        const world = new T.Vector3().copy(prop.body.position).addScaledVector(toward, rim); world.y = box.max.y - .005;
        window.__laserTarget = world.toArray();
        const target = rig.worldToLocal(world.clone());
        const from = new T.Vector3(d.position.x + .12, d.position.y - .2, d.position.z - .2);
        const q = new T.Quaternion().setFromRotationMatrix(new T.Matrix4().lookAt(from, target, new T.Vector3(0, 1, 0)));
        const c = d.controllers.right; c.position.set(from.x, from.y, from.z); c.quaternion.set(q.x, q.y, q.z, q.w); return true; })()`);
      await sleep(300);
      // The game's laser leaves the avatar's index finger, not the grip axis:
      // turn the controller until the drawn pointer aims at the target.
      for (let k = 0; k < 6; k++) {
        await ev(`(() => { const T = AFRAME.THREE, w = window.__wde, d = window.__xrDevice;
          const line = w.scene.object3D.getObjectByName('XR pointer right'); if (!line?.visible) return false;
          line.updateWorldMatrix(true, false);
          const o = new T.Vector3().setFromMatrixPosition(line.matrixWorld);
          const dir = new T.Vector3(0, 0, -1).transformDirection(line.matrixWorld);
          const want = new T.Vector3().fromArray(window.__laserTarget).sub(o).normalize();
          const fix = new T.Quaternion().setFromUnitVectors(dir, want);
          const rigQ = w.rig.object3D.getWorldQuaternion(new T.Quaternion());
          const localFix = rigQ.clone().invert().multiply(fix).multiply(rigQ);
          const c = d.controllers.right; const q = new T.Quaternion(c.quaternion.x, c.quaternion.y, c.quaternion.z, c.quaternion.w);
          q.premultiply(localFix); c.quaternion.set(q.x, q.y, q.z, q.w); return dir.angleTo(want); })()`);
        await sleep(150);
      }
      if (process.env.DEBUG) writeFileSync(join(OUT, `laser-${id.replace(/[^\w-]+/g, '_')}.png`), await page.screenshot());
      await ev(`window.__xrDevice.controllers.right.updateButtonValue('trigger', 1); true`);
      await sleep(900);
      if (process.env.DEBUG) console.log('  grabCalls', await ev(`JSON.stringify(window.__grabCalls.slice(-4))`));
      const remote = await ev(`(() => { const h = ${B}.scenePhysics.hand.get('controller-right'); return h?.prop?.def?.id ?? null; })()`);
      held = Boolean(remote); probe.hand = remote; button = 'trigger'; how = 'remote';
      if (remote && remote !== id) result.wrongObject = remote;
    }
    result.grabbed = held && probe.hand === id;
    result.how = result.grabbed ? how : null;
    if (process.env.DEBUG) console.log(id, JSON.stringify(setup), JSON.stringify(probe));
    if (held && probe.hand === id && MODE === 'door') {
      // Turn the lever: roll the controller about its pointing axis, one way
      // then the other, 55° over 0.6 s each, then let go.
      for (const sign of [1, -1]) {
        await ev(`(() => { const T = AFRAME.THREE, c = window.__xrDevice.controllers.right;
          const q0 = new T.Quaternion(c.quaternion.x, c.quaternion.y, c.quaternion.z, c.quaternion.w); let i = 0;
          const id = setInterval(() => { i++; const a = ${sign > 0 ? .96 : -1.92} * Math.min(1, i / 40);
            const q = q0.clone().multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 0, -1), a));
            c.quaternion.set(q.x, q.y, q.z, q.w); if (i >= 40) { clearInterval(id); } }, 15); return true; })()`);
        await sleep(900);
        if (process.env.DEBUG) console.log('  held', await ev(`(() => { const h = ${B}.scenePhysics.hand.get('controller-right'); if (!h) return 'none';
          const T = AFRAME.THREE; const q = h.orientation; const door = ${B}.scenePhysics.doorObject; const dq = door ? door.getWorldQuaternion(new T.Quaternion()) : new T.Quaternion();
          return JSON.stringify({ q: q && [q.x, q.y, q.z, q.w].map(v => +v.toFixed(3)), hinge: !!h.hingeGrip, twist: h.hingeGrip ? +h.hingeGrip.twist(q, dq, new T.Vector3(0, 0, 1)).toFixed(3) : null,
            c: window.__xrDevice.controllers.right.quaternion }); })()`));
        result['twist' + sign] = JSON.parse(await ev(`JSON.stringify({ narrator: document.getElementById('narrator')?.textContent ?? null,
          door: +(${B}.scenePhysics.doorOpenFraction?.() ?? NaN).toFixed(3), events: window.__events.filter(e => ['latch', 'door-locked', 'door'].includes(e.k)).map(e => e.k) })`));
        writeFileSync(join(OUT, `door-twist${sign > 0 ? 'A' : 'B'}.png`), await page.screenshot());
        await ev(`(() => { const T = AFRAME.THREE, c = window.__xrDevice.controllers.right; return true; })()`);
      }
      await ev(`window.__xrDevice.controllers.right.updateButtonValue('${button}', 0); true`);
      await sleep(500);
    } else if (held && probe.hand === id) {
      // Pull it out toward the body (clear of shelves above), then lift to
      // ~1.5 m in front of the chest: 1.2 s in all.
      await ev(`(() => { const c = window.__xrDevice.controllers.right, d = window.__xrDevice;
        const a = { x: c.position.x, y: c.position.y, z: c.position.z };
        const b = { x: a.x, y: a.y + .03, z: d.position.z - .38 };
        const e = { x: d.position.x + .05, y: 1.5, z: d.position.z - .42 };
        const lerp = (p, q, k) => [p.x + (q.x - p.x) * k, p.y + (q.y - p.y) * k, p.z + (q.z - p.z) * k];
        let i = 0; const id = setInterval(() => { i++;
          c.position.set(...(i <= 35 ? lerp(a, b, i / 35) : lerp(b, e, Math.min(1, (i - 35) / 40))));
          if (i >= 75) clearInterval(id); }, 15); return true; })()`);
      result.voiceTrace = [];
      for (let k = 0; k < 14; k++) {
        await sleep(100);
        result.voiceTrace.push(JSON.parse(await ev(`JSON.stringify((globalThis.__wdeInteractionAudio?.subscriber?.mixer?.voices ?? []).filter(v => v.gain > 0).map(v => (v.id ?? '?') + ':' + (v.kind ?? '?') + ':' + (+v.gain).toFixed(2)))`)));
      }
      if (process.env.DEBUG) { console.log('  lift', await ev(`JSON.stringify({ c: window.__xrDevice.controllers.right.position, head: window.__xrDevice.position,
        target: window.__wde.scenePhysics.physicalHands.get('controller-right')?.position, body: window.__wde.scenePhysics.physicalHands.get('controller-right')?.body.position,
        prop: window.__wde.scenePhysics.props.get(${JSON.stringify(id)}).body.position })`));
        writeFileSync(join(OUT, `lift-${id.replace(/[^\w-]+/g, '_')}.png`), await page.screenshot()); }
      await sleep(1000);
      // Step back 0.7 m (clear of the furniture) while holding it.
      await ev(`new Promise(done => { const rig = window.__wde.rig.object3D; const T = AFRAME.THREE;
        const back = new T.Vector3(0, 0, 1).applyQuaternion(rig.quaternion).setY(0).normalize().multiplyScalar(.7 / 14); let i = 0;
        const id = setInterval(() => { rig.position.add(back); if (++i >= 14) { clearInterval(id); done(true); } }, 40); })`);
      await sleep(500);
      result.voices = JSON.parse(await ev(`JSON.stringify((globalThis.__wdeInteractionAudio?.subscriber?.mixer?.voices ?? []).map(v => ({ id: v.id, kind: v.kind, gain: +(+v.gain).toFixed(3) })))`));
      result.fragmentsBefore = await ev(`${B}.scenePhysics.fragments?.length ?? 0`);
      result.liftedTo = JSON.parse(await ev(`JSON.stringify(Object.values(${B}.scenePhysics.props.get(${JSON.stringify(id)}).body.position).slice(0, 3).map(v => +(+v).toFixed(3)))`));
      if (MODE === 'throw') {
        // Swing forward and up at ~4.5 m/s for 0.2 s, letting go mid-swing.
        await ev(`(() => { const c = window.__xrDevice.controllers.right; let i = 0;
          const id = setInterval(() => { i++; c.position.set(c.position.x, c.position.y + .03, c.position.z - .065);
            if (i === 12) c.updateButtonValue('${button}', 0); if (i >= 16) clearInterval(id); }, 15); return true; })()`);
      } else {
        await ev(`window.__xrDevice.controllers.right.updateButtonValue('${button}', 0); true`);
      }
      await sleep(450);
      result.fragmentsAtImpact = (await ev(`${B}.scenePhysics.fragments?.length ?? 0`)) - (result.fragmentsBefore ?? 0);
      writeFileSync(join(OUT, `${MODE}-${id.replace(/[^\w-]+/g, '_')}-impact.png`), await page.screenshot());
      await sleep(2200);
    } else {
      await ev(`window.__xrDevice.controllers.right.updateButtonValue('squeeze', 0); window.__xrDevice.controllers.right.updateButtonValue('trigger', 0); true`);
    }
    const after = JSON.parse(await ev(`(() => { const sp = ${B}.scenePhysics, prop = sp.props.get(${JSON.stringify(id)});
      return JSON.stringify({ active: prop.active !== false, fragments: sp.fragments?.length ?? null,
        events: window.__events.map(e => ({ ...e, t: undefined })),
        sounds: window.__sounds.map(s => ({ ...s, t: Math.round(s.t - (window.__events.find(e => e.k === "grab")?.t ?? s.t)) })) }); })()`));
    Object.assign(result, after);
    const breaks = after.events.filter(e => e.k === 'break');
    result.broke = breaks.length > 0 || !after.active;
    // Distance from each one-shot's panner to the object's break point.
    const point = breaks[0]?.point ?? result.liftedTo;
    result.sounds = after.sounds.map(s => ({ url: s.url, t: s.t, loop: s.loop, gain: s.gain, peak: s.peak,
      fromBreak: s.panner && point ? +Math.hypot(s.panner[0] - point[0], s.panner[1] - point[1], s.panner[2] - point[2]).toFixed(2) : null,
      positional: !!s.panner }));
    report.objects[id] = result;
    console.log(id, JSON.stringify({ grabbed: result.grabbed, how: result.how, twistA: result.twist1, twistB: result['twist-1'], broke: result.broke, fragments: result.fragmentsAtImpact,
      sounds: result.sounds.map(s => `${s.url}${s.positional ? '@' + s.fromBreak + 'm' : '(2D)'} g${s.gain}`).join(' ; ') }));
    if (result.broke) writeFileSync(join(OUT, `${MODE}-${id.replace(/[^\w-]+/g, '_')}-after.png`), await page.screenshot());
  }
} catch (error) {
  report.fatal = String(error?.stack ?? error);
  console.error(error);
} finally {
  writeFileSync(join(OUT, `report-${MODE}.json`), JSON.stringify(report, null, 2));
  await page.close().catch(() => {});
  browser.close();
  process.exit(0);
}
