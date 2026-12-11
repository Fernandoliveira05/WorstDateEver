#!/usr/bin/env node
/**
 * Live QA drive of the park date for claims a still frame cannot settle:
 * stacked pickup, throws (whoosh + ImpactEvent), a light-prop head hit, the
 * head thresholds by throw speed, and the get-up after any knockdown. Every
 * step goes through the venue's own grab/move/release and `date.tick`; nothing
 * is stubbed. Writes a JSON report.
 *
 *   node tools/hit-qa/park-drive.mjs --url http://127.0.0.1:5199 \
 *     --cdp http://127.0.0.1:9241 --out <dir>
 *
 * See live-page.mjs for the server/proxy prerequisites.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { openParkDate, evaluate, closePage } from './live-page.mjs';

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const index = args.indexOf('--' + name);
  return index >= 0 ? args[index + 1] : fallback;
};
const baseUrl = option('url', 'http://127.0.0.1:5199').replace(/\/$/, '');
const cdp = option('cdp', 'http://127.0.0.1:9241').replace(/\/$/, '');
const out = option('out', 'docs/evidence/park-slice/drive');
mkdirSync(out, { recursive: true });

const page = await openParkDate(baseUrl, cdp);
const run = expression => evaluate(page, expression);

await run(`(() => {
  const { date, scene } = window.__wde;
  const THREE = AFRAME.THREE;
  for (let i = 0; i < 540; i++) date.tick(1 / 30);
  scene.pause();
  scene.renderer.setAnimationLoop(null);
  const active = date.active();
  const qa = active.reactionQA();
  const physics = active.npcPhysics;
  const world = physics.world;
  const throws = [];
  active.events?.on?.('throw', payload => throws.push({ objectId: payload.objectId,
    speed: +payload.speed.toFixed(2), t: +date.getView().time.toFixed(3) }));
  const props = () => [...new Set(world.bodies.map(b => b.userData?.prop).filter(p => p?.body && p.id))];
  const prop = id => props().find(p => p.id === id);
  const v3 = b => new THREE.Vector3(b.position.x, b.position.y, b.position.z);
  const rigState = () => {
    const rig = physics.rigFor(qa.date);
    return rig ? rig.state + (rig.downed ? '+downed' : '') + (rig.held ? '+held' : '') : null;
  };
  const tick = (frames = 1, watch = null) => {
    for (let i = 0; i < frames; i++) { date.tick(1 / 60); watch?.(); }
  };
  const settle = (max = 16) => {
    // Let any knockdown run its full course back to a seated, animated date.
    for (let i = 0; i < max * 60; i++) {
      date.tick(1 / 60);
      if (qa.hitReactions.state === 'animated' && !physics.rigFor(qa.date)) return true;
    }
    return false;
  };
  window.__drive = { THREE, date, active, qa, physics, world, throws, props, prop, v3, rigState, tick, settle };
  return true;
})()`);

const report = {};

// 0. Inventory: every dynamic prop, its mass, and which ones rest on another.
report.props = await run(`(() => {
  const { props, v3 } = window.__drive;
  const list = props().filter(p => p.body.mass > 0);
  const rows = list.map(p => ({ id: p.id, mass: +p.body.mass.toFixed(3), kind: p.kind ?? null,
    y: +p.body.position.y.toFixed(3), r: +(p.body.boundingRadius ?? 0).toFixed(3), sleeping: p.body.sleepState === 2 }));
  const stacks = [];
  for (const lo of list) for (const hi of list) {
    if (lo === hi) continue;
    const a = v3(lo.body), b = v3(hi.body);
    const flat = Math.hypot(a.x - b.x, a.z - b.z);
    if (b.y > a.y + .005 && b.y - a.y < .12 && flat < (lo.body.boundingRadius ?? .1) * .9) stacks.push([lo.id, hi.id]);
  }
  return { rows, stacks };
})()`);
console.log('props', JSON.stringify(report.props));

// 1. Stacked pickup: grab the lower body at its rim, lift 25 cm over 1 s, hold.
report.stacks = [];
for (const [lowerId, upperId] of report.props.stacks.slice(0, 3)) {
  report.stacks.push(await run(`(() => {
    const d = window.__drive;
    const { THREE } = d;
    const lower = d.prop(${JSON.stringify(lowerId)}), upper = d.prop(${JSON.stringify(upperId)});
    const L0 = d.v3(lower.body), U0 = d.v3(upper.body);
    const away = new THREE.Vector3(L0.x - U0.x, 0, L0.z - U0.z);
    if (away.lengthSq() < 1e-6) away.set(1, 0, 0);
    away.normalize();
    // boundingRadius is the box's half-diagonal: .7 of it is at the rim, not on the rider.
    const rim = L0.clone().addScaledVector(away, (lower.body.boundingRadius ?? .1) * .7);
    const rotation = new THREE.Quaternion();
    const from = rim.clone().add(new THREE.Vector3(0, .12, 0));
    const grabbed = d.active.grabNear('right', rim, rotation, from, null, .12);
    const held = grabbed ? d.props().find(p => p.owner === 'right')?.id ?? null : null;
    const offset0 = U0.clone().sub(L0);
    let worst = 0;
    for (let i = 1; i <= 90; i++) {
      const lift = Math.min(1, i / 60) * .25;
      d.active.move('right', null, rotation, rim.clone().add(new THREE.Vector3(0, lift, 0)));
      d.tick(1);
      const drift = d.v3(upper.body).sub(d.v3(lower.body)).sub(offset0).length();
      worst = Math.max(worst, drift);
    }
    const lifted = d.v3(lower.body).y - L0.y, riderLifted = d.v3(upper.body).y - U0.y;
    d.active.release('right', false);
    d.tick(60);
    return { lowerId: ${JSON.stringify(lowerId)}, upperId: ${JSON.stringify(upperId)}, grabbed, held,
      lowerLifted: +lifted.toFixed(3), riderLifted: +riderLifted.toFixed(3), worstDrift: +worst.toFixed(3),
      riderOnTopAfter: d.v3(upper.body).y > d.v3(lower.body).y };
  })()`));
}
console.log('stacks', JSON.stringify(report.stacks));

// 2. Throws at the head: grab the prop near the player's hand, swing it at the
// head at a given speed and release 0.12 m short (little free flight, no drop). Records the whoosh event,
// every ImpactEvent the throw produced and the reaction it caused.
const throwAt = async (id, speed, region = 'Head') => run(`(() => {
  const d = window.__drive;
  const { THREE } = d;
  const p = d.prop(${JSON.stringify(id)});
  if (!p || p.broken) return { id: ${JSON.stringify(id)}, skipped: 'missing' };
  const target = d.qa.date.bones[${JSON.stringify(region)}].getWorldPosition(new THREE.Vector3());
  const eye = d.active.player?.isVector3 ? d.active.player : new THREE.Vector3(target.x, 1.2, target.z + 1.38);
  const dir = new THREE.Vector3(eye.x, target.y, eye.z).sub(target).normalize();
  const start = target.clone().addScaledVector(dir, .95);

  // Place the prop in the hand at the start of the swing.
  p.body.position.set(start.x, start.y, start.z);
  p.body.velocity.set(0, 0, 0);
  p.body.angularVelocity.set(0, 0, 0);
  p.body.wakeUp();
  const rotation = new THREE.Quaternion();
  if (!d.active.grabNear('right', start, rotation, start.clone().addScaledVector(dir, .1), null, .2))
    return { id: ${JSON.stringify(id)}, skipped: 'grab failed' };
  const before = d.physics.impacts.length;
  const throwsBefore = d.throws.length;
  const point = start.clone();
  const step = ${speed} / 60;
  for (let i = 0; i < 120 && point.distanceTo(target) > .12; i++) {
    point.addScaledVector(dir, -step);
    d.active.move('right', null, rotation, point.clone());
    d.tick(1);
  }
  d.active.release('right', true);
  const states = new Set(), rigs = new Set();
  d.tick(90, () => { states.add(d.qa.hitReactions.state); rigs.add(d.rigState()); });
  const impacts = d.physics.impacts.slice(before).filter(e => e.actor === 'date').map(e => ({
    objectId: e.objectId, region: e.region, part: e.bone, severity: +(+e.severity).toFixed(3), source: e.source,
    mass: e.mass != null ? +(+e.mass).toFixed(3) : null, speed: e.speed != null ? +(+e.speed).toFixed(2) : null }));
  const result = { id: ${JSON.stringify(id)}, mass: +p.body.mass.toFixed(3), swing: ${speed},
    whoosh: d.throws.slice(throwsBefore), impacts, machineStates: [...states], rigStates: [...rigs] };
  result.recovered = d.settle();
  return result;
})()`);

const inventory = report.props.rows.filter(row => row.mass > 0 && row.mass < 2.5)
  .sort((a, b) => a.mass - b.mass);
const lightest = inventory.find(row => row.mass < .06);
const medium = inventory.find(row => row.mass >= .15 && row.mass <= .6) ?? inventory.at(-1);
report.throws = [];
if (lightest) {
  report.throws.push(await throwAt(lightest.id, 9));
  console.log('light', JSON.stringify(report.throws.at(-1)));
}
for (const speed of [3, 4, 5, 6.5]) {
  report.throws.push(await throwAt(medium.id, speed));
  console.log('medium', speed, JSON.stringify(report.throws.at(-1)));
}
const heavy = inventory.find(row => row.mass >= .3 && row.mass < 1);
if (heavy) {
  report.throws.push(await throwAt(heavy.id, 3.5));
  console.log('heavy', JSON.stringify(report.throws.at(-1)));
}
report.torsoThrow = await throwAt(medium.id, 10, 'Chest');
console.log('torso', JSON.stringify(report.torsoThrow));

writeFileSync(join(out, 'park-drive.json'), JSON.stringify(report, null, 1));
await closePage(cdp, page);
