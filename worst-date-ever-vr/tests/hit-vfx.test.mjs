// T6a hit VFX: procedural feedback sprites for the date.
// These tests run headless in Node (DataTextures only, no canvas/WebGL) and
// exercise the contract the reaction state machine (T5) will call:
// lifetimes, level scaling, bone parenting, the shared 8-sprite budget,
// disposal and the absence of timer-based scheduling.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { createHitVfx, HIT_VFX_LIMITS, headBlushPatch } from '../src/date/hit-vfx.js';

const MODULE_URL = new URL('../src/date/hit-vfx.js', import.meta.url);
const close = (a, b, tolerance = 1e-6) => assert.ok(Math.abs(a - b) <= tolerance,
  `${a} not within ${tolerance} of ${b}`);

function rig() {
  const scene = new THREE.Scene();
  const actor = new THREE.Group();
  actor.name = 'Venue actor 0';
  const hips = new THREE.Bone();
  hips.name = 'Hips';
  const spine = new THREE.Bone();
  spine.name = 'Spine';
  hips.add(spine);
  const chest = new THREE.Bone();
  chest.name = 'Chest';
  spine.add(chest);
  const neck = new THREE.Bone();
  neck.name = 'Neck';
  chest.add(neck);
  const head = new THREE.Bone();
  head.name = 'Head';
  neck.add(head);
  const joints = {};
  for (const [name, parent, position] of [
    ['UpperArmL', chest, [-.16, .15, 0]], ['UpperArmR', chest, [.16, .15, 0]],
    ['LowerArmL', null, [0, -.22, 0]], ['LowerArmR', null, [0, -.22, 0]],
    ['WristL', null, [0, -.20, 0]], ['WristR', null, [0, -.20, 0]],
    ['UpperLegL', hips, [-.09, -.05, 0]], ['UpperLegR', hips, [.09, -.05, 0]],
    ['LowerLegL', null, [0, -.28, 0]], ['LowerLegR', null, [0, -.28, 0]]
  ]) {
    const bone = new THREE.Bone();
    bone.name = name;
    joints[name] = bone;
    bone.position.set(...position);
    if (parent) parent.add(bone);
  }
  // Re-parent the lower chains now that every bone exists.
  joints.UpperArmL.add(joints.LowerArmL);
  joints.LowerArmL.add(joints.WristL);
  joints.UpperArmR.add(joints.LowerArmR);
  joints.LowerArmR.add(joints.WristR);
  joints.UpperLegL.add(joints.LowerLegL);
  joints.UpperLegR.add(joints.LowerLegR);
  chest.position.y = .48;
  neck.position.y = .20;
  head.position.y = .16;
  actor.add(hips);
  scene.add(actor);
  scene.updateMatrixWorld(true);
  const bones = { Hips: hips, Spine: spine, Chest: chest, Neck: neck, Head: head, ...joints };
  return { scene, actor, bones, head, armL: joints.UpperArmL };
}

const camera = () => {
  const cam = new THREE.PerspectiveCamera(55, 1, .01, 50);
  cam.position.set(0, 1.55, 1.38);
  cam.updateMatrixWorld(true);
  return cam;
};

const make = (parts = rig()) => ({
  ...parts,
  cam: camera(),
  vfx: createHitVfx(THREE, { scene: parts.scene, actor: parts.actor, bones: parts.bones })
});

test('createHitVfx exposes the documented contract and finds bones from the actor', () => {
  const parts = rig();
  const vfx = createHitVfx(THREE, { scene: parts.scene, actor: parts.actor });
  for (const key of ['dizzy', 'xEyes', 'redness', 'puff', 'update', 'dispose']) {
    assert.equal(typeof vfx[key], 'function', key);
  }
  assert.equal(vfx.stats.disposed, false);
  assert.equal(vfx.stats.poolSize, HIT_VFX_LIMITS.maxSprites);
  assert.equal(vfx.stats.liveSprites, 0);
  assert.ok(vfx.roots.anchors.has(parts.head) === false, 'anchors are lazy');
  vfx.dispose();
});

test('dizzy ring scales its sprite count, spin and opacity with severity', () => {
  const low = make();
  const high = make();
  low.vfx.dizzy(true, .1);
  high.vfx.dizzy(true, 1);
  assert.equal(low.vfx.stats.dizzy.count, HIT_VFX_LIMITS.dizzyMin);
  assert.equal(high.vfx.stats.dizzy.count, HIT_VFX_LIMITS.dizzyMax);
  assert.ok(high.vfx.stats.dizzy.speed > low.vfx.stats.dizzy.speed);
  assert.ok(high.vfx.stats.dizzy.opacity > low.vfx.stats.dizzy.opacity);
  assert.ok(high.vfx.stats.dizzy.duration > low.vfx.stats.dizzy.duration);
  assert.equal(high.vfx.roots.dizzy.children.length, 5);
  low.vfx.dispose();
  high.vfx.dispose();
});

