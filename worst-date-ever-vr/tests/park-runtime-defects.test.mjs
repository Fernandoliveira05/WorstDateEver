import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createAudioDesign, resolveAmbience, venueAudioRoom } from '../src/audio-design.mjs';
import { PARK_VENUE_ID } from '../src/date/park-entry.mjs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { createStandaloneHand } from '../src/avatar-hands.js';
import { drawnHandPose } from '../src/hand-pose.mjs';

const mainSource = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');

function parameter() {
  return {
    value: 0,
    setValueAtTime(value) { this.value = value; },
    setTargetAtTime(value) { this.value = value; },
    linearRampToValueAtTime(value) { this.value = value; }
  };
}
function audioNode() {
  return {
    connections: [], gain: parameter(), frequency: parameter(), Q: parameter(), delayTime: parameter(),
    threshold: parameter(), knee: parameter(), ratio: parameter(), attack: parameter(), release: parameter(),
    connect(target) { this.connections.push(target); return target; }, disconnect() {}
  };
}
function fakeContext() {
  return {
    currentTime: 0, state: 'running', sampleRate: 48000, destination: audioNode(),
    decodeAudioData: async () => ({ duration: 20 }),
    createGain: audioNode, createBiquadFilter: audioNode, createDelay: audioNode,
    createBufferSource() {
      return { loop: false, buffer: null, playbackRate: parameter(),
        connect(target) { return target; }, disconnect() {}, start() {}, stop() {} };
    }
  };
}

// --- A: park ambience -----------------------------------------------------

test('A: the park session venue resolves to the picnic sound design, not the café one', () => {
  assert.equal(PARK_VENUE_ID, 'cafe', 'the park session venue id is still cafe');
  assert.equal(venueAudioRoom(PARK_VENUE_ID), 'picnic');
  for (const id of ['sushi', 'bistro', 'bar']) assert.equal(venueAudioRoom(id), id);
  const samples = resolveAmbience(venueAudioRoom(PARK_VENUE_ID)).map(entry => entry.sample).filter(Boolean);
  for (const sample of ['ambience.park.birds', 'ambience.park.visitors', 'ambience.park.traffic', 'ambience.park.joggers'])
    assert.ok(samples.includes(sample), `${sample} is part of the park ambience`);
});

test('A: startAmbience for the park starts the bed plus every positional emitter', async () => {
  const design = createAudioDesign({
    context: fakeContext(),
    fetchImpl: async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) })
  });
  const handle = design.startAmbience(venueAudioRoom(PARK_VENUE_ID), { resolveAnchor: () => null });
  await new Promise(resolve => setTimeout(resolve, 20));
  const started = handle.emitters.map(entry => entry.sample ?? entry.source);
  // bed + wind + 3 birds + visitors + traffic + 2 joggers
  assert.equal(handle.state.started, 9, JSON.stringify(started));
  assert.ok(started.some(source => String(source).includes('park-spring')), 'the louder park bed plays');
  assert.equal(started.filter(sample => sample === 'ambience.park.birds').length, 3);
  assert.equal(started.filter(sample => sample === 'ambience.park.joggers').length, 2);
  handle.stop();
});

test('A: main.js keys the venue ambience by the audio room, never the raw session venue', () => {
  assert.match(mainSource, /beginVenueAmbience\(stage, venueAudioRoom\(date\?\.getView\(\)\?\.session\?\.venueId\)\)/);
  assert.doesNotMatch(mainSource, /beginVenueAmbience\(stage, date\?\.getView\(\)\?\.session\?\.venueId\)/);
});

// --- B: phone pointer -------------------------------------------------------

test('B: a controller hand aiming at the phone is drawn from the laser pose, not the physics proxy', () => {
  const raw = { position: new THREE.Vector3(), orientation: new THREE.Quaternion(), anchored: true };
  const proxy = { ...raw, physical: true };
  const onObject = () => proxy;
  assert.equal(drawnHandPose(raw, { aimingAtPhone: true }, onObject), raw);
  assert.equal(drawnHandPose(raw, { aimingAtPhone: false }, onObject), proxy, 'off the screen the proxy is drawn');
  assert.equal(drawnHandPose(raw, { aimingAtPhone: true, holding: true }, onObject), proxy, 'a holding hand keeps its grip');
  const tracked = { ...raw, tracked: {} };
  assert.equal(drawnHandPose(tracked, { aimingAtPhone: true }, onObject), proxy, 'tracked hands keep their own path');
  assert.match(mainSource, /drawnHandPose\(pose, \{ aimingAtPhone: Boolean\(controls\[side\]\.pointerTarget\)/);
});

test('B: the drawn fingertip and finger are the clicking ray; the lagging proxy was off by mm', async () => {
  const bytes = Uint8Array.from(readFileSync(new URL('../public/assets/hand/right.glb', import.meta.url)));
  const { scene } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(bytes.buffer, '');
  const hand = createStandaloneHand(THREE, scene, 'R');
  const holder = new THREE.Group();
  holder.add(scene);
  holder.updateMatrixWorld(true);
  const named = name => scene.getObjectByName(name + 'R');
  // The pose controllerInput builds the laser from (main.js fingerLaser), then
  // poseAvatar adds the pointing flags before drawing.
  const raw = { position: new THREE.Vector3(.12, 1.25, -.28),
    orientation: new THREE.Quaternion().setFromEuler(new THREE.Euler(-.35, .4, .1)), anchored: true, squeeze: 0 };
  const ray = hand.pointerRay(raw);
  // A screen 15 cm down the ray, facing back along it.
  const screenPoint = ray.origin.clone().addScaledVector(ray.direction, .15);
  const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(ray.direction.clone().negate(), screenPoint);
  const fingerHit = drawn => {
    const tip = hand.update({ ...drawn, phonePoint: true, pointing: true, pointDirection: ray.direction.clone() }, true);
    const knuckle = named('Index2').getWorldPosition(new THREE.Vector3());
    return new THREE.Ray(tip, tip.clone().sub(knuckle).normalize()).intersectPlane(plane, new THREE.Vector3());
  };
  // Proxy as measured live under motion (docs/park-slice/QA-FINDINGS.md R-B):
  // a couple of mm behind and a few degrees of wrist lag.
  const lagged = { ...raw, physical: true, anchored: false,
    position: raw.position.clone().add(new THREE.Vector3(.002, -.001, .001)),
    orientation: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), .06).multiply(raw.orientation) };
  const fixed = fingerHit(drawnHandPose(raw, { aimingAtPhone: true }, () => lagged));
  const before = fingerHit(drawnHandPose(raw, { aimingAtPhone: false }, () => lagged));
  assert.ok(fixed.distanceTo(screenPoint) < 1e-4, `drawn finger lands on the click point (${fixed.distanceTo(screenPoint)})`);
  assert.ok(before.distanceTo(screenPoint) > .005, `the proxy-drawn finger pointed ${(before.distanceTo(screenPoint) * 1000).toFixed(1)} mm off`);
});
