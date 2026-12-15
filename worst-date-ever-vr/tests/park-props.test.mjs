import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';
import { batchStaticMeshes } from '../src/static-matrices.mjs';
import { tabletopGripZones } from '../src/date/venue-grips.js';
import { gripCategory } from '../src/grasp.mjs';
import {
  PARK_AMBIENCE_ANCHORS, PARK_COLLIDER_TABLE, PARK_LAYOUT, PARK_PROP_TABLE,
  PARK_RESET_BOUNDS, PARK_WIND_IDS
} from '../src/date/picnic.js';
import { bakeParkWind, createParkWind, updateParkWind } from '../src/date/park-wind.mjs';
import { SCENE_OBJECT_IDS } from '../src/interaction/scene-coverage.mjs';
import { EDIBLE_PROPS } from '../src/food-eating.js';
import { navigateNpc, parkNavigationObstacles, parkWalkerRoutes, venueNpcRoutes } from '../src/date/npc-traffic.mjs';

const MATERIALS = new Set(['ceramic', 'glass', 'wood', 'metal', 'plastic', 'paper', 'cloth', 'tile']);
const root = new URL('../', import.meta.url);

function readJson(path) {
  return JSON.parse(readFileSync(new URL(path, root)));
}

test('the authored park layout has scenery, props, colliders and seats', () => {
  const layout = readJson('content/shared/park-layout.json');
  assert.equal(layout.schemaVersion, 1);
  assert.match(layout.generatedFrom, /parque\.blend$/);
  assert.equal(layout.scenery.staticNode, 'ParkStatic');
  assert.equal(layout.scenery.foliageNode, 'ParkFoliage');
  // Lossless policy: the whole park ships undecimated (the lawn was cut to 5%
  // before). The static node is split into spatial chunks for frustum
  // culling and re-batched, so the budget is triangles, not calls.
  assert.ok(layout.scenery.triangles > 10000 && layout.scenery.triangles <= 170000,
    `static scenery tri budget ${layout.scenery.triangles}`);
  assert.ok(layout.scenery.materials <= 25, 'static scenery material budget');
  assert.ok(layout.propsFile.triangles <= 40000, 'prop tri budget');
  assert.deepEqual(layout.seats.player.position.slice(0, 3), [0, .1615, .72]);
  assert.deepEqual(layout.seats.date.position.slice(0, 3), [0, .1615, -.66]);
  assert.equal(layout.seats.player.cushion, 'Almofada_Jogador');
  assert.equal(layout.seats.date.cushion, 'Almofada_Caio');
  assert.ok(layout.blanket.size[0] > 2 && layout.blanket.size[2] > 1.8);
  assert.ok(layout.routes.arrival.at(-1)[2] < -.5, 'the date route ends on her cushion');
});

test('park props use the venue material vocabulary, grips and break rules', () => {
  const ids = new Set();
  let glass = 0, ceramic = 0, edible = 0, books = 0;
  for (const prop of PARK_PROP_TABLE) {
    assert.ok(!ids.has(prop.id), `unique prop id ${prop.id}`);
    ids.add(prop.id);
    assert.ok(MATERIALS.has(prop.material), `${prop.id} material ${prop.material}`);
    assert.ok(prop.mass >= 0 && prop.mass < 2, `${prop.id} hand-sized`);
    assert.ok(prop.size.every(value => value > 0), `${prop.id} positive size`);
    assert.ok(prop.shapes?.length > 0, `${prop.id} has a physics shape`);
    for (const shape of prop.shapes) {
      assert.equal(shape.type, 'box');
      assert.ok(shape.size.every(value => value > 0), `${prop.id} shape size`);
    }
    assert.ok(prop.grip, `${prop.id} grip profile`);
    if (prop.grip !== 'park-basket') {
      const zones = tabletopGripZones(prop.grip, prop.size);
      assert.ok(zones?.length > 0, `${prop.id} authored grip zones`);
    }
    if (prop.material === 'glass') {
      glass++;
      assert.ok(prop.breakSpeed >= 2.5 && prop.breakSpeed <= 3.5,
        `${prop.id} shatters at a hand-throw speed`);
    } else if (prop.material === 'ceramic') {
      ceramic++;
      assert.ok(prop.breakSpeed >= 2.5 && prop.breakSpeed <= 3.5,
        `${prop.id} cracks at a hand-throw speed`);
    } else {
      assert.equal(prop.breakSpeed, undefined, `${prop.id} is not breakable`);
    }
    if (prop.edible) {
      edible++;
      assert.ok(EDIBLE_PROPS.has(prop.id), `${prop.id} registered as edible`);
    }
    if (prop.grip === 'park-book') books++;
  }
  assert.ok(glass >= 3, 'kombucha bottle and two glasses');
  assert.ok(ceramic >= 1, 'the ceramic plate can break');
  assert.ok(edible >= 30, 'fruit, bread and sandwiches are edible');
  assert.equal(books, 3, 'three authored books');
});