test('dizzy treats a number as severity and turns the ring off on request', () => {
  const parts = make();
  parts.vfx.dizzy(.55);
  assert.equal(parts.vfx.stats.dizzy.active, true);
  assert.equal(parts.vfx.stats.dizzy.level, .55);
  assert.equal(parts.vfx.stats.dizzy.count, 4);
  parts.vfx.dizzy(false);
  assert.equal(parts.vfx.stats.dizzy.active, false);
  assert.equal(parts.vfx.stats.liveSprites, 0);
  assert.equal(parts.vfx.roots.dizzy.parent, null);
  parts.vfx.dispose();
});

test('dizzy auto-expires and re-requesting does not extend the deadline', () => {
  const parts = make();
  parts.vfx.dizzy(true, .6);
  const duration = parts.vfx.stats.dizzy.duration;
  parts.vfx.update(.5, parts.cam);
  parts.vfx.dizzy(true, 1); // an ongoing reaction re-asserting the level
  close(parts.vfx.stats.dizzy.duration, duration);
  parts.vfx.update(duration, parts.cam);
  assert.equal(parts.vfx.stats.dizzy.active, false);
  assert.equal(parts.vfx.stats.liveSprites, 0);
  parts.vfx.dispose();
});

test('dizzy and X-eyes are parented to the Head bone and follow it when the ragdoll moves', () => {
  const parts = make();
  parts.vfx.dizzy(true, 1);
  parts.vfx.xEyes(true);
  const anchor = parts.vfx.roots.anchors.get(parts.head);
  assert.ok(anchor, 'Head anchor exists');
  assert.equal(anchor.parent, parts.head);
  assert.equal(parts.vfx.roots.dizzy.parent, anchor);
  assert.equal(parts.vfx.roots.xEyes.parent, anchor);
  assert.equal(parts.vfx.roots.xEyes.children.length, 2);

  const before = parts.vfx.roots.xEyes.getWorldPosition(new THREE.Vector3());
  parts.head.position.y += .40;
  parts.scene.updateMatrixWorld(true);
  const after = parts.vfx.roots.xEyes.getWorldPosition(new THREE.Vector3());
  close(after.y - before.y, .40, 1e-5);

  parts.vfx.xEyes(false);
  assert.equal(parts.vfx.roots.xEyes.parent, null);
  parts.vfx.dispose();
});

test('X eyes toggle idempotently and survive repeated calls', () => {
  const parts = make();
  parts.vfx.xEyes(true);
  parts.vfx.xEyes(true);
  assert.equal(parts.vfx.stats.xEyes, true);
  assert.equal(parts.vfx.roots.xEyes.children.length, 2);
  parts.vfx.xEyes(false);
  parts.vfx.xEyes(false);
  assert.equal(parts.vfx.stats.xEyes, false);
  parts.vfx.dispose();
});

test('redness resolves region aliases, fades in/out and is removed at ttl', () => {
  const parts = make();
  const handle = parts.vfx.redness('armL', .8, 1.2);
  assert.equal(handle.bone, 'UpperArmL');
  assert.equal(parts.vfx.stats.redness.length, 1);
  const entry = parts.vfx.stats.redness[0];
  assert.equal(entry.bone, 'UpperArmL');
  close(entry.strength, .8);
  close(entry.ttl, 1.2);

  const anchor = parts.vfx.roots.anchors.get(parts.armL);
  assert.ok(anchor, 'redness created a bone anchor');
  assert.equal(anchor.parent, parts.armL);
  // The patch is a camera-facing quad (a pooled sprite + map never drew on
  // this rig), so it is a Mesh named hit-vfx-redness-*, not an isSprite.
  const patch = anchor.children.find(child => /^hit-vfx-redness-/.test(child.name));
  assert.ok(patch && patch.isMesh, 'redness quad is attached to the bone anchor');

  parts.scene.updateMatrixWorld(true);
  parts.vfx.update(.05, parts.cam);
  assert.ok(patch.material.opacity > 0, 'redness fades in');
  const mid = patch.material.opacity;

  parts.vfx.update(1.2, parts.cam);
  assert.equal(parts.vfx.stats.redness.length, 0);
  assert.equal(parts.vfx.stats.liveSprites, 0);
  assert.ok(mid > 0);
  parts.vfx.dispose();
});

