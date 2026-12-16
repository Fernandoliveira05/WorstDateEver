import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createOpeningSequence } from '../src/cinematic/opening-sequence-controller.js';
import { createAnchorRegistry } from '../src/cinematic/scene-anchor.js';
import { computeBedroomAnchors } from '../src/cinematic/bedroom-anchors.mjs';

const bedroom = {
  windowSill: { min: [-1.95, .95, -2.499], max: [-.05, 1, -2.249] },
  windowOpening: { min: [-1.699, 1.002, -2.555], max: [-.301, 2.199, -2.545] },
  wall: { inner: -2.5, outer: -2.62 },
  curtains: [
    { min: [-1.99, .97, -2.44], max: [-1.48, 2.34, -2.31] },
    { min: [-.52, .97, -2.44], max: [-.01, 2.34, -2.31] }
  ],
  bed: { min: [.65, .35, .465], max: [1.65, .658, 2.37] },
  phone: { position: [.3, .686, 2.21], normal: [0, 1, 0], up: [0, 0, -1] },
  roomPoint: [-.15, 1.53, .8]
};

function rig({ vrSupported = false, startAt } = {}) {
  const log = [];
  const menu = {
    mode: null,
    show(mode) { this.mode = mode; log.push('screen:' + mode); },
    release() { this.mode = null; log.push('screen:released'); },
    hover() { return null; }, press() { return false; }, up() { return null; },
    activate(id) { if (id === 'start') { controller.start(); return true; } return false; },
    tick() {}
  };
  const vibration = { start: p => log.push('buzz:' + p), stop: () => log.push('buzz:stop'), reset: () => log.push('buzz:reset'), tick() {} };
  const audio = { load: async () => true, ring: k => log.push('ring:' + k), stopRing: () => log.push('ring:stop'), tap: () => log.push('tap'), buzz() {} };
  let held = false;
  let resolveVr;
  const vr = {
    supported: async () => vrSupported,
    request: () => { log.push('vr:request'); return new Promise(resolve => { resolveVr = resolve; }); }
  };
  const cameraObject = new THREE.Object3D();
  const threeCamera = new THREE.PerspectiveCamera(80);
  const anchors = createAnchorRegistry(THREE).setAll(computeBedroomAnchors(bedroom));
  const controller = createOpeningSequence({
    THREE, cameraObject, threeCamera, anchors, menu, vibration, audio, startAt,
    eyelids: { set() {} }, relief: { show() {}, hide() {}, tick() {} }, airflow: { enable() {}, gust() {}, follow() {}, tick() {} },
    vr, hooks: { phoneHeld: () => held, releaseCamera: () => log.push('camera:released'), placePlayer() {} }
  });
  const run = (seconds, step = 1 / 30) => { for (let t = 0; t < seconds; t += step) controller.tick(step); };
  return { controller, log, run, cameraObject, anchors, setHeld: v => { held = v; }, resolveVr: v => resolveVr?.(v), menu };
}

test('the full opening plays to the menu and waits there forever', async () => {
  const { controller, log, run, cameraObject } = rig();
  await Promise.resolve();
  assert.equal(controller.state, 'INITIALIZING');
  run(3);
  assert.equal(controller.state, 'INITIALIZING', 'needs the first gesture');
  controller.begin();
  run(80);
  assert.equal(controller.state, 'MAIN_MENU_IDLE');
  // The first ring lit, rang, stopped, went dark, then the menu — in that order.
  const phone = log.filter(entry => /^(screen|ring|buzz):/.test(entry));
  const order = ['screen:activation', 'ring:first', 'buzz:soft', 'ring:stop', 'screen:dark', 'screen:menu'].map(e => phone.indexOf(e));
  assert.ok(order.every((v, i) => v >= 0 && (i === 0 || v > order[i - 1])), phone.join(' '));
  assert.ok(!log.includes('ring:second'));
  // The camera ends close above the real phone.
  assert.ok(cameraObject.position.distanceTo(new THREE.Vector3(.3, .686, 2.21)) < .35);
  run(120);
  assert.equal(controller.state, 'MAIN_MENU_IDLE', 'no timeout');
});

test('desktop: COMEÇAR → second ring → wake-up → gameplay; pickup ends the opening', async () => {
  const { controller, log, run, setHeld, menu } = rig({ startAt: 'MAIN_MENU_IDLE' });
  await new Promise(resolve => setTimeout(resolve, 0));
  run(.5);
  assert.equal(menu.mode, 'menu');
  menu.activate('start');
  assert.ok(log.includes('tap'));
  assert.ok(!log.includes('vr:request'), 'no VR request without support');
  run(1.2);
  assert.equal(controller.state, 'SECOND_PHONE_RING');
  assert.ok(log.includes('ring:second') && log.includes('buzz:strong'));
  assert.equal(menu.mode, 'incoming');
  run(3);
  assert.equal(controller.state, 'WAKE_UP');
  run(6);
  assert.equal(controller.state, 'FIRST_PERSON_GAMEPLAY');
  assert.ok(log.includes('camera:released'));
  assert.ok(!log.slice(log.indexOf('ring:second')).includes('ring:stop'), 'still ringing in gameplay');
  assert.equal(controller.active, true);
  setHeld(true);
  run(.1);
  assert.equal(controller.active, false);
  assert.ok(log.includes('screen:released'));
});

test('VR: COMEÇAR requests the session inside the gesture; wake-up waits for it', async () => {
  const { controller, log, run, resolveVr, menu } = rig({ startAt: 'MAIN_MENU_IDLE', vrSupported: true });
  await new Promise(resolve => setTimeout(resolve, 0));
  run(.2);
  menu.activate('start');
  assert.ok(log.includes('vr:request'), 'requested synchronously');
  run(6);
  assert.equal(controller.state, 'SECOND_PHONE_RING', 'holds until the session decision');
  controller.setImmersive(true);
  resolveVr(true);
  await Promise.resolve(); await Promise.resolve();
  run(.1);
  assert.equal(controller.state, 'WAKE_UP');
  assert.equal(controller.ownsCamera, false, 'never drives the headset');
});

test('skip jumps to the menu with the phone quiet', async () => {
  const { controller, log, run } = rig();
  await Promise.resolve();
  controller.begin();
  run(10);
  assert.ok(controller.skip());
  run(.1);
  assert.equal(controller.state, 'MAIN_MENU_IDLE');
  assert.ok(log.includes('screen:menu'));
  assert.equal(controller.skip(), false);
});
