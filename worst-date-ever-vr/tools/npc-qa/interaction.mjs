// Exercise the live venue loop through the same hand sample API as the XR input.
import assert from 'node:assert/strict';
import { close, ev, session } from './browser.mjs';

const DT = 1 / 30;

function runFrames(date, frames) {
  for (let i = 0; i < frames; i++) date.tick(DT);
}

function sampleInteraction() {
  const date = window.__wde.date;
  const venue = date.active();
  const physics = venue.npcPhysics;
  const actor = venue.group.getObjectByName('Venue actor 0');
  const dt = 1 / 30;
  const initial = { activity: actor.userData.activity, rigs: physics.rigs.size };
  const chest = actor.getObjectByName('Chest').getWorldPosition(new AFRAME.THREE.Vector3());
  for (const offset of [.55, .33, .09, -.15]) {
    physics.handContact('qa', chest.clone().add(new AFRAME.THREE.Vector3(0, 0, offset)), dt);
    date.tick(dt);
  }
  physics.handContact('qa', null);
  const transitions = [];
  let minBodyCentreY = Infinity;
  let minAabbY = Infinity;
  let maxAngular = 0;
  let finalDowned = false;
  let finalFastest = 0;
  for (let frame = 0; frame <= 30 * 22; frame++) {
    const rig = physics.rigFor(0);
    const state = rig?.state ?? 'animation';
    if (state !== transitions.at(-1)?.state) transitions.push({ seconds: +(frame * dt).toFixed(2), state });
    for (const entry of rig?.entries ?? []) {
      minBodyCentreY = Math.min(minBodyCentreY, entry.body.position.y);
      entry.body.updateAABB();
      minAabbY = Math.min(minAabbY, entry.body.aabb.lowerBound.y);
      maxAngular = Math.max(maxAngular, entry.body.angularVelocity.length());
    }
    if (rig) {
      finalDowned = Boolean(rig.snapshot().downed);
      finalFastest = rig.snapshot().fastest ?? 0;
    }
    date.tick(dt);
  }
  return { initial, transitions, minBodyCentreY, minAabbY, maxAngular, finalDowned, finalFastest,
    events: physics.events.map(({ kind, part }) => ({ kind, part })) };
}

function sampleFarFall() {
  const venue = window.__wde.date.active();
  const physics = venue.npcPhysics;
  const actor = venue.group.getObjectByName('Venue actor 0');
  const dt = 1 / 30;
  const chest = actor.getObjectByName('Chest').getWorldPosition(new AFRAME.THREE.Vector3());
  // Real sensor activation: a fast player hand sweep.
  for (const offset of [.55, .33, .09, -.15]) {
    physics.handContact('qa', chest.clone().add(new AFRAME.THREE.Vector3(0, 0, offset)), dt);
    window.__wde.date.tick(dt);
  }
  physics.handContact('qa', null);
  const rig = physics.rigFor(0);
  if (!rig) return { error: 'rig was not activated' };
  // A large shove after the real activation, to verify the deliberate
  // far-fall policy (stay downed rather than being yanked into a chair).
  const pelvis = rig.byKey.get('pelvis').body.position;
  rig.applyImpulse('pelvis', { x: 70, y: 8, z: 0 },
    { x: pelvis.x, y: pelvis.y, z: pelvis.z });
  let minAabbY = Infinity;
  let maxAngular = 0;
  const transitions = [];
  for (let frame = 0; frame <= 30 * 20; frame++) {
    const state = rig.state;
    if (state !== transitions.at(-1)?.state) transitions.push({ seconds: +(frame * dt).toFixed(2), state });
    for (const entry of rig.entries) {
      entry.body.updateAABB();
      minAabbY = Math.min(minAabbY, entry.body.aabb.lowerBound.y);
      maxAngular = Math.max(maxAngular, entry.body.angularVelocity.length());
    }
    window.__wde.date.tick(dt);
  }
  const snapshot = rig.snapshot();
  const remains = physics.rigFor(0);
  return {
    transitions,
    finalState: remains ? remains.state : 'animation',
    downed: Boolean(snapshot.downed),
    fastest: snapshot.fastest ?? 0,
    minAabbY,
    maxAngular,
    pelvis: snapshot.pelvis.position,
    head: snapshot.head.position
  };
}

function sampleSlowPush() {
  const date = window.__wde.date;
  const venue = date.active();
  const physics = venue.npcPhysics;
  const actor = venue.group.getObjectByName('Venue actor 0');
  const dt = 1 / 30;
  const chest = actor.getObjectByName('Chest').getWorldPosition(new AFRAME.THREE.Vector3());
  const start = chest.clone().add(new AFRAME.THREE.Vector3(0, 0, .42));
  let minAabbY = Infinity;
  let rig = null;
  let maxChestMove = 0;
  const chestStart = chest.clone();
  for (let i = 0; i < 36; i++) {
    const target = start.clone().add(new AFRAME.THREE.Vector3(0, 0, -.52 * i / 35));
    physics.handContact('qa', target, dt);
    date.tick(dt);
    rig = rig ?? physics.rigFor(0);
    if (rig) {
      const current = rig.byKey.get('chest').body.position;
      maxChestMove = Math.max(maxChestMove,
        Math.hypot(current.x - chestStart.x, current.z - chestStart.z));
      for (const entry of rig.entries) {
        entry.body.updateAABB();
        minAabbY = Math.min(minAabbY, entry.body.aabb.lowerBound.y);
      }
    }
  }
  physics.handContact('qa', null);
  // Let any light push return to its seated animation.
  for (let i = 0; i < 120; i++) date.tick(dt);
  return {
    activated: Boolean(rig),
    stateDuringPush: rig?.state ?? null,
    maxChestMove,
    minAabbY,
    finalRig: Boolean(physics.rigFor(0)),
    finalState: physics.rigFor(0)?.state ?? 'animation'
  };
}