test('redness can be stopped early, refreshed, and refuses unknown bones', () => {
  const parts = make();
  const handle = parts.vfx.redness('torso', .6, 4);
  assert.ok(handle);
  const before = parts.vfx.roots.anchors.get(parts.bones.Chest).children.length;
  parts.vfx.redness('torso', .9, 5);
  assert.equal(parts.vfx.stats.redness.length, 1, 'refresh reuses the patch');
  close(parts.vfx.stats.redness[0].strength, .9);
  assert.equal(parts.vfx.roots.anchors.get(parts.bones.Chest).children.length, before);
  handle.stop();
  assert.equal(parts.vfx.stats.redness.length, 0);
  assert.equal(parts.vfx.stats.liveSprites, 0);
  assert.equal(parts.vfx.redness('not-a-bone', 1, 2), null);
  parts.vfx.dispose();
});

test('a zero-strength redness clears an existing patch', () => {
  const parts = make();
  parts.vfx.redness('legL', 1, 5);
  assert.equal(parts.vfx.stats.redness.length, 1);
  parts.vfx.redness('legL', 0);
  assert.equal(parts.vfx.stats.redness.length, 0);
  parts.vfx.dispose();
});

test('landing puff spawns recycled dust sprites and expires on its own', () => {
  const parts = make();
  assert.equal(parts.vfx.puff([0, 0, 0]), true);
  assert.ok(parts.vfx.stats.puffs >= 1 && parts.vfx.stats.puffs <= HIT_VFX_LIMITS.puffsPerBurst);
  const children = parts.vfx.roots.puffs.children.length;
  assert.equal(children, parts.vfx.stats.puffs);
  assert.equal(parts.vfx.puff({ x: 0, y: 0, z: 0 }), true);
  assert.ok(parts.vfx.roots.puffs.children.length <= HIT_VFX_LIMITS.puffsPerBurst + 2);
  parts.vfx.update(HIT_VFX_LIMITS.puffLife + .01, parts.cam);
  assert.equal(parts.vfx.stats.puffs, 0);
  assert.equal(parts.vfx.roots.puffs.children.length, 0);
  parts.vfx.dispose();
});

test('the shared pool never exceeds eight live sprites', () => {
  const parts = make();
  parts.vfx.dizzy(true, 1);
  for (const region of ['head', 'torso', 'armL', 'armR', 'legL']) parts.vfx.redness(region, .8, 3);
  for (let i = 0; i < 4; i++) parts.vfx.puff([i, 1, 0]);
  assert.ok(parts.vfx.stats.liveSprites <= HIT_VFX_LIMITS.maxSprites,
    `live ${parts.vfx.stats.liveSprites}`);
  assert.equal(parts.vfx.stats.poolSize, HIT_VFX_LIMITS.maxSprites);
  assert.ok(parts.vfx.stats.redness.length <= HIT_VFX_LIMITS.rednessMax);
  for (let i = 0; i < 200; i++) parts.vfx.update(1 / 60, parts.cam);
  assert.ok(parts.vfx.stats.liveSprites <= HIT_VFX_LIMITS.maxSprites);
  parts.vfx.dispose();
});

test('update recycles sprites without growing the scene, actor or pool', () => {
  const parts = make();
  const sceneChildren = parts.scene.children.length;
  const actorChildren = parts.actor.children.length;
  parts.vfx.dizzy(true, 1);
  parts.vfx.xEyes(true);
  parts.vfx.redness('chest', .7, 8);
  const poolSize = parts.vfx.stats.poolSize;
  for (let i = 0; i < 60; i++) {
    if (i % 5 === 0) parts.vfx.puff([0, .2, 0]);
    parts.vfx.update(1 / 30, parts.cam);
    assert.equal(parts.scene.children.length, sceneChildren, 'scene child count stable');
    assert.equal(parts.actor.children.length, actorChildren, 'actor child count stable');
    assert.equal(parts.vfx.stats.poolSize, poolSize, 'pool size stable');
  }
  parts.vfx.dispose();
});

