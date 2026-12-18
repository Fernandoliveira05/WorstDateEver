import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { createGameMenu } from '../src/game-menu.js';
import { ENDING_HOLD, PHRASE_TIME } from '../src/date/ending-overlay.js';
import { createRejection, loadRejectionAssets } from '../src/date/rejection.js';
import { EXIT_RATE, renderExitSound } from '../src/date/exit-audio.mjs';
import { CRASH_TIME, DOOR_OPEN, DOOR_SHUT, DEPART_TIME, REJECTION_DURATION } from '../src/date/rejection-motion.mjs';
import { REJECTION_VARIANTS, rejectionPhrase } from '../src/date/rejection-variants.mjs';

function canvasStub(t) {
  const lines = [];
  const paint = {
    fillText: text => lines.push(text),
    measureText: text => ({ width: text.length * 18 }),
    createRadialGradient: () => ({ addColorStop() {} })
  };
  const context = new Proxy(paint, { get: (obj, key) => obj[key] ?? (() => {}) });
  globalThis.document = { createElement: () => ({ getContext: () => context }) };
  t.after(() => { delete globalThis.document; });
  return lines;
}

async function mount(t, matchId, { vr = false, gentle = false, audioContext, portrait = false } = {}) {
  const lines = canvasStub(t);
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  if (portrait) {
    // Raycast the actual restaurant without a browser texture decoder.
    globalThis.self = globalThis;
    globalThis.createImageBitmap = async () => ({ width: 1, height: 1, close() {} });
    t.after(() => { delete globalThis.self; delete globalThis.createImageBitmap; });
  }
  const assets = await loadRejectionAssets(async path => {
    const file = await readFile(new URL('../public/assets/bedroom/' + path, import.meta.url));
    if (!portrait && !path.startsWith('Characters/') && !path.includes('jorge.glb'))
      return { scene: new THREE.Group() };
    return loader.parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength), '');
  }, matchId);
  const world = new THREE.Scene();
  const camera = new THREE.Group();
  const lens = new THREE.PerspectiveCamera(80, portrait ? 9 / 16 : 16 / 9, .025, 170);
  camera.add(lens);
  const finishes = [];
  const ending = createRejection(THREE, { ...assets, camera, matchId, audioContext, seed: 0,
    isVr: () => vr, reducedEffects: () => gentle, detail: 'Faltou um objetivo.',
    onFinish: () => finishes.push(true) });
  world.add(camera, ending.group);
  ending.activate();
  t.after(() => {
    ending.dispose();
    assert.deepEqual(camera.children.map(child => child.uuid), [lens.uuid]);
    assert.equal(ending.group.parent, null);
    assert.equal(world.fog, null);
    assert.equal(world.background, null);
  });
  let elapsed = 0;
  const advance = time => {
    ending.tick(time - elapsed);
    elapsed = time;
  };
  return { ending, camera, lines, finishes, advance, environment: assets.environment };
}

const departures = {
  caio: 'Bicicleta do Caio', rafa: 'Porsche 911', bia: 'HB20', luiza: 'Jorge'
};

for (const [id, name] of Object.entries(departures)) {
  test(id + ' boards ' + name + ' and rides away before the joke', async t => {
    const { ending, camera, lines, finishes, advance } = await mount(t, id);
    const partner = ending.group.getObjectByName('Rejection partner');
    const hips = partner.getObjectByName('Hips');
    const ride = ending.group.getObjectByName(name);
    const seat = ride.getObjectByName('Rider seat');
    const wall = ending.group.getObjectByName('Breakaway wall');
    const car = id === 'rafa' || id === 'bia';
    assert.equal(Boolean(wall), car);
    assert.ok(partner.visible && !ride.visible);
    const position = node => node.getWorldPosition(new THREE.Vector3());
    const wallPart = wall?.children.at(-1);
    const intact = wallPart?.position.clone();
    advance(CRASH_TIME - .01);
    assert.ok(ride.visible);
    if (wall) assert.deepEqual(wallPart.position, intact);
    advance(CRASH_TIME + .34);
    if (wall) {
      assert.ok(intact.distanceTo(wallPart.position) > .25);
      assert.ok(ending.group.getObjectByName('Dust').visible);
    }
    assert.ok(position(hips).distanceTo(position(seat)) > .5);
    advance(6.04);
    const parked = position(ride);
    assert.ok(position(hips).distanceTo(position(seat)) < .06);
    assert.ok(position(partner.getObjectByName('WristL')).y > position(hips).y + .3);
    assert.equal(camera.rotation.z, 0);
    assert.ok(camera.position.y > 1);
    const foot = partner.getObjectByName('FootL');
    const ankle = position(foot).sub(position(hips));
    const rear = position(ride.getObjectByName('Rider seat')).y;
    advance(DEPART_TIME + .76);
    assert.ok(position(ride).x < parked.x - .6);
    assert.ok(position(hips).distanceTo(position(seat)) < .06);
    if (id === 'caio') assert.ok(ankle.distanceTo(position(foot).sub(position(hips))) > .13);
    if (id === 'luiza') {
      assert.ok(position(seat).y < rear);
      advance(DEPART_TIME + 2.08);
      assert.ok(ride.position.z < -9 && ride.position.y > 1);
    }
    advance(REJECTION_DURATION - .14);
    assert.ok(parked.distanceTo(position(ride)) > 11);
    assert.equal(partner.visible, ride.visible);
    assert.ok(!lines.includes('Não rolou!'));
    advance(REJECTION_DURATION + .01);
    assert.ok(lines.includes('Não rolou!'));
    assert.ok(lines.join(' ').includes(rejectionPhrase(id, 0)));
    assert.notEqual(rejectionPhrase(id, 0), rejectionPhrase(id, 1));
    assert.ok(lines.includes('Faltou um objetivo.'));
    assert.equal(finishes.length, 0);
    ending.tick(PHRASE_TIME);
    ending.tick(.25);
    assert.equal(finishes.length, 1);
  });
}

