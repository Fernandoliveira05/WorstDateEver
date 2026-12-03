import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { batchStaticMeshes } from '../src/static-matrices.mjs';
import { tabletopGripZones } from '../src/date/venue-grips.js';
import {
  PARK_COLLIDER_TABLE, PARK_PROP_TABLE, PARK_RESET_BOUNDS, PARK_WIND_IDS
} from '../src/date/picnic.js';
import { bakeParkWind, createParkWind, updateParkWind } from '../src/date/park-wind.mjs';

const materials = new Set(['ceramic', 'glass', 'wood', 'metal', 'plastic', 'paper', 'cloth', 'tile']);

test('park props keep the venue material vocabulary and break only glass', () => {
  const ids = new Set();
  let glass = 0, produce = 0, lantern = 0;
  for (const prop of PARK_PROP_TABLE) {
    assert.ok(!ids.has(prop.id), `unique prop id ${prop.id}`);
    ids.add(prop.id);
    assert.ok(materials.has(prop.material), `known material ${prop.material}`);
    assert.ok(prop.mass > 0 && prop.mass < 2, `${prop.id} is hand-sized`);
    assert.ok(prop.size.every(value => value > 0), `${prop.id} positive size`);
    const zones = tabletopGripZones(prop.grip, prop.size);
    assert.ok(zones?.length > 0, `${prop.id} has authored grip zones`);
    if (prop.material === 'glass') {
      glass++;
      assert.ok(prop.breakSpeed >= 2.5 && prop.breakSpeed <= 3.5,
        `${prop.id} shatters at a hand-throw speed`);
    } else {
      assert.equal(prop.breakSpeed, undefined, `${prop.id} is not breakable`);
    }
    if (prop.model === 'picnic-produce') produce++;
    if (prop.model === 'paper-lantern') {
      lantern++;
      assert.equal(prop.material, 'paper');
      assert.ok(prop.mass <= .2, 'the paper lantern is light');
    }
  }
  assert.ok(glass >= 3, 'a few glass bottles');
  assert.ok(produce >= 2, 'market produce');
  assert.equal(lantern, 1, 'one loose paper lantern');
});

test('park colliders cover the big static scenery and stay inside the park', () => {
  const ids = new Set();
  let cylinders = 0;
  for (const collider of PARK_COLLIDER_TABLE) {
    assert.ok(!ids.has(collider.id), `unique collider id ${collider.id}`);
    ids.add(collider.id);
    assert.ok(!PARK_PROP_TABLE.some(prop => prop.id === collider.id),
      `${collider.id} is static, not also a movable prop`);
    const [x, y, z] = collider.position;
    assert.ok(x > -10 && x < 10 && z > -10 && z < 8 && y >= 0, `${collider.id} inside the park`);
    assert.ok(materials.has(collider.material), `${collider.id} impact material`);
    if (collider.shape === 'cylinder') {
      cylinders++;
      assert.ok(collider.radius > 0 && collider.height > 0, `${collider.id} cylinder fit`);
    } else {
      assert.equal(collider.shape, 'box');
      assert.ok(collider.size.every(value => value > 0), `${collider.id} box fit`);
    }
  }
  assert.ok(PARK_COLLIDER_TABLE.length >= 20, 'the park is not a set of ghost props');
  assert.ok(cylinders >= 13, 'tree trunks and the lamp post use cylinders');
  for (const pattern of [/park-bench/, /street-lamp/, /trash-bin/, /bike-rack/, /park-sign/,
    /kiosk/, /market-stand/, /tree-trunk-0/, /tree-planter/, /curb-/]) {
    assert.ok(PARK_COLLIDER_TABLE.some(collider => pattern.test(collider.id)),
      `collider for ${pattern}`);
  }
});

function boxAabb(size, position) {
  const half = size.map(value => value / 2);
  return {
    min: position.map((value, axis) => value - half[axis]),
    max: position.map((value, axis) => value + half[axis])
  };
}

function colliderAabb(collider) {
  if (collider.shape === 'cylinder') {
    return {
      min: [collider.position[0] - collider.radius, collider.position[1] - collider.height / 2,
        collider.position[2] - collider.radius],
      max: [collider.position[0] + collider.radius, collider.position[1] + collider.height / 2,
        collider.position[2] + collider.radius]
    };
  }
  return boxAabb(collider.size, collider.position);
}