test('authored props map onto grip categories and audio ids', () => {
  assert.equal(gripCategory('park-strawberry'), 'pinch');
  assert.equal(gripCategory('park-kombucha'), 'power');
  assert.equal(gripCategory('park-book'), 'lateral');
  assert.equal(gripCategory('park-banana'), 'generic');
  const audio = readJson('content/shared/audio-design.json');
  for (const prop of PARK_PROP_TABLE) {
    const id = prop.audioId ?? prop.id;
    const object = audio.objects[id];
    assert.ok(object, `${prop.id} needs an audio catalog entry (${id})`);
    assert.ok(object.name, `${id} human-readable name`);
    // Fruit/produce is physically cloth (soft body) but has an audio-only
    // `produce` material so its impacts use the squishy thud bank instead of
    // the cloth fallback. This is the single intentional exception.
    const audioOnlyProduce = prop.material === 'cloth' && object.material === 'produce';
    assert.ok(audioOnlyProduce || object.material === prop.material,
      `${id} material mirrors the prop (${object.material} vs ${prop.material})`);
  }
});

test('park ambience anchors are stable nodes and match the 3D audio catalog', () => {
  const ids = new Set(PARK_AMBIENCE_ANCHORS.map(entry => entry.id));
  assert.equal(ids.size, PARK_AMBIENCE_ANCHORS.length, 'unique ambience anchor ids');
  for (const entry of PARK_AMBIENCE_ANCHORS) {
    assert.match(entry.id, /^park-anchor-/);
    assert.ok(entry.position.length === 3 && entry.position.every(Number.isFinite));
    assert.ok(entry.label, `${entry.id} has a human label`);
  }
  const audio = readJson('content/shared/audio-design.json');
  const byId = new Map(PARK_AMBIENCE_ANCHORS.map(entry => [entry.id, entry.position]));
  const emitters = [];
  for (const cue of audio.ambience.picnic) {
    if (cue.position) emitters.push({ anchor: cue.anchor, position: cue.position });
    for (const emitter of cue.emitters ?? []) emitters.push(emitter);
  }
  assert.ok(emitters.length >= 5, 'picnic ambience uses point emitters');
  for (const emitter of emitters) {
    assert.ok(emitter.anchor, 'every picnic emitter is tied to a scene anchor');
    const expected = byId.get(emitter.anchor);
    assert.ok(expected, `${emitter.anchor} exists in park-layout.json`);
    assert.ok(emitter.position.every((value, axis) => Math.abs(value - expected[axis]) < 1e-3),
      `${emitter.anchor} position matches the layout`);
  }
});

