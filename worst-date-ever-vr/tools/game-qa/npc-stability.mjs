#!/usr/bin/env node
// NPC stability audit: per-frame motion of every venue NPC, measured headless.
//
//   npm run build -- --outDir dist-npc
//   node tools/game-qa/npc-stability.mjs dist-npc out.json [bistro bar sushi picnic]
//
// The live A-Frame loop is detached from the date coordinator and the venue is
// stepped at a fixed 1/72 s (the Quest refresh rate) so every run is
// deterministic. After each frame the harness records, for every NPC: root
// world position and yaw, hips/foot/toe joint world positions, whether a
// cannon-es ragdoll rig owns the body (and its state) and the navigation
// state. Scenarios:
//   arrival     the date walks in and sits (plus whoever is walking)
//   idle        10 s of the seated dialogue with no player input
//   hover       a tracked hand held still (1 mm tremor) 10 cm in front of the
//               date's chest, then near a seated extra
//   rest        the hand resting on the date's shoulder (light overlap)
//   slap        a 4 m/s open-hand swipe through the date's head: the
//               knock-down path must still engage (regression check)
// Metrics are computed in Node from the raw frames; see summarise().
// Only one headless Chromium runs at a time and it is always closed.
import { writeFileSync } from 'node:fs';
import { freePort } from './lib/harness.mjs';
import { launchChromium, openPage, serveDist, sleep } from '../perf/cdp-session.mjs';

const [dist = 'dist-npc', out = 'npc-stability.json', ...venueArgs] = process.argv.slice(2);
const venues = venueArgs.length ? venueArgs : ['bistro', 'bar', 'sushi', 'picnic'];
const DT = 1 / 72;