test('dispose removes every root/anchor, disposes the four textures and is idempotent', () => {
  const parts = make();
  const headChildren = parts.head.children.length;
  const sceneChildren = parts.scene.children.length;
  const original = THREE.DataTexture.prototype.dispose;
  let textures = 0;
  THREE.DataTexture.prototype.dispose = function dispose() {
    textures++;
    return original.call(this);
  };
  try {
    const vfx = createHitVfx(THREE, { scene: parts.scene, actor: parts.actor, bones: parts.bones });
    vfx.dizzy(true, 1);
    vfx.xEyes(true);
    vfx.redness('armL', .8, 3);
    vfx.puff([0, 0, 0]);
    vfx.dispose();
    assert.equal(vfx.stats.disposed, true);
    assert.equal(vfx.stats.liveSprites, 0);
    assert.equal(vfx.stats.poolSize, 0);
    assert.equal(vfx.roots.xEyes.parent, null);
    assert.equal(vfx.roots.dizzy.parent, null);
    assert.equal(vfx.roots.puffs.parent, null);
    assert.equal(vfx.roots.anchors.size, 0);
    assert.equal(parts.head.children.length, headChildren, 'head anchor removed');
    assert.equal(parts.scene.children.length, sceneChildren, 'puff root removed');
    assert.ok(textures >= 4, `textures disposed: ${textures}`);
    assert.doesNotThrow(() => vfx.dispose());
    // The disposed surface is a no-op, not a crash.
    vfx.dizzy(true, 1);
    vfx.xEyes(true);
    vfx.redness('armL', 1, 2);
    vfx.puff([0, 0, 0]);
    vfx.update(1, parts.cam);
    assert.equal(vfx.stats.liveSprites, 0);
  } finally {
    THREE.DataTexture.prototype.dispose = original;
  }
});

test('the module schedules nothing: lifetimes come only from update(dt)', () => {
  const source = readFileSync(MODULE_URL, 'utf8');
  for (const banned of ['setTimeout', 'setInterval', 'setImmediate', 'requestAnimationFrame']) {
    assert.ok(!source.includes(banned), banned + ' is not used');
  }
  const parts = make();
  parts.vfx.dizzy(true, 1);
  parts.vfx.puff([0, 0, 0]);
  // Never updated: the effect is still alive, proved by state rather than time.
  assert.equal(parts.vfx.stats.dizzy.active, true);
  assert.ok(parts.vfx.stats.puffs > 0);
  parts.vfx.dispose();
});

test('the head flush is a cheek blush, not a face mask (QA run 2)', () => {
  // Roxo-like measured face: eyes .0455 m either side of the centre line.
  for (const eyeSpan of [.03, .0455, .06]) {
    const metrics = { eyeSpan, eyeY: .2, eyeZ: .12, eyeWidth: .09 };
    const patch = headBlushPatch(metrics);
    const faceWidth = 6 * eyeSpan;
    assert.ok(patch.scale <= .22, 'never a 26-40 cm quad');
    assert.ok(patch.scale <= faceWidth * .75, `covers at most ~3/4 of the face (${patch.scale} vs ${faceWidth})`);
    assert.ok(patch.y < metrics.eyeY, 'centred under the eye line, on the cheeks');
    // Peak opacity at strength 1 (pulse max 1): raised from .60 to .88 in QA
    // run 3 so the localized cheek flush reads at 1.38 m without returning to
    // a full-opacity face mask.
    assert.ok(patch.opacityScale <= .88 && patch.opacityScale >= .8);
  }
});

test('dizzy spirals are ≥2x larger, opaque and saturated for the 1.38 m view', () => {
  const parts = make();
  parts.vfx.dizzy(true, .55);
  parts.vfx.update(.5, parts.cam);
  const sprites = parts.vfx.roots.dizzy.children;
  assert.equal(sprites.length, 4);
  for (const sprite of sprites) {
    // Old baseline at level .55: base size .1221 m (min clamp .11 + .022*.55);
    // new base is .2775 m, so even the low end of the ±8 % pulse is > 2x old.
    assert.ok(sprite.scale.x >= .244, `world size ${sprite.scale.x} ≥ 2x old .1221`);
    assert.ok(sprite.material.opacity >= .9, `opacity ${sprite.material.opacity}`);
    assert.equal(sprite.material.color.getHex(), 0xff8c1c, 'saturated orange');
  }
  parts.vfx.dispose();
});

test('head blush is raised to an 88 % authored peak for the 1.38 m view', () => {
  close(headBlushPatch({ eyeSpan: .0455, eyeY: .2, eyeZ: .12, eyeWidth: .09 }).opacityScale, .88);
  const parts = make();
  assert.ok(parts.vfx.redness('head', 1, 10));
  const anchor = parts.vfx.roots.anchors.get(parts.head);
  const quad = anchor.children.find(child => /^hit-vfx-redness-/.test(child.name));
  assert.ok(quad, 'head blush quad exists');
  let peak = 0;
  for (let i = 0; i < 400; i++) {
    parts.vfx.update(.005, parts.cam);
    peak = Math.max(peak, quad.material.opacity);
  }
  // The synthetic rig has no skinned mesh, so it takes the generic head patch
  // (opacityScale 1.3, clamped to 1); measured Roxo takes the 0.88 blush patch.
  assert.ok(peak >= .88, `peak opacity ${peak}`);
  assert.equal(quad.material.color.getHex(), 0xff2f22);
  parts.vfx.dispose();
});