test('park colliders cover the big authored scenery without duplicate ids', () => {
  const ids = new Set();
  let cylinders = 0;
  for (const collider of PARK_COLLIDER_TABLE) {
    assert.ok(!ids.has(collider.id), `unique collider ${collider.id}`);
    ids.add(collider.id);
    assert.ok(MATERIALS.has(collider.material), `${collider.id} impact material`);
    assert.ok(collider.position[1] > 0, `${collider.id} above ground`);
    if (collider.shape === 'cylinder') {
      cylinders++;
      assert.ok(collider.radius > 0 && collider.height > 0, `${collider.id} cylinder fit`);
    } else {
      assert.equal(collider.shape, 'box');
      assert.ok(collider.size.every(value => value > 0), `${collider.id} box fit`);
    }
  }
  assert.ok(PARK_COLLIDER_TABLE.length >= 25, 'the park is not a set of ghost props');
  assert.ok(cylinders >= 10, 'trees and lamp posts use cylinders');
  for (const pattern of [/tree-trunk-/, /park-bench-/, /park-bin-/, /park-lamp-/, /park-rock-/])
    assert.ok(PARK_COLLIDER_TABLE.some(collider => pattern.test(collider.id)),
      `collider for ${pattern}`);
});

function boxAabb(size, position, offset = [0, 0, 0]) {
  const half = size.map(value => value / 2);
  return {
    min: position.map((value, axis) => value + offset[axis] - half[axis]),
    max: position.map((value, axis) => value + offset[axis] + half[axis])
  };
}

function propAabb(prop) {
  const shape = prop.shapes[0];
  return boxAabb(shape.size, prop.position, shape.position);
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

test('no park prop spawns inside another prop or a static collider', () => {
  for (let i = 0; i < PARK_PROP_TABLE.length; i++) {
    const prop = PARK_PROP_TABLE[i];
    const a = propAabb(prop);
    for (let j = i + 1; j < PARK_PROP_TABLE.length; j++) {
      const other = PARK_PROP_TABLE[j];
      // The fruit piles and stacks share a bowl or crate.
      if (prop.container && prop.container === other.container) continue;
      assert.equal(overlaps(a, propAabb(other)), false,
        `${prop.id} overlaps ${other.id} at spawn`);
    }
    for (const collider of PARK_COLLIDER_TABLE) {
      assert.equal(overlaps(a, colliderAabb(collider)), false,
        `${prop.id} overlaps static ${collider.id} at spawn`);
    }
  }
});

test('park props spawn settled, above the blanket and inside the reset bounds', () => {
  for (const prop of PARK_PROP_TABLE) {
    const [x, y, z] = prop.position;
    const bottom = y + prop.shapes[0].position[1] - prop.shapes[0].size[1] / 2;
    assert.ok(x > PARK_RESET_BOUNDS.minX && x < PARK_RESET_BOUNDS.maxX, `${prop.id} x in bounds`);
    assert.ok(z > PARK_RESET_BOUNDS.minZ && z < PARK_RESET_BOUNDS.maxZ, `${prop.id} z in bounds`);
    assert.ok(y >= PARK_RESET_BOUNDS.minY, `${prop.id} y in bounds`);
    assert.ok(bottom >= .010, `${prop.id} rests above the blanket (${bottom})`);
  }
});

test('pedestrian routes stay on the lawn and clear of authored trunks', () => {
  const trunks = PARK_COLLIDER_TABLE.filter(collider => collider.id.startsWith('tree-trunk-'));
  const routes = [
    ...parkWalkerRoutes,
    venueNpcRoutes(true).arrival,
    venueNpcRoutes(true).service,
    venueNpcRoutes(true).visitor
  ];
  const segmentDistance = (point, from, to) => {
    const dx = to[0] - from[0], dz = to[2] - from[2];
    const length = dx * dx + dz * dz;
    const t = length === 0 ? 0 : Math.max(0,
      Math.min(1, ((point[0] - from[0]) * dx + (point[2] - from[2]) * dz) / length));
    return Math.hypot(point[0] - (from[0] + t * dx), point[2] - (from[2] + t * dz));
  };
  for (const route of routes) {
    for (const point of route) {
      assert.ok(point[0] > PARK_RESET_BOUNDS.minX && point[0] < PARK_RESET_BOUNDS.maxX,
        `route x ${point[0]}`);
      assert.ok(point[2] > PARK_RESET_BOUNDS.minZ && point[2] < PARK_RESET_BOUNDS.maxZ,
        `route z ${point[2]}`);
    }
    for (let i = 0; i < route.length - 1; i++) {
      for (const trunk of trunks) {
        const distance = segmentDistance(trunk.position, route[i], route[i + 1]);
        assert.ok(distance > trunk.radius + .28,
          `route clears ${trunk.id} (${distance.toFixed(2)} m)`);
      }
    }
  }
});

test('the blanket keeps its visual node and a passive support outside the interactable props', () => {
  const { node } = PARK_LAYOUT.blanket;
  const glb = readFileSync(new URL('../public/' + PARK_LAYOUT.propsFile.file, import.meta.url));
  const asset = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12)));
  assert.ok(asset.nodes.some(entry => entry.name === node));
  assert.ok(!PARK_PROP_TABLE.some(prop => prop.id === node || prop.node === node));
  assert.ok(!SCENE_OBJECT_IDS.park.includes(node));
  const support = PARK_COLLIDER_TABLE.find(collider => collider.id === 'park-picnic-surface');
  assert.equal(support.material, 'cloth');
  assert.equal(support.position[1] + support.size[1] / 2, .007);
});