function stubVoice() {
  const fetch = window.fetch.bind(window);
  window.fetch = (input, options) => {
    const url = String(input?.url ?? input);
    if (/\/speech\/|\/v1\/date\//.test(url)) return Promise.reject(new Error('qa: no voice server'));
    return fetch(input, options);
  };
}

// Runs in the page. Installs window.__npcqa.
function installRecorder(dt) {
  const THREE = AFRAME.THREE;
  const coordinator = __wde.date;
  const tick = coordinator.tick.bind(coordinator);
  // Detach the rAF-driven loop: from here on only the harness advances time.
  coordinator.tick = () => {};
  __wde.scene.renderer.render = () => {};
  const stage = coordinator.active();
  const characters = stage.npcs();
  const physics = stage.npcPhysics;
  const names = ['date', 'restroom_guest', 'diner', 'companion', 'entry_or_staff', 'waiter', 'visitor'];
  const p = new THREE.Vector3(), q = new THREE.Quaternion(), e = new THREE.Euler();
  const ray = new THREE.Raycaster();
  const down = new THREE.Vector3(0, -1, 0);
  // Floor candidates: every visible mesh that is not part of an NPC.
  const actorRoots = new Set(characters.map(c => c.actor));
  const isActorMesh = object => { for (let o = object; o; o = o.parent) if (actorRoots.has(o)) return true; return false; };
  let floorMeshes = null;
  const floorCache = new Map();
  function floorAt(x, z) {
    const key = Math.round(x * 20) + ',' + Math.round(z * 20);
    if (floorCache.has(key)) return floorCache.get(key);
    floorMeshes ??= (() => { const list = []; stage.group.traverse(o => {
      if (o.isMesh && !o.isSkinnedMesh && o.visible && !isActorMesh(o)) list.push(o); }); return list; })();
    // Walkable ground only: start just above the floor so chair rungs, foot
    // rests and table bases are not mistaken for it (park terrain varies by a
    // few cm, so 10 cm of head room is enough).
    ray.set(p.set(x, .10, z), down);
    ray.far = .5;
    const hits = ray.intersectObjects(floorMeshes, false);
    const y = hits.length ? hits[0].point.y : 0;
    floorCache.set(key, y);
    return y;
  }
  const bone = (c, ...keys) => keys.map(k => c.bones[k]).find(Boolean);
  const world = node => node ? (node.getWorldPosition(p), [p.x, p.y, p.z]) : null;
  let frame = 0;
  let hand = null;
  // Count every physical contact event (and the social reactions they cause).
  const impactLog = [];
  const events = physics.events;
  const push = events.push;
  events.push = function (...items) {
    for (const item of items) impactLog.push({ frame, npc: characters.indexOf(item.character), kind: item.kind,
      part: item.part, source: item.source, impulse: +item.impulse.toFixed(3) });
    return push.apply(this, items);
  };
  function record(scenario) {
    const rows = [];
    for (const [index, c] of characters.entries()) {
      const actor = c.actor;
      if (!actor.visible) { rows.push(null); continue; }
      actor.updateMatrixWorld(true);
      actor.getWorldQuaternion(q);
      e.setFromQuaternion(q, 'YXZ');
      const rig = physics.rigs.get(c);
      const nav = c.navigation ?? {};
      const footL = world(bone(c, 'FootL')), footR = world(bone(c, 'FootR'));
      const toeL = world(bone(c, 'ToeL', 'FootLend')), toeR = world(bone(c, 'ToeR', 'FootRend'));
      const feet = [footL, footR, toeL, toeR].filter(Boolean);
      const lowest = feet.reduce((a, b) => b[1] < a[1] ? b : a, feet[0] ?? [0, 0, 0]);
      rows.push({
        root: world(actor), yaw: e.y, hips: world(bone(c, 'Hips')), head: world(bone(c, 'Head')),
        footL, footR, toeL, toeR,
        floor: floorAt(lowest[0], lowest[2]), lowestFoot: lowest[1],
        rig: rig ? rig.state : null,
        returning: c.physicsOwned ? 'owned' : null,
        activity: actor.userData.activity ?? null,
        walking: Boolean(c.walking),
        goalDistance: nav.goalX == null ? null : Math.hypot(actor.position.x - nav.goalX, actor.position.z - nav.goalZ),
        nav: { arrived: nav.arrived ?? null, snapped: Boolean(nav.snapped), recovering: Boolean(nav.recovery?.target),
          path: nav.recovery?.path?.length ?? 0 }
      });
    }
    return { frame: frame++, scenario, phase: coordinator.getView()?.session.phase, hand: hand && [hand.x, hand.y, hand.z], rows };
  }
  let seed = 11;
  const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  const chestOf = c => (bone(c, 'Chest', 'Torso') ?? bone(c, 'Hips')).getWorldPosition(new THREE.Vector3());
  const forwardOf = c => new THREE.Vector3(0, 0, 1).applyQuaternion(c.actor.getWorldQuaternion(new THREE.Quaternion())).setY(0).normalize();
  // A hand target generator per frame (or null for no hand).
  function handPlan(kind, target) {
    const c = characters[target];
    if (!c?.actor.visible) return null;
    c.actor.updateMatrixWorld(true);
    if (kind === 'hover') {
      const base = chestOf(c).addScaledVector(forwardOf(c), .20);
      return () => base.clone().add(new THREE.Vector3(noise(), noise(), noise()).multiplyScalar(.001));
    }
    if (kind === 'rest') {
      const shoulder = bone(c, 'UpperArmR', 'UpperArmL').getWorldPosition(new THREE.Vector3());
      const side = new THREE.Vector3().subVectors(shoulder, chestOf(c)).setY(0).normalize();
      const base = shoulder.addScaledVector(side, .10).add(new THREE.Vector3(0, .05, 0));
      return () => base.clone().add(new THREE.Vector3(noise(), noise(), noise()).multiplyScalar(.001));
    }
    if (kind === 'slap') {
      const head = bone(c, 'Head').getWorldPosition(new THREE.Vector3());
      const across = new THREE.Vector3().crossVectors(forwardOf(c), new THREE.Vector3(0, 1, 0)).normalize();
      const start = head.clone().addScaledVector(forwardOf(c), .06).addScaledVector(across, .45);
      let k = 0;
      return () => start.clone().addScaledVector(across, -Math.min(.9, 4 * dt * k++));
    }
    return null;
  }
  window.__npcqa = {
    count: characters.length,
    names: characters.map((c, i) => names[i] ?? 'npc' + i),
    bones: characters.map(c => Object.keys(c.bones).filter(k => /Foot|Toe|Hips/.test(k))),
    phase: () => coordinator.getView()?.session.phase,
    // Step until `until` (a phase) or `frames` elapse; return raw records.
    run(scenario, frames, { until = null, plan = null, target = 0, keep = true } = {}) {
      const generator = plan ? handPlan(plan, target) : null;
      const records = [];
      for (let i = 0; i < frames; i++) {
        if (generator) {
          hand = generator();
          stage.handContact('right', hand.clone());
        }
        tick(dt);
        if (keep) records.push(record(scenario));
        if (until && coordinator.getView()?.session.phase === until) break;
      }
      if (generator) { stage.handContact('right', null); hand = null; }
      return records;
    },
    seatedExtra() {
      return characters.findIndex((c, i) => i > 0 && i < 5 && c.actor.visible &&
        /^seated/.test(c.actor.userData.activity ?? '') &&
        c.actor.position.distanceTo((__wde.camera.object3D ?? __wde.camera).getWorldPosition(new THREE.Vector3())) < 6.5);
    },
    rigCount: () => physics.rigs.size,
    impacts: since => impactLog.filter(item => item.frame >= since),
    frame: () => frame
  };
  return { count: characters.length };
}

// ---- metrics (Node) --------------------------------------------------------
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = v => Math.hypot(v[0], v[1], v[2]);

function summarise(records, index) {
  const series = records.map(r => r.rows[index]);
  const n = series.length;
  let visible = 0, rootSnaps = 0, hipSnaps = 0, jerkSnaps = 0, verticalSnaps = 0, flips = 0, yawFlips = 0;
  let rigCreates = 0, rigDestroys = 0, navSnaps = 0, maxStep = 0, maxPen = 0, maxYawJerk = 0;
  let accSq = 0, accN = 0, hfSq = 0, hfN = 0, ySq = 0, headHfSq = 0, headJerks = 0;
  const rigStates = new Set();
  let lastSign = [0, 0, 0], lastYawSign = 0;
  for (let i = 0; i < n; i++) {
    const s = series[i];
    if (!s) continue;
    visible++;
    if (s.rig) rigStates.add(s.rig);
    if (s.nav.snapped) navSnaps++;
    maxPen = Math.max(maxPen, s.floor - s.lowestFoot);
    const prev = series[i - 1];
    if (prev && !prev.rig && s.rig) rigCreates++;
    if (prev && prev.rig && !s.rig) rigDestroys++;
    if (!prev) continue;
    const rootStep = len(sub(s.root, prev.root));
    maxStep = Math.max(maxStep, rootStep);
    if (rootStep > .02) rootSnaps++;
    if (len(sub(s.hips, prev.hips)) > .02) hipSnaps++;
    if (Math.abs(s.hips[1] - prev.hips[1]) > .01) verticalSnaps++;
    const v = sub(s.hips, prev.hips).map(x => x / DT);
    for (let k = 0; k < 3; k++) {
      if (Math.abs(v[k]) < .05) continue;
      const sign = Math.sign(v[k]);
      if (lastSign[k] && sign !== lastSign[k]) flips++;
      lastSign[k] = sign;
    }
    const yawRate = Math.atan2(Math.sin(s.yaw - prev.yaw), Math.cos(s.yaw - prev.yaw)) / DT;
    if (Math.abs(yawRate) > .1) {
      const sign = Math.sign(yawRate);
      if (lastYawSign && sign !== lastYawSign) yawFlips++;
      lastYawSign = sign;
    }
    const next = series[i + 1];
    if (next) {
      const acc = [0, 1, 2].map(k => (next.hips[k] - 2 * s.hips[k] + prev.hips[k]) / (DT * DT));
      accSq += acc[0] ** 2 + acc[1] ** 2 + acc[2] ** 2;
      ySq += acc[1] ** 2;
      accN++;
      const rootJerk = len([0, 1, 2].map(k => next.root[k] - 2 * s.root[k] + prev.root[k]));
      if (rootJerk > .01) jerkSnaps++;
      if (s.head && next.head && prev.head &&
        len([0, 1, 2].map(k => next.head[k] - 2 * s.head[k] + prev.head[k])) > .01) headJerks++;
      const yawNext = Math.atan2(Math.sin(next.yaw - s.yaw), Math.cos(next.yaw - s.yaw));
      const yawPrev = Math.atan2(Math.sin(s.yaw - prev.yaw), Math.cos(s.yaw - prev.yaw));
      maxYawJerk = Math.max(maxYawJerk, Math.abs(yawNext - yawPrev));
    }
    // High-pass residual: hips minus a centred 7-frame mean.
    const window = series.slice(Math.max(0, i - 3), i + 4);
    if (window.length === 7 && window.every(Boolean)) {
      const mean = [0, 1, 2].map(k => window.reduce((sum, w) => sum + w.hips[k], 0) / 7);
      hfSq += len(sub(s.hips, mean)) ** 2;
      if (window.every(w => w.head)) {
        const headMean = [0, 1, 2].map(k => window.reduce((sum, w) => sum + w.head[k], 0) / 7);
        headHfSq += len(sub(s.head, headMean)) ** 2;
      }
      hfN++;
    }
  }
  const seconds = Math.max(DT, visible * DT);
  const r = (x, d = 3) => +x.toFixed(d);
  return {
    frames: n, visibleFrames: visible,
    rootSnapsOver2cm: rootSnaps, hipSnapsOver2cm: hipSnaps, hipVerticalSteps1cm: verticalSnaps,
    rootJerkSnaps1cm: jerkSnaps, maxRootStepCm: r(maxStep * 100, 2),
    hipVelocitySignFlipsPerSec: r(flips / seconds, 2), yawRateSignFlipsPerSec: r(yawFlips / seconds, 2),
    maxYawJerkDeg: r(maxYawJerk * 180 / Math.PI, 2),
    hipAccelRms: r(accN ? Math.sqrt(accSq / accN) : 0, 3), hipVerticalAccelRms: r(accN ? Math.sqrt(ySq / accN) : 0, 3),
    hipHighPassMm: r(hfN ? Math.sqrt(hfSq / hfN) * 1000 : 0, 3),
    headHighPassMm: r(hfN ? Math.sqrt(headHfSq / hfN) * 1000 : 0, 3), headJerkSnaps1cm: headJerks,
    maxFootJointBelowFloorCm: r(maxPen * 100, 2),
    rigCreates, rigDestroys, rigStates: [...rigStates], navSnaps
  };
}

const server = await serveDist(dist, 0);
const report = { generatedAt: new Date().toISOString(), dist, dt: DT, venues: {} };
try {
  for (const venue of venues) {
    const browser = await launchChromium(await freePort(), { gpu: 'swiftshader', width: 480, height: 360 });
    const page = await openPage(browser.cdpPort, 'about:blank');
    try {
      await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `(${stubVoice})();` });
      await page.send('Page.navigate', { url: `${server.url}?perf&venue=${venue}` });
      await page.waitFor(`Boolean(window.__wde?.date?.active?.()?.npcs) && !__wde.date.starting()`, 240000, `${venue} loaded`);
      await sleep(1500);
      await page.evaluate(`(${installRecorder})(${DT})`);
      const names = await page.evaluate('__npcqa.names');
      const scenarios = {};
      const raw = {};
      const take = async (name, expression) => {
        const since = await page.evaluate('__npcqa.frame()');
        const records = await page.evaluate(expression);
        const impacts = await page.evaluate(`__npcqa.impacts(${since})`);
        raw[name] = records;
        scenarios[name] = Object.fromEntries(names.map((npc, i) => [npc, summarise(records, i)])
          .filter(([, m]) => m.visibleFrames > 0));
        scenarios[name]._ = { frames: records.length, startPhase: records[0]?.phase, endPhase: records.at(-1)?.phase,
          impacts: impacts.length, impactKinds: impacts.reduce((all, item) => ({ ...all,
            [item.kind]: (all[item.kind] ?? 0) + 1 }), {}) };
        if (process.env.NPC_QA_RAW) writeFileSync(`${process.env.NPC_QA_RAW}-${venue}.json`, JSON.stringify(raw));
        console.log(`${venue}/${name}: ${records.length} frames, phase ${records.at(-1)?.phase}, impacts ${impacts.length}`);
      };
      const settle = () => page.evaluate(`__npcqa.run('settle', 72 * 2, { keep: false }).length`);
      await take('arrival', `__npcqa.run('arrival', 72 * 14, { until: 'dialogue' })`);
      await settle();
      await take('idle', `__npcqa.run('idle', 72 * 10)`);
      const extra = await page.evaluate('__npcqa.seatedExtra()');
      if (extra > 0) {
        await take('hoverExtra', `__npcqa.run('hoverExtra', 72 * 6, { plan: 'hover', target: ${extra} })`);
        await settle();
        // Extras never end the date, so this knock-down check is independent
        // of whatever the date decided after the hand scenarios.
        await take('slapExtra', `__npcqa.run('slapExtra', 72 * 4, { plan: 'slap', target: ${extra} })`);
        const back = await page.evaluate(`__npcqa.run('after', 72 * 12)`);
        scenarios.slapExtra[names[extra]].returnedToAnimation = !back.at(-1)?.rows[extra]?.rig;
      }
      await take('hover', `__npcqa.run('hover', 72 * 6, { plan: 'hover', target: 0 })`);
      await settle();
      await take('rest', `__npcqa.run('rest', 72 * 6, { plan: 'rest', target: 0 })`);
      await settle();
      await take('slap', `__npcqa.run('slap', 72 * 4, { plan: 'slap', target: 0 })`);
      const after = await page.evaluate(`__npcqa.run('after', 72 * 12)`);
      const lastDate = after.at(-1)?.rows[0];
      scenarios.slap.date = { ...scenarios.slap.date,
        returnedToAnimation: !lastDate?.rig, finalRigState: lastDate?.rig ?? null };
      report.venues[venue] = { names, bones: await page.evaluate('__npcqa.bones'), scenarios,
        errors: page.logs.filter(line => /^EXCEPTION/.test(line)).slice(0, 10) };
    } finally {
      try { await page.close(); } finally { browser.close(); }
    }
  }
} finally { server.close(); }
writeFileSync(out, JSON.stringify(report, null, 2));
console.log('wrote', out);
