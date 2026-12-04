import test from 'node:test';
import assert from 'node:assert/strict';
import { createInteractionEvents } from '../src/interaction/events.mjs';
import {
  INTERACTION_EVENT_TYPES, continuousFromJoint, createInteractionAudioSubscriber,
  normalizeImpactPayload
} from '../src/interaction/interaction-audio-bus.mjs';
import {
  createHorrorScore, createPhysicsAudioRuntime, runtimeOcclusion
} from '../src/interaction/audio-runtime.mjs';
import { installInteractionAudio } from '../src/interaction/audio-wiring.mjs';

function body(material, mass, id) {
  return { material: { name: material }, mass, userData: { interactionId: id } };
}

test('impact payloads are normalised from both the provisional contract and observeImpacts', () => {
  const flat = normalizeImpactPayload({
    objectIdA: 'cup', materialA: 'ceramic', materialB: 'wood',
    normalSpeed: 2, impulse: .4, massA: .3, massB: 0, point: [1, 2, 3]
  });
  assert.equal(flat.objectIdA, 'cup');
  assert.equal(flat.materialA, 'ceramic');
  assert.equal(flat.materialB, 'wood');
  assert.equal(flat.normalSpeed, 2);
  assert.equal(flat.impulse, .4);
  assert.deepEqual(flat.point, [1, 2, 3]);

  const observed = normalizeImpactPayload({
    bodyA: body('glass', .4, 'wine-glass'),
    bodyB: body('tile', 0, 'floor'),
    materials: ['glass', 'tile'],
    normalSpeed: 3,
    impulse: .8,
    point: { x: 4, y: 5, z: 6 }
  });
  assert.equal(observed.objectIdA, 'wine-glass');
  assert.equal(observed.objectIdB, 'floor');
  assert.equal(observed.materialA, 'glass');
  assert.equal(observed.materialB, 'tile');
  assert.equal(observed.massA, .4);
  assert.equal(observed.massB, 0);
  assert.deepEqual(observed.point, [4, 5, 6]);
  assert.deepEqual(normalizeImpactPayload({ point: 'nope' }).point, null);
});

test('joint payloads map to the continuous emitters', () => {
  const rad = Math.PI / 180;
  const hinge = continuousFromJoint({
    objectId: 'door', kind: 'hinge', value: 90 * rad, velocity: 1.2,
    limitsDeg: [0, 110], material: 'wood'
  });
  assert.equal(hinge.kind, 'hinge');
  assert.ok(Math.abs(hinge.params.angleDeg - 90) < 1e-9, hinge.params.angleDeg);
  assert.equal(hinge.params.angularVelocity, 1.2);
  assert.deepEqual(hinge.params.limitsDeg, [0, 110]);

  const slider = continuousFromJoint({
    kind: 'slider', value: .2, velocity: .4, travel: .35
  });
  assert.equal(slider.kind, 'slider');
  assert.equal(slider.params.positionM, .2);
  assert.equal(slider.params.travelM, .35);

  const knob = continuousFromJoint({
    objectId: 'knob', kind: 'knob', value: 30 * rad, previousValue: 12 * rad,
    velocity: .6, latched: true
  });
  assert.equal(knob.kind, 'knob');
  assert.ok(Math.abs(knob.params.previousAngleDeg - 12) < 1e-9, knob.params.previousAngleDeg);
  assert.equal(knob.params.latched, true);

  const lid = continuousFromJoint({
    objectId: 'laptop', kind: 'lid', value: 2, velocity: -.8, impulse: .3
  });
  assert.equal(lid.kind, 'lid');
  assert.equal(lid.params.closingImpulse, .3);
  assert.equal(continuousFromJoint({ kind: 'unknown' }), null);
});