test('the date can cross the blanket edge on the way to and from the cushion', () => {
  const route = venueNpcRoutes(true).arrival.slice(-3);
  const obstacles = parkNavigationObstacles(PARK_COLLIDER_TABLE);
  assert.ok(obstacles.length > 0, 'park scenery still blocks pedestrian movement');
  for (const path of [route, [...route].reverse()]) {
    const state = {};
    let [x, , z] = path[0];
    for (const [goalX, , goalZ] of path.slice(1)) {
      for (let frame = 0; frame < 120; frame++) {
        const step = navigateNpc(state, x, z, goalX, goalZ, 1 / 72, 2.45, obstacles, [], path);
        assert.equal(step.snapped, false);
        [x, z] = step.next;
        if (step.arrived) break;
      }
      assert.ok(Math.hypot(x - goalX, z - goalZ) < .07, 'the walker reached the waypoint');
    }
  }
});

test('the merged park foliage keeps the shared wind shader and batches', () => {
  const rootGroup = new THREE.Group();
  const wind = createParkWind(THREE);
  for (let i = 0; i < 4; i++) {
    const colour = new THREE.MeshStandardMaterial({ color: 0x95c490, roughness: .9 });
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 1), colour);
    leaf.position.set(0, 1, 0);
    const group = new THREE.Group();
    group.position.x = i * 2;
    group.add(leaf);
    rootGroup.add(group);
    bakeParkWind(THREE, group, wind, { amplitude: .02, speed: .8, phase: i });
  }
  rootGroup.updateMatrixWorld(true);
  assert.deepEqual(PARK_WIND_IDS, ['park-foliage']);
  const result = batchStaticMeshes(THREE, rootGroup, { min: 4 });
  const batched = rootGroup.children.find(child => child.name.startsWith('Batched'));
  assert.ok(batched, 'foliage merged into one batch');
  assert.equal(result.merged, 4);
  for (const name of ['swayWeight', 'swayPhase', 'swaySpeed', 'color'])
    assert.ok(batched.geometry.attributes[name], `merged geometry keeps ${name}`);
  const shader = { uniforms: {}, vertexShader: '#include <begin_vertex>\n', fragmentShader: '' };
  batched.material.onBeforeCompile(shader);
  assert.equal(shader.uniforms.uWindTime, wind.uniform, 'one shared clock');
  assert.match(shader.vertexShader, /attribute float swayWeight/);
  updateParkWind(wind, 2.4);
  assert.equal(wind.uniform.value, 2.4);
});
