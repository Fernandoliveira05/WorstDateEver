import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import * as THREE from 'three';
import {
  CAPTION_UI, END_SCREEN, MENU_UI, UI_LAYER, UI_VIEW, angularDegrees, applyUiLayer,
  clampViewDistance, comfortDistance, createPanelFollow, fontDegrees, fontPixels,
  headPanelPose, physicalHeight, yawOnlyQuaternion
} from '../src/ui-layout.mjs';
import { QTE_MENU } from '../src/date/qte.mjs';
import { SKILL_UI } from '../src/date/physical-interactions.mjs';

const root = new URL('../', import.meta.url).pathname;

test('layers are one monotonically increasing scheme', () => {
  const order = ['worldProp', 'worldLabel', 'worldCard', 'worldCardText', 'worldCue',
    'worldEffect', 'screenShade', 'screenFlash', 'hudPanel', 'hudMeter', 'hudText',
    'modal', 'modalText', 'transition'];
  for (let i = 1; i < order.length; i++)
    assert.ok(UI_LAYER[order[i - 1]] < UI_LAYER[order[i]],
      `${order[i - 1]} must sort below ${order[i]}`);
  // The text input (transcript) is above every world object, world label, card
  // and HUD panel, so nothing added later can cover it except a modal.
  assert.ok(UI_LAYER.hudText > UI_LAYER.worldEffect);
  assert.ok(UI_LAYER.hudText > UI_LAYER.hudPanel);
  assert.ok(UI_LAYER.hudText < UI_LAYER.modal);
});

test('comfort distances stay inside the reading band and never inside the face', () => {
  for (const [name, distance] of [['caption', CAPTION_UI.distance], ['end screen', END_SCREEN.distance],
    ['menu', MENU_UI.distance], ['qte', QTE_MENU.distance], ['skill', SKILL_UI.distance]]) {
    assert.ok(distance >= UI_VIEW.minDistance, `${name} is closer than the near limit`);
    assert.ok(distance >= UI_VIEW.comfortMin && distance <= UI_VIEW.comfortMax,
      `${name} at ${distance} m is outside the comfortable 1.2-2.0 m band`);
  }
  assert.equal(comfortDistance(.2), UI_VIEW.comfortMin);
  assert.equal(comfortDistance(9), UI_VIEW.comfortMax);
  assert.equal(comfortDistance(1.6), 1.6);
});

test('angular helpers match the 1.5 degree body-copy rule', () => {
  assert.ok(Math.abs(angularDegrees(1, 1) - 53.13) < .05);
  assert.ok(Math.abs(physicalHeight(UI_VIEW.bodyDegrees, 1.6) - .0419) < .0005);
  const px = fontPixels({ degrees: UI_VIEW.bodyDegrees, distance: 1.6, planeHeight: .6, canvasHeight: 620 });
  assert.equal(px, 44);
  assert.ok(fontDegrees({ fontPx: px, canvasHeight: 620, planeHeight: .6, distance: 1.6 }) >= 1.5);
});

test('the conversation transcript stays readable when it shrinks to fit', () => {
  const degrees = fontDegrees({ fontPx: CAPTION_UI.bodyMinPx, canvasHeight: CAPTION_UI.canvasHeight,
    planeHeight: CAPTION_UI.height, distance: CAPTION_UI.distance });
  assert.ok(degrees >= UI_VIEW.bodyDegrees, `caption body is ${degrees.toFixed(2)} deg`);
  // The speaker tab and status line are secondary copy: at least 1 degree.
  const tab = fontDegrees({ fontPx: 68, canvasHeight: 146, planeHeight: .073, distance: CAPTION_UI.distance });
  assert.ok(tab >= UI_VIEW.auxDegrees, `speaker tab is ${tab.toFixed(2)} deg`);
  const status = fontDegrees({ fontPx: 40, canvasHeight: CAPTION_UI.statusCanvas,
    planeHeight: CAPTION_UI.statusHeight, distance: CAPTION_UI.distance });
  assert.ok(status >= UI_VIEW.auxDegrees, `status line is ${status.toFixed(2)} deg`);
});

test('the end-of-date summary is a comfortable modal panel', () => {
  assert.ok(END_SCREEN.distance >= 1.2 && END_SCREEN.distance <= 2.0);
  // The smallest body size used by the draw loop (61, 58, 55, 52, 49, 46).
  const degrees = fontDegrees({ fontPx: 46, canvasHeight: END_SCREEN.canvasHeight,
    planeHeight: END_SCREEN.height, distance: END_SCREEN.distance });
  assert.ok(degrees >= UI_VIEW.bodyDegrees, `summary body is ${degrees.toFixed(2)} deg`);
  const title = fontDegrees({ fontPx: END_SCREEN.titlePx, canvasHeight: END_SCREEN.canvasHeight,
    planeHeight: END_SCREEN.height, distance: END_SCREEN.distance });
  assert.ok(title >= 2 * UI_VIEW.bodyDegrees);
  // Wide enough for the copy, but not so wide it leaves the field of view.
  assert.ok(angularDegrees(END_SCREEN.width, END_SCREEN.distance) < 60);
  assert.ok(END_SCREEN.background > 2 * 2 * END_SCREEN.distance);
});

test('clampViewDistance pushes targets out of the player face', () => {
  const point = clampViewDistance([0, 1.5, -.2], [0, 1.5, 0]);
  assert.ok(Math.abs(point[2] + UI_VIEW.minDistance) < 1e-9);
  assert.deepEqual(clampViewDistance([0, 1, -2], [0, 1, 0]), [0, 1, -2]);
  assert.deepEqual(clampViewDistance([0, 0, 0], [0, 0, 0]), [0, 0, 0]);
});