test('subscriber resolves impacts through the material/profile fallback and calls onImpact', () => {
  const impacts = [];
  const subscriber = createInteractionAudioSubscriber({ now: 0, onImpact: value => impacts.push(value) });
  const resolved = subscriber.handle('impact', {
    objectIdA: 'desk-chair', materialA: 'wood', materialB: 'tile',
    normalSpeed: 2.5, massA: 8, point: [1, 0, 2]
  }, 1);
  assert.equal(resolved.play, true);
  assert.equal(resolved.material, 'wood');
  assert.equal(impacts.length, 1);
  assert.equal(impacts[0].point, undefined, 'the resolver does not own the world point');
  assert.equal(subscriber.resolver.state().voices.length, 1, 'the resolver kept the voice');

  const quiet = subscriber.handle('impact', {
    objectIdA: 'desk-chair', materialA: 'wood', materialB: 'tile',
    normalSpeed: 0, impulse: .0001
  }, 1.1);
  assert.equal(quiet.play, false);
  assert.equal(impacts.length, 1);
});

test('gestures produce material-aware one-shots', () => {
  const gestures = [];
  const subscriber = createInteractionAudioSubscriber({
    now: 0, onGesture: gesture => gestures.push(gesture)
  });
  for (const [index, type] of ['grab', 'release', 'throw', 'drop', 'slap', 'touch'].entries())
    subscriber.handle(type, {
      objectId: 'coffee-cup', material: 'ceramic', mass: .3,
      speed: 2 + index
    }, index * .1);
  assert.equal(gestures.length, 6);
  const grab = gestures[0];
  assert.equal(grab.type, 'grab');
  assert.equal(grab.material, 'ceramic');
  assert.ok(grab.gain > 0);
  assert.ok(grab.cue.endsWith('.hit'));
  assert.equal(gestures[2].type, 'throw');
});

test('joints drive continuous voices, latch clicks and one-shot end stops without spamming', () => {
  const continuous = [];
  const impacts = [];
  const subscriber = createInteractionAudioSubscriber({
    now: 0,
    onContinuous: message => continuous.push(message),
    onImpact: resolved => impacts.push(resolved)
  });

  const hinge = subscriber.handle('joint', {
    objectId: 'wardrobe-door-left', kind: 'hinge', value: 60,
    velocity: 1, material: 'wood', limitsDeg: [0, 135]
  }, 1);
  assert.equal(hinge.kind, 'hinge');
  assert.equal(continuous.length, 1);
  assert.ok(continuous[0].commands.length >= 1);
  assert.equal(continuous[0].commands[0].action, 'start');

  const knob = subscriber.handle('joint', {
    objectId: 'door', kind: 'knob', value: 25, previousValue: 2,
    velocity: .6, latched: true, previousLatched: false, material: 'metal'
  }, 1.2);
  assert.equal(knob.latch.active, true);
  assert.ok(impacts.length >= 1, 'latch click is a one-shot impact');
  const impactCount = impacts.length;

  // Holding the hinge at its stop fires once, not once per frame.
  subscriber.handle('joint', {
    objectId: 'wardrobe-door-left', kind: 'hinge', value: 135,
    velocity: .2, limitHit: true, material: 'wood'
  }, 1.4);
  assert.equal(impacts.length, impactCount + 1, 'end stop fires');
  subscriber.handle('joint', {
    objectId: 'wardrobe-door-left', kind: 'hinge', value: 135,
    velocity: .2, limitHit: true, material: 'wood'
  }, 1.45);
  assert.equal(impacts.length, impactCount + 1, 'end stop is rate limited');

  const lid = subscriber.handle('joint', {
    objectId: 'Notebook dobrável', kind: 'lid', value: 2,
    velocity: -1, impulse: .2, material: 'plastic', limitHit: true
  }, 2);
  assert.equal(lid.close.active, true);
});

test('the documented grip contract (body/profile/velocity/catch/hand-impact) is understood', () => {
  const gestures = [];
  const impacts = [];
  const continuous = [];
  const subscriber = createInteractionAudioSubscriber({
    now: 0,
    onGesture: gesture => gestures.push(gesture),
    onImpact: resolved => impacts.push(resolved),
    onContinuous: message => continuous.push(message)
  });
  subscriber.handle('grab', {
    objectId: 'desk-chair', material: 'wood', body: { mass: 8 }
  }, 1);
  subscriber.handle('throw', {
    objectId: 'coffee-cup', material: 'ceramic',
    velocity: { x: 3, y: 4, z: 0 }
  }, 1.1);
  subscriber.handle('catch', { objectId: 'coffee-cup', material: 'ceramic' }, 1.2);
  subscriber.handle('hand-impact', {
    bodyA: body('wood', 2, 'desk-chair'), bodyB: body('tile', 0, 'floor'),
    materials: ['wood', 'tile'], normalSpeed: .9, impulse: .2
  }, 1.3);
  subscriber.handle('strain', {
    objectId: 'desk-monitor', material: 'metal', mass: 4.2, amount: .8, seconds: .5
  }, 1.4);
  assert.equal(gestures.length, 3);
  assert.equal(gestures[0].objectId, 'desk-chair');
  assert.equal(gestures[1].speed, 5, 'throw velocity is converted to speed');
  assert.equal(gestures[2].type, 'catch');
  assert.equal(impacts.length, 1, 'hand-impact resolves as an impact');
  assert.equal(continuous.length, 1, 'strain drives a continuous scrape');
  assert.equal(continuous[0].kind, 'scrape');
});