for (const [id, name] of Object.entries(departures)) {
  test(id + ' keeps support while boarding ' + name, async t => {
    const { ending, advance } = await mount(t, id);
    const actor = ending.group.getObjectByName('Rejection partner');
    const ride = ending.group.getObjectByName(name);
    const seat = ride.getObjectByName('Rider seat');
    const door = ride.getObjectByName('Driver door');
    const pos = node => node.getWorldPosition(new THREE.Vector3());
    const joint = bone => pos(actor.getObjectByName(bone));
    const floorL = joint('FootL').y, floorR = joint('FootR').y;
    const standing = joint('Hips').y;
    const planted = {};
    function checkFoot(side, ankle, floor, time) {
      if (time < 1 || Math.abs(ankle.y - floor) > .0005) {
        delete planted[side];
        return;
      }
      const toe = joint('Toe' + side);
      planted[side] ??= { ankle, toe };
      assert.ok(ankle.distanceTo(planted[side].ankle) < .004, side + ' ankle slid at ' + time);
      assert.ok(toe.distanceTo(planted[side].toe) < .004, side + ' toe slid at ' + time);
    }
    let lastKnee = joint('LowerLegR');
    let clearedSaddle = false;
    let restingToe;
    const support = ride.getObjectByName(id === 'caio' ? 'Left pedal' : 'Left stirrup');
    for (let frame = 1; frame <= 6*60; frame++) {
      const time = frame / 60;
      advance(time);
      const l = joint('FootL'), r = joint('FootR');
      const knee = joint('LowerLegR');
      assert.ok(knee.distanceTo(lastKnee) < .12, 'knee flipped at ' + time);
      lastKnee = knee;
      if (time < (door ? 4.98 : 3.76)) {
        assert.ok(Math.abs(Math.min(l.y-floorL, r.y-floorR)) < .02, 'lost ground at ' + time);
      }
      if (time < (door ? 4.99 : 3.86)) {
        checkFoot('L', l, floorL, time);
        checkFoot('R', r, floorR, time);
      }
      if (door) {
        assert.ok(joint('Hips').y <= standing + .035, 'driver went over the door');
        if (time <= DOOR_OPEN || time >= DOOR_SHUT) assert.ok(Math.abs(door.rotation.y) < .001);
        if (time >= 4.2 && time <= 4.55) assert.ok(door.rotation.y < -1);
        if (time >= 3.65 && time <= 3.88)
          assert.ok(joint('WristL').distanceTo(pos(ride.getObjectByName('Outside handle'))) < .04);
        if (time >= 4.88 && time <= 5.53)
          assert.ok(joint('WristL').distanceTo(pos(ride.getObjectByName('Inside pull'))) < .04);
        if (time >= 4.79 && time <= 4.9) assert.ok(r.y > floorR + .22 && l.y < floorL + .02);
      } else if (time >= 3.78) {
        const target = support.localToWorld(new THREE.Vector3(0,id === 'caio' ? .11 : .06,0));
        assert.ok(l.distanceTo(target) < .004, 'lost the pedal or stirrup at ' + time);
        const toe = support.worldToLocal(joint('ToeL'));
        restingToe ??= toe;
        assert.ok(toe.distanceTo(restingToe) < .004, 'toe slid on the pedal or stirrup at ' + time);
        const boot = seat.worldToLocal(r);
        if (boot.y > .07 && boot.z < -.3) clearedSaddle = true;
        if (time > 5.15) assert.ok(boot.x < -.1 && boot.y < -.2);
      }
    }
    if (!door) assert.ok(clearedSaddle);
  });
}

