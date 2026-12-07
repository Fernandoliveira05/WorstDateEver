import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { SPEC, auditAll, loadGlb } from '../tools/character-audit.mjs';
import { AUTHORED_WALK_SPEED, authoredWalkSpeed } from '../src/walk-speed.mjs';
import { placeCharacter } from '../src/character-fit.mjs';
import { createNpcAnimation } from '../src/date/npc-animation.js';

// One audit run shared by the assertions below (~6 s for every character GLB).
const reports = await auditAll();
const report = name => reports.find(item => item.name === name);

test('every character GLB meets tools/character-spec.json', () => {
  const open = reports.flatMap(r => r.issues.filter(issue => !issue.waived).map(issue => `${r.name}: ${issue.area}: ${issue.message}`));
  assert.deepEqual(open, []);
  for (const [name, areas] of Object.entries(SPEC.waivers ?? {}))
    for (const area of Object.keys(areas))
      assert.ok(report(name)?.issues.some(issue => issue.area === area),
        `waiver ${name}/${area} is stale: remove it from the spec`);
});

test('every human shares one skeleton contract and the full clip set', () => {
  const humans = reports.filter(r => r.kind === 'human');
  assert.equal(humans.length, 12);
  const strip = name => name.replace(/[^a-zA-Z0-9]/g, '');
  for (const r of humans) {
    const bones = new Set(r.bones.map(strip));
    for (const bone of [...SPEC.human.requiredBones, ...SPEC.human.handBones, ...SPEC.human.leafBones])
      assert.ok(bones.has(strip(bone)), `${r.name}: ${bone}`);
    for (const clip of SPEC.human.requiredClips)
      assert.ok(r.clips.some(item => item.name === clip), `${r.name}: ${clip}`);
    assert.equal(r.rootMotion, 0, `${r.name}: in-place Walk`);
    assert.ok(Math.abs(r.footY) < .01 && Math.hypot(...r.hips) < .01, `${r.name}: origin at the soles under the hips`);
  }
  // Shared skeleton => identical body scale for one rig and gender, whatever the hair or hat.
  const necks = humans.map(r => [r.gender, r.neckHeight]);
  for (const [gender, neck] of necks) assert.ok(Math.abs(neck - SPEC.human.neckHeight[gender]) < .01);
});

test('standing clips keep the soles on the floor', () => {
  for (const r of reports.filter(item => item.kind === 'human')) {
    for (const clip of r.clips.filter(item => item.float != null)) {
      assert.ok(clip.float <= SPEC.human.groundTolerance, `${r.name} ${clip.name} lifts ${clip.float} m`);
      assert.ok(clip.sink <= SPEC.human.groundTolerance, `${r.name} ${clip.name} sinks ${clip.sink} m`);
    }
  }
});

test('the authored walk-speed table matches the shipped Walk clips', () => {
  for (const r of reports.filter(item => item.kind === 'human')) {
    const table = authoredWalkSpeed(r.name);
    assert.ok(AUTHORED_WALK_SPEED[r.name.toLowerCase()], `${r.name} missing from AUTHORED_WALK_SPEED`);
    assert.ok(Math.abs(table - r.walkSpeed) / r.walkSpeed < .03, `${r.name}: table ${table}, measured ${r.walkSpeed}`);
  }
});

test('venue placement keeps the real-world scale and grounds the soles', async () => {
  for (const name of ['Bia', 'Roxo', 'Yuki']) {
    const { scene } = await loadGlb(`public/assets/bedroom/Characters/${name}.glb`);
    const actor = new THREE.Group();
    actor.position.set(2, 0, -1);
    placeCharacter(actor, scene);
    const box = new THREE.Box3().setFromObject(actor, true);
    assert.ok(Math.abs(box.min.y) < .01, `${name} soles at ${box.min.y}`);
    assert.ok(Math.abs(box.max.y - box.min.y - report(name).height) < .005, `${name} keeps its ${report(name).height} m`);
  }
});

test('the waiter hand can be aligned to a tray on every staff rig', async () => {
  for (const name of SPEC.characters.filter(entry => entry.role === 'staff').map(entry => entry.file)) {
    const { scene } = await loadGlb(name);
    const actor = new THREE.Group();
    placeCharacter(actor, scene);
    const bones = {};
    scene.traverse(object => { if (object.isBone) bones[object.name.replace(/[^a-zA-Z0-9]/g, '')] = object; });
    const animation = createNpcAnimation(THREE, actor, bones);
    const before = bones.WristL.quaternion.clone();
    animation.alignHand('L', new THREE.Vector3(.02, 0, 1), new THREE.Vector3(0, 1, 0));
    assert.ok(bones.WristL.quaternion.angleTo(before) > .01, `${name}: alignHand had no Index2/Pinky2 to work with`);
    actor.updateMatrixWorld(true);
    const across = bones.Index2L.getWorldPosition(new THREE.Vector3()).sub(bones.Pinky2L.getWorldPosition(new THREE.Vector3()));
    assert.ok(Math.abs(across.y) < across.length() * .35, `${name}: palm is not flat after alignment`);
    animation.reset();
  }
});

test('the NPC clip table names exactly the spec clip set, and every human resolves it', async () => {
  const { NPC_CLIPS, findClip } = await import('../src/date/npc-animation.js');
  assert.deepEqual(new Set(Object.values(NPC_CLIPS)), new Set(SPEC.human.requiredClips));
  for (const entry of SPEC.characters.filter(item => item.kind === 'human')) {
    const { animations } = await loadGlb(entry.file);
    for (const key of Object.keys(NPC_CLIPS)) assert.ok(findClip(animations, key), `${entry.file}: ${key}`);
  }
});