test('liquid and damage events reach their callbacks', () => {
  const liquids = [];
  const gestures = [];
  const subscriber = createInteractionAudioSubscriber({
    now: 0,
    onLiquid: message => liquids.push(message),
    onGesture: gesture => gestures.push(gesture)
  });
  const liquid = subscriber.handle('liquid', {
    objectId: 'desk-water-bottle', kind: 'pour', fill: .7, rate: .5
  }, 1);
  assert.equal(liquid.liquidKind, 'pour');
  assert.equal(liquids.length, 1);
  assert.ok(liquids[0].commands.length >= 1);

  subscriber.handle('damage', {
    objectId: 'Notebook dobrável', component: 'screen', amount: .5, material: 'glass'
  }, 1.2);
  assert.equal(gestures.at(-1).type, 'damage');
  assert.equal(gestures.at(-1).component, 'screen');
});

test('the subscriber attaches to Agent A\'s events.mjs bus and detaches cleanly', () => {
  const bus = createInteractionEvents();
  const impacts = [];
  const subscriber = createInteractionAudioSubscriber({
    bus, now: 0, onImpact: resolved => impacts.push(resolved)
  });
  assert.equal(subscriber.attach(bus), true);
  assert.deepEqual(subscriber.subscriptions.sort(), [...INTERACTION_EVENT_TYPES].sort());
  bus.emit('impact', {
    objectIdA: 'desk-chair', materialA: 'wood', materialB: 'tile',
    normalSpeed: 2.5, massA: 8
  });
  assert.equal(impacts.length, 1);
  subscriber.detach();
  assert.equal(subscriber.subscriptions.length, 0);
  bus.emit('impact', {
    objectIdA: 'desk-chair', materialA: 'wood', materialB: 'tile',
    normalSpeed: 2.5, massA: 8
  });
  assert.equal(impacts.length, 1, 'detached listener is not called');
});

test('the Web Audio layer degrades to inert stubs without a context', () => {
  const runtime = createPhysicsAudioRuntime({});
  assert.equal(runtime.ready, false);
  assert.equal(runtime.playImpact({ play: true }), false);
  assert.equal(runtime.playContinuous([]), false);
  assert.deepEqual(runtime.update(1 / 72), []);
  assert.equal(runtime.setRoom('bedroom'), false);
  const score = createHorrorScore({});
  assert.equal(score.ready, false);
  assert.equal(score.applyPlan({ layers: { roomTone: 1 } }), false);

  const same = runtimeOcclusion({
    sourceRoom: 'bedroom', listenerRoom: 'bedroom', distanceM: 1
  });
  assert.equal(same.sameRoom, true);
  assert.equal(same.occlusion, 0);
  const door = runtimeOcclusion({
    sourceRoom: 'corridor', listenerRoom: 'bedroom', doorOpen: 0, distanceM: 2
  });
  assert.ok(door.gain < .3);

  const bus = createInteractionEvents();
  const installed = installInteractionAudio({ events: bus, context: null, room: 'bedroom' });
  assert.equal(installed.director.state.level, 'calm');
  assert.equal(installed.subscriber.subscriptions.length, INTERACTION_EVENT_TYPES.length);
  assert.equal(installed.setRoom('corridor'), true);
  assert.equal(installed.setDoorOpen(.3), .3);
  const plan = installed.update(.016, { tension: .4 });
  assert.ok(plan.layers.roomTone > 0);
  installed.dispose();
});