test('reduced effects keep a fixed wide shot throughout the drive', async t => {
  const { ending, camera, advance } = await mount(t, 'rafa', { gentle: true });
  const position = camera.position.clone(), orientation = camera.quaternion.clone();
  for (const time of [2, CRASH_TIME + .3, DEPART_TIME + .65, REJECTION_DURATION]) {
    advance(time);
    assert.ok(camera.position.equals(position));
    assert.ok(camera.quaternion.equals(orientation));
  }
  assert.equal(camera.position.y, ending.seatHeight);
});

test('the portrait shot of the Porsche stays inside the restaurant with a clear view of the driver', async t => {
  const { ending, environment, camera, advance } = await mount(t, 'rafa', { portrait: true });
  advance(4.78);
  ending.group.updateMatrixWorld(true);
  camera.updateMatrixWorld(true);
  const head = ending.group.getObjectByName('Head').getWorldPosition(new THREE.Vector3());
  const direction = head.clone().sub(camera.position);
  const distance = direction.length();
  const ray = new THREE.Raycaster(camera.position, direction.normalize(), .025, distance);
  assert.equal(ray.intersectObject(environment, true).length, 0);
  const screen = head.project(camera.children[0]);
  assert.ok(Math.abs(screen.x) < 1 && Math.abs(screen.y) < 1);
});

test('VR leaves the tracked camera untouched throughout the ride', async t => {
  const { camera, advance } = await mount(t, 'luiza', { vr: true });
  camera.position.set(.05, 1.5, 1.72);
  camera.rotation.set(.2, -.1, .03);
  const orientation = camera.quaternion.clone();
  for (const time of [1, CRASH_TIME + .3, DEPART_TIME + .65, REJECTION_DURATION]) {
    advance(time);
    assert.deepEqual(camera.position.toArray(), [.05, 1.5, 1.72]);
    assert.ok(camera.quaternion.equals(orientation));
  }
});

test('the four soundtracks have an entrance and a departure without clipping', () => {
  for (const { ride } of Object.values(REJECTION_VARIANTS)) {
    const samples = new Float32Array(Math.ceil(REJECTION_DURATION * EXIT_RATE));
    renderExitSound(ride, samples);
    assert.ok(samples.every(v => Math.abs(v) < 1));
    assert.ok(samples.subarray(EXIT_RATE, 3*EXIT_RATE).some(v => Math.abs(v) > .06));
    assert.ok(samples.subarray((DEPART_TIME+.15)*EXIT_RATE).some(v => Math.abs(v) > .045));
  }
});

test('holding skip stops audio and shows the joke before the car arrives', async t => {
  const calls = [];
  const node = () => ({ gain: {}, frequency: {}, delayTime: {}, connect() {}, disconnect() {} });
  const context = {
    state: 'running', currentTime: 0,
    createGain: node, createBiquadFilter: node, createDelay: node,
    createBuffer: (_, n) => ({ getChannelData: () => new Float32Array(n) }),
    createBufferSource: () => ({ ...node(), start: () => calls.push('start'), stop: () => calls.push('stop') })
  };
  const { ending, lines } = await mount(t, 'bia', { audioContext: () => context });
  ending.hold('Space', true);
  ending.tick(.3);
  ending.hold('Space', false);
  ending.hold('Enter', true);
  ending.tick(ENDING_HOLD - .1);
  assert.ok(!lines.includes('Não rolou!'));
  ending.tick(.11);
  assert.ok(lines.includes('Não rolou!'));
  ending.tick(CRASH_TIME);
  assert.equal(ending.group.getObjectByName('HB20').visible, false);
  assert.deepEqual(calls, ['start', 'stop']);
});

test('both character pickers open from the pause menu and respect the selected partner', t => {
  canvasStub(t);
  const status = { addEventListener() {} };
  document.getElementById = () => status;
  document.body = { classList: { add() {}, remove() {} } };
  let keydown;
  globalThis.window = { addEventListener: (_, handler) => { keydown = handler; } };
  t.after(() => { delete globalThis.window; });
  const previews = [];
  const menu = createGameMenu(THREE, { object3D: new THREE.Scene() }, new Promise(() => {}), {
    canPreviewEnding: () => true, lastPartner: () => 'bia',
    endingCharacters: Object.keys(REJECTION_VARIANTS).map(id => ({ id, name: id })),
    previewEnding: (...args) => previews.push(args)
  });
  const press = key => keydown({ key, target: {}, preventDefault() {} });
  press('Escape');
  assert.match(status.textContent, /Ver casamento, Levar um fora/);
  press('ArrowDown');
  press('ArrowDown');
  press('Enter');
  assert.match(status.textContent, /caio, rafa, bia, luiza/);
  press('Enter');
  assert.equal(menu.visible, false);
  press('Escape');
  press('ArrowDown');
  press('Enter');
  press('ArrowDown');
  press('Enter');
  assert.deepEqual(previews, [['rejection', 'bia'], ['wedding', 'luiza']]);
});