test('yaw-only orientation ignores head pitch and roll', () => {
  const head = new THREE.Quaternion().setFromEuler(new THREE.Euler(.6, .8, -.35, 'YXZ'));
  const yaw = yawOnlyQuaternion(THREE, head);
  const euler = new THREE.Euler().setFromQuaternion(yaw, 'YXZ');
  assert.ok(Math.abs(euler.y - .8) < 1e-9);
  assert.ok(Math.abs(euler.x) < 1e-9);
  assert.ok(Math.abs(euler.z) < 1e-9);
  // The panel faces the player and stays level.
  const pose = headPanelPose(THREE, new THREE.Vector3(0, 1.6, 0), head,
    { distance: 1.6, drop: .04 });
  assert.ok(Math.abs(pose.position.y - 1.56) < 1e-9);
  const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(pose.quaternion);
  assert.ok(Math.abs(forward.y) < 1e-9);
  assert.ok(Math.abs(pose.position.distanceTo(new THREE.Vector3(0, 1.6, 0)) - Math.hypot(1.6, .04)) < 1e-6);
});

test('panel follow keeps its anchor while looking around, recentres when the head turns or walks', () => {
  const object = new THREE.Object3D();
  const follow = createPanelFollow(THREE, { distance: 1.6, drop: 0 });
  const head = new THREE.Vector3(0, 1.6, 0);
  const facing = () => new THREE.Quaternion();
  follow.update(object, head, facing(), 1 / 60);
  assert.deepEqual(object.position.toArray().map(value => +value.toFixed(4)), [0, 1.6, -1.6]);

  // Small head turn: the panel stays put (no swimming).
  const small = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, .2, 0));
  const before = object.position.clone();
  follow.update(object, head, small, 1 / 60);
  assert.ok(object.position.distanceTo(before) < 1e-9);

  // Large turn: the anchor moves to the new yaw and the panel damps towards it.
  const large = new THREE.Quaternion().setFromEuler(new THREE.Euler(.5, 1.2, .2, 'YXZ'));
  follow.update(object, head, large, 1 / 60);
  const anchor = follow.anchor.position;
  const toPanel = anchor.clone().sub(head);
  assert.ok(Math.abs(toPanel.length() - 1.6) < 1e-6);
  assert.ok(Math.abs(toPanel.y) < 1e-9);
  assert.ok(object.position.distanceTo(before) > 0);
  object.quaternion.setFromEuler(new THREE.Euler(.5, 1.2, .2));
  follow.update(object, head, large, .25);
  for (let i = 0; i < 60; i++) follow.update(object, head, large, 1 / 60);
  assert.ok(object.position.distanceTo(anchor) < .02);
  const level = new THREE.Euler().setFromQuaternion(object.quaternion, 'YXZ');
  assert.ok(Math.abs(level.x) < .02 && Math.abs(level.z) < .02);

  // Walking away re-centres the panel.
  const walked = new THREE.Vector3(1.2, 1.6, 0);
  follow.update(object, walked, facing(), 1 / 60);
  assert.ok(Math.abs(follow.anchor.position.x - 1.2) < 1e-6);
});

test('applyUiLayer removes depth testing and sorts the mesh', () => {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ transparent: true }));
  applyUiLayer(mesh, UI_LAYER.hudText);
  assert.equal(mesh.renderOrder, UI_LAYER.hudText);
  assert.equal(mesh.material.depthTest, false);
  assert.equal(mesh.material.depthWrite, false);
});

function sourceFiles(directory, found = []) {
  for (const entry of readdirSync(directory)) {
    const path = join(directory, entry);
    if (statSync(path).isDirectory()) sourceFiles(path, found);
    else if (/\.(mjs|js)$/.test(entry)) found.push(path);
  }
  return found;
}

test('no non-UI module assigns itself a render order in the HUD or modal band', () => {
  // Debug visualisations may draw over everything; normal world content may
  // never claim the interface bands, which is what let late props cover the
  // transcript before.
  const exempt = new Set(['src/date/npc-ragdoll-debug.mjs']);
  for (const file of sourceFiles(join(root, 'src'))) {
    const name = relative(root, file).replaceAll('\\', '/');
    if (exempt.has(name)) continue;
    const source = readFileSync(file, 'utf8');
    for (const match of source.matchAll(/renderOrder\s*=\s*(\d+)/g)) {
      const value = Number(match[1]);
      assert.ok(value < UI_LAYER.hudPanel,
        `${name} claims renderOrder ${value} inside the HUD band`);
    }
  }
});

test('the date HUD and end screen use the shared scheme and distance', () => {
  const venue = readFileSync(join(root, 'src/date/venue.js'), 'utf8');
  assert.match(venue, /captionRig\.position\.set\(0, -\.74, -CAPTION_UI\.distance\)/);
  assert.match(venue, /applyUiLayer\(heading, UI_LAYER\.hudText\)/);
  assert.match(venue, /applyUiLayer\(background, UI_LAYER\.worldCard\)/);
  assert.match(venue, /createPanelFollow\(THREE, \{ distance: END_SCREEN\.distance/);
  assert.doesNotMatch(venue, /group\.position\.set\(0, 0, -\.36\)/);
  const menu = readFileSync(join(root, 'src/game-menu.js'), 'utf8');
  assert.match(menu, /createPanelFollow\(THREE, \{ distance \}\)/);
  assert.match(menu, /UI_LAYER\.modal/);
});