function overlaps(a, b, epsilon = 1e-4) {
  for (let axis = 0; axis < 3; axis++) {
    if (!(a.min[axis] < b.max[axis] - epsilon)) return false;
    if (!(b.min[axis] < a.max[axis] - epsilon)) return false;
  }
  return true;
}

test('no park dynamic prop spawns inside another prop or a static collider', () => {
  for (let i = 0; i < PARK_PROP_TABLE.length; i++) {
    const prop = PARK_PROP_TABLE[i];
    const a = boxAabb(prop.size, prop.position);
    for (let j = i + 1; j < PARK_PROP_TABLE.length; j++) {
      const other = PARK_PROP_TABLE[j];
      assert.equal(overlaps(a, boxAabb(other.size, other.position)), false,
        `${prop.id} overlaps ${other.id} at spawn`);
    }
    for (const collider of PARK_COLLIDER_TABLE) {
      assert.equal(overlaps(a, colliderAabb(collider)), false,
        `${prop.id} overlaps static ${collider.id} at spawn`);
    }
  }
});

test('park props spawn settled at their surface rest height and inside the reset bounds', () => {
  const top = PARK_COLLIDER_TABLE.find(collider => collider.id === 'market-stand-top');
  const standTop = top.position[1] + top.size[1] / 2;
  for (const prop of PARK_PROP_TABLE) {
    const [x, y, z] = prop.position;
    assert.ok(x > PARK_RESET_BOUNDS.minX && x < PARK_RESET_BOUNDS.maxX, `${prop.id} x in bounds`);
    assert.ok(z > PARK_RESET_BOUNDS.minZ && z < PARK_RESET_BOUNDS.maxZ, `${prop.id} z in bounds`);
    assert.ok(y >= PARK_RESET_BOUNDS.minY, `${prop.id} y in bounds`);
    const onStand = z < -5.5;
    const expected = (onStand ? standTop : 0) + prop.size[1] / 2;
    assert.ok(Math.abs(y - expected) < 1e-6, `${prop.id} rests at y=${expected}, got ${y}`);
  }
  const mushroom = PARK_PROP_TABLE.find(prop => prop.id === 'park-mushroom-0');
  assert.ok(mushroom.position[2] < 2.2, 'the loose mushroom is inside the play area');
});

test('wind sways in a vertex shader and survives static batching', () => {
  const root = new THREE.Group();
  const wind = createParkWind(THREE);
  for (let i = 0; i < 4; i++) {
    const colour = new THREE.MeshStandardMaterial({ color: 0x95c490, roughness: .9 });
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 1), colour);
    leaf.position.set(0, 1, 0);
    const group = new THREE.Group();
    group.position.x = i * 2;
    group.add(leaf);
    root.add(group);
    bakeParkWind(THREE, group, wind, { amplitude: .02, speed: .8, phase: i });
  }
  root.updateMatrixWorld(true);

  assert.ok(PARK_WIND_IDS.includes('green-canopy-tree'));
  assert.ok(PARK_WIND_IDS.includes('string-lights'));

  const result = batchStaticMeshes(THREE, root, { min: 4 });
  const batched = root.children.find(child => child.name.startsWith('Batched'));
  assert.ok(batched, 'foliage merged into one batch');
  assert.equal(result.merged, 4);
  assert.equal(batched.material, wind.foliage);
  for (const name of ['swayWeight', 'swayPhase', 'swaySpeed', 'color']) {
    assert.ok(batched.geometry.attributes[name], `merged geometry keeps ${name}`);
    assert.equal(batched.geometry.attributes[name].count,
      batched.geometry.attributes.position.count, `${name} count matches`);
  }

  const shader = { uniforms: {}, vertexShader: '#include <begin_vertex>\n', fragmentShader: '' };
  batched.material.onBeforeCompile(shader);
  assert.equal(shader.uniforms.uWindTime, wind.uniform, 'one shared clock');
  assert.match(shader.vertexShader, /attribute float swayWeight/);
  assert.match(shader.vertexShader, /uWindTime \* swaySpeed \+ swayPhase/);

  updateParkWind(wind, 2.4);
  assert.equal(wind.uniform.value, 2.4);
});

test('the wind ids are foliage or hanging decorations, never heavy colliders', () => {
  for (const id of PARK_WIND_IDS) {
    assert.ok(!PARK_COLLIDER_TABLE.some(collider => collider.id === id),
      `${id} is not also a static collider entry`);
  }
});