function sampleThrownProp() {
  const date = window.__wde.date;
  const venue = date.active();
  const physics = venue.npcPhysics;
  const actor = venue.group.getObjectByName('Venue actor 0');
  const chest = actor.getObjectByName('Chest').getWorldPosition(new AFRAME.THREE.Vector3());
  const prop = physics.world.bodies.find(body => body.userData?.prop?.id === 'bar-bottle');
  if (!prop) return { error: 'bar-bottle missing' };
  const src = prop.userData.prop;
  src.owner = null;
  src.releasedAt = physics.world.time;
  src.npcImpactUntil = physics.world.time + 2;
  prop.position.set(chest.x + .58, chest.y, chest.z);
  prop.velocity.set(-8, 0, 0);
  prop.angularVelocity.set(0, 0, 0);
  prop.wakeUp();
  const first = physics.events.length;
  for (let i = 0; i < 8; i++) date.tick(1 / 30);
  const rig = physics.rigFor(0);
  return {
    activated: Boolean(rig),
    state: rig?.state ?? 'animation',
    events: physics.events.slice(first).map(event => ({
      part: event.part, impulse: +event.impulse.toFixed(2),
      severity: +event.severity.toFixed(2), kind: event.kind, source: event.source
    })),
    head: rig?.snapshot().head.position.map(value => +value.toFixed(2))
  };
}

for (const venue of ['bistro', 'sushi', 'bar', 'picnic']) {
  const page = await session('?venue=' + venue);
  try {
    const result = await ev(page.send, '(' + sampleInteraction.toString() + ')()');
    console.log(JSON.stringify({ venue, ...result }));
    assert.match(result.initial.activity, /^seated/);
    assert.equal(result.initial.rigs, 0, 'seated idle must start animation-only');
    assert.ok(result.events.length);
    assert.ok(result.transitions.some(({ state }) => state === 'ragdoll'));
    if (result.transitions.at(-1).state === 'animation') {
      assert.ok(result.transitions.some(({ state }) => state === 'recovery'),
        'a recovered actor must pass through recovery');
    } else {
      assert.equal(result.finalDowned, true, 'a non-recovering actor must be settled downed');
      assert.ok(result.finalFastest < .55, 'downed body must be settled');
    }
    assert.ok(result.minAabbY >= -.03, `collider clipped ${(-result.minAabbY).toFixed(3)} m through the floor`);
  } finally { await close(page); }
}

{
  const page = await session('?venue=bistro');
  try {
    const far = await ev(page.send, '(' + sampleFarFall.toString() + ')()');
    console.log(JSON.stringify({ farFall: far }));
    assert.ok(!far.error, far.error);
    assert.ok(far.transitions.some(({ state }) => state === 'ragdoll'));
    assert.ok(far.finalState === 'ragdoll' || far.finalState === 'animation');
    if (far.finalState === 'ragdoll') {
      assert.equal(far.downed, true, 'far fall must settle downed');
      assert.ok(far.fastest < .55, 'downed far fall must be still');
    }
    assert.ok(far.minAabbY >= -.03, `far fall clipped ${(-far.minAabbY).toFixed(3)} m`);
  } finally { await close(page); }
}

{
  const page = await session('?venue=bistro');
  try {
    const push = await ev(page.send, '(' + sampleSlowPush.toString() + ')()');
    console.log(JSON.stringify({ slowPush: push }));
    assert.equal(push.activated, true, 'a slow sustained push must activate a rig');
    assert.ok(push.maxChestMove > .005, `slow push moved the chest only ${push.maxChestMove.toFixed(3)} m`);
    assert.ok(push.minAabbY >= -.03, `slow push clipped ${(-push.minAabbY).toFixed(3)} m`);
    assert.ok(push.finalState === 'animation' || push.finalState === 'seated' ||
      push.finalState === 'active', `slow push did not release physics: ${push.finalState}`);
  } finally { await close(page); }
}

{
  const page = await session('?venue=bistro');
  try {
    const thrown = await ev(page.send, '(' + sampleThrownProp.toString() + ')()');
    console.log(JSON.stringify({ thrownProp: thrown }));
    assert.equal(thrown.activated, true, 'a thrown prop must activate a rig');
    assert.ok(['partial', 'staggering', 'seated', 'ragdoll'].includes(thrown.state));
    assert.ok(thrown.events.length, 'thrown prop produced no impact event');
  } finally { await close(page); }
}
