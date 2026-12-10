import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { WebGLRenderLists } from 'three/src/renderers/webgl/WebGLRenderLists.js';
import {
  CAPTION_UI, END_SCREEN, UI_LAYER, UI_VIEW, applyUiLayer, clampViewDistance,
  createPanelFollow, fontDegrees
} from '../src/ui-layout.mjs';
import { cardWidth, INTERACTION_STYLE } from '../src/date/interaction-arc.mjs';
import { QTE_MENU, qteMenuAnchor, qteMenuSlots } from '../src/date/qte.mjs';

test('late physical props and the QTE cup sort below readable UI in the Three render list', () => {
  const scene = new THREE.Scene();
  const mesh = () => new THREE.Mesh(
    new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial({ transparent: true }));
  const text = applyUiLayer(mesh(), UI_LAYER.hudText);
  const panel = applyUiLayer(mesh(), UI_LAYER.hudPanel);
  const card = applyUiLayer(mesh(), UI_LAYER.worldCard);
  const cup = applyUiLayer(mesh(), UI_LAYER.worldEffect, { depthTest: true });
  const menu = applyUiLayer(mesh(), UI_LAYER.menu);
  const pointer = applyUiLayer(mesh(), UI_LAYER.menuPointer);
  const fade = applyUiLayer(mesh(), UI_LAYER.transition);
  const lateProp = mesh();
  const list = new WebGLRenderLists().get(scene, 0);
  list.init();
  for (const item of [text, cup, panel, card, pointer, fade, menu, lateProp])
    list.push(item, item.geometry, item.material, 0, item === lateProp ? 0.1 : 1.5, null);
  list.sort();
  assert.deepEqual(list.transparent.map(item => item.object),
    [lateProp, cup, card, panel, text, menu, pointer, fade]);
  assert.ok(cup.material.depthTest);
  assert.ok(lateProp.material.depthTest);
  assert.equal(text.material.depthTest, false);
  assert.equal(text.material.depthWrite, false);
  assert.equal(text.material.fog, false);
});

test('caption and summary retain body text size at their initial viewing poses', () => {
  assert.ok(fontDegrees({
    fontPx: CAPTION_UI.bodyMinPx, canvasHeight: CAPTION_UI.canvasHeight,
    planeHeight: CAPTION_UI.height,
    distance: Math.hypot(CAPTION_UI.distance, CAPTION_UI.offsetY)
  }) >= UI_VIEW.bodyDegrees);
  assert.ok(fontDegrees({
    fontPx: END_SCREEN.bodyMinPx, canvasHeight: END_SCREEN.canvasHeight,
    planeHeight: END_SCREEN.height, distance: Math.hypot(END_SCREEN.distance, END_SCREEN.drop)
  }) >= UI_VIEW.bodyDegrees);
});

test('near clamp handles a close card, a coincident center and a card already in range', () => {
  const viewer = new THREE.Vector3(1, 1.5, 2);
  const away = new THREE.Vector3(0, 1.5, 0);
  assert.ok(clampViewDistance(away.clone(), viewer).equals(away));
  for (const target of [viewer.clone().add(new THREE.Vector3(.1, -.2, 0)), viewer.clone()]) {
    const clamped = clampViewDistance(target, viewer, .8);
    assert.ok(Math.abs(clamped.distanceTo(viewer) - .8) < 1e-8);
  }
});

test('QTE cards preserve spacing for every supported count and anchor with vertical gaze', () => {
  for (let count = 1; count <= 9; count++) {
    const slots = qteMenuSlots(count);
    slots.slice(1).forEach((slot, index) => {
      assert.ok(slot.x - slots[index].x >= cardWidth(count) + INTERACTION_STYLE.cardGap - 1e-8);
    });
  }
  const viewer = [0, 1.6, 0];
  const anchor = qteMenuAnchor(viewer, viewer, [0, 1, 0]);
  assert.deepEqual(anchor, [0, viewer[1] - QTE_MENU.eyeDrop, -QTE_MENU.distance]);
});

const head = (yaw, pitch = 0, roll = 0) => new THREE.Quaternion()
  .setFromEuler(new THREE.Euler(pitch, yaw, roll, 'YXZ'));

test('panel stays level and fixed through small turns, then settles after a larger turn', () => {
  const panel = new THREE.Object3D();
  const follow = createPanelFollow(THREE, { distance: END_SCREEN.distance, drop: END_SCREEN.drop });
  const position = new THREE.Vector3(3, 1.24, 4);
  follow.update(panel, position, head(.3, .35, -.32), 0);
  const start = panel.position.clone();
  assert.ok(Math.abs(start.y - (position.y - END_SCREEN.drop)) < 1e-8);
  assert.ok(panel.quaternion.angleTo(head(.3)) < 1e-7);
  follow.update(panel, position, head(.48, .6, .1), 1 / 60);
  assert.ok(panel.position.equals(start));
  follow.update(panel, position, head(1.0, .25, -.4), 1 / 60);
  assert.ok(panel.position.distanceTo(start) > 0 && panel.position.distanceTo(start) < .2);
  for (let i = 0; i < 90; i++) follow.update(panel, position, head(1.0, .38, -.4), 1 / 60);
  assert.ok(panel.quaternion.angleTo(head(1.0)) < .001);
  assert.ok(Math.abs(panel.position.distanceTo(position) - END_SCREEN.distance) < .002);
});

test('a reversal, a teleport and a reopen keep the panel out of the near viewing zone', () => {
  const panel = new THREE.Object3D();
  const follow = createPanelFollow(THREE, { distance: END_SCREEN.distance });
  const seated = new THREE.Vector3(0, 1.24, 0);
  const standing = new THREE.Vector3(5, 1.72, -3);
  const check = (position, yaw) => {
    const facing = new THREE.Vector3(0, 0, -1).applyQuaternion(head(yaw));
    assert.ok(panel.position.clone().sub(position).addScaledVector(facing, -END_SCREEN.distance).length() < 1e-8);
    assert.ok(panel.quaternion.angleTo(head(yaw)) < 1e-7);
  };
  follow.update(panel, seated, head(0), 1 / 60);
  follow.update(panel, seated, head(Math.PI, .3, -.2), 1 / 60);
  check(seated, Math.PI);
  follow.update(panel, standing, head(Math.PI), 1 / 60);
  check(standing, Math.PI);
  follow.reset();
  follow.update(panel, standing, head(.2, .4), 0);
  check(standing, .2);
});
