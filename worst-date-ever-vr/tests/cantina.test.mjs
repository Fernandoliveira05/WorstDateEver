import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import * as THREE from 'three';
import { DEFAULT_AUDIO_CATALOG } from '../src/audio-design.mjs';
import { centrePropNode, prepareCantinaRoom } from '../src/date/cantina.js';
import { EDIBLE_PROPS } from '../src/food-eating.js';

const root = new URL('..', import.meta.url);
const layout = JSON.parse(readFileSync(new URL('content/shared/cantina-layout.json', root)));
const materials = new Set(Object.keys(DEFAULT_AUDIO_CATALOG.materials));
const grips = new Set(['pinch', 'power', 'lateral', 'hook']);
const tables = new Map(layout.tables.map(table => [table.id, table]));

function rectsFor(prop) {
  return {
    id: prop.id,
    x0: prop.position[0] - prop.size[0] / 2,
    x1: prop.position[0] + prop.size[0] / 2,
    y0: prop.position[1],
    y1: prop.position[1] + prop.size[1],
    z0: prop.position[2] - prop.size[2] / 2,
    z1: prop.position[2] + prop.size[2] / 2
  };
}

function overlap(a, b) {
  const x = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
  const y = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
  const z = Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0);
  return x > 1e-5 && y > 1e-5 && z > 1e-5;
}

function segmentHitsTable(from, to, table) {
  const x0 = table.position[0] - table.size[0] / 2;
  const x1 = table.position[0] + table.size[0] / 2;
  const z0 = table.position[2] - table.size[2] / 2;
  const z1 = table.position[2] + table.size[2] / 2;
  // Slab test for a 2D segment against an axis-aligned table rectangle.
  let tmin = 0, tmax = 1;
  for (const [start, delta, low, high] of [
    [from[0], to[0] - from[0], x0, x1],
    [from[2], to[2] - from[2], z0, z1]
  ]) {
    if (Math.abs(delta) < 1e-9) {
      if (start < low || start > high) return false;
      continue;
    }
    const a = (low - start) / delta;
    const b = (high - start) / delta;
    tmin = Math.max(tmin, Math.min(a, b));
    tmax = Math.min(tmax, Math.max(a, b));
    if (tmin > tmax) return false;
  }
  return true;
}

test('cantina layout is internally consistent and fitted to the bistro table', () => {
  assert.equal(layout.schemaVersion, 1);
  assert.equal(layout.transform.z, -0.72);
  assert.ok(layout.tableTop > .76 && layout.tableTop < .78);
  assert.ok(layout.tables.length >= 9);
  assert.ok(layout.props.length >= 25);
  const player = layout.seats.find(seat => seat.id === 'player_seat');
  const date = layout.seats.find(seat => seat.id === 'date_seat');
  assert.ok(player && date);
  const main = tables.get('Mesa_Jogador');
  assert.ok(main);
  assert.ok(player.position[2] > main.position[2], 'player sits south of the date table');
  assert.ok(date.position[2] < main.position[2], 'date sits north of the date table');
  assert.ok(Math.abs(player.position[0] - main.position[0]) < .05);
  assert.ok(Math.abs(date.position[0] - main.position[0]) < .05);
  assert.ok(main.position[2] - date.position[2] > .5);
  assert.ok(player.position[2] - main.position[2] > .5);
});

test('cantina live props are re-centred on their bounding box', () => {
  // The GLB keeps the origin at the base; the venue and the liquid profiles
  // use the bounding-box centre, so a base-anchored visual floated half a
  // prop above the table and the drink sat below the glass.
  const node = new THREE.Group();
  const geometry = new THREE.BoxGeometry(.04, .3275, .04);
  geometry.translate(0, .16375, 0);
  node.add(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial()));
  node.position.set(0, 3, 0);
  centrePropNode(THREE, node);
  const box = new THREE.Box3().setFromObject(node, true);
  const centre = box.getCenter(new THREE.Vector3());
  assert.ok(Math.abs(centre.x) < 1e-6 && Math.abs(centre.y) < 1e-6 && Math.abs(centre.z) < 1e-6,
    'prop centre ' + centre.toArray());
  assert.ok(Math.abs(box.min.y + .16375) < 1e-6, 'prop base ' + box.min.y);
  assert.ok(Math.abs(box.max.y - .16375) < 1e-6, 'prop top ' + box.max.y);
});

test('every cantina prop has a grip, an audio design entry and a valid material', () => {
  for (const prop of layout.props) {
    assert.equal(prop.node, prop.id, prop.id + ' node');
    assert.equal(prop.position.length, 3, prop.id + ' position');
    assert.equal(prop.size.length, 3, prop.id + ' size');
    assert.ok(prop.mass > 0, prop.id + ' mass');
    assert.ok(grips.has(prop.grip), prop.id + ' grip ' + prop.grip);
    assert.ok(['plate', 'mug', 'wrap', 'pinch'].includes(prop.kind), prop.id + ' kind');
    assert.ok(materials.has(prop.material), prop.id + ' audio material');
    const object = DEFAULT_AUDIO_CATALOG.objects[prop.id];
    assert.ok(object, prop.id + ' missing audio object');
    assert.equal(object.material, prop.material, prop.id + ' audio material mismatch');
    assert.ok(object.name, prop.id + ' audio name');
    for (const event of ['hit', 'drop']) {
      // Object or material fallback must make an impact sound.
      assert.ok(object[event] || DEFAULT_AUDIO_CATALOG.materials[prop.material][event],
        prop.id + ' resolves ' + event);
    }
  }
});

test('breakable and edible cantina props use the shared systems', () => {
  const breakable = layout.props.filter(prop => prop.breakSpeed);
  assert.ok(breakable.length >= 8);
  for (const prop of breakable) {
    assert.ok(['glass', 'ceramic', 'wood'].includes(prop.material), prop.id);
    assert.ok(prop.breakSpeed >= 2.8 && prop.breakSpeed <= 3.5, prop.id + ' break speed');
    if (prop.material === 'glass') assert.ok(prop.breakSpeed <= 3.2, prop.id);
    if (prop.material === 'ceramic') assert.ok(prop.breakSpeed >= 3.3, prop.id);
  }
  const edible = layout.props.filter(prop => prop.edible);
  assert.ok(edible.length >= 8);
  for (const prop of edible) assert.ok(EDIBLE_PROPS.has(prop.id), prop.id + ' edible registered');
  // A few grip priors the brief calls out explicitly.
  assert.equal(layout.props.find(prop => prop.id === 'cantina-pizza-slice').grip, 'pinch');
  assert.equal(layout.props.find(prop => prop.id === 'cantina-wine-glass').grip, 'power');
  assert.equal(layout.props.find(prop => prop.id === 'cantina-spaghetti').grip, 'lateral');
  assert.equal(layout.props.find(prop => prop.id === 'cantina-fork-1').grip, 'pinch');
  assert.equal(layout.props.find(prop => prop.id === 'cantina-wine-bottle').breakSpeed, 3);
});

test('cantina props spawn asleep without overlapping body boxes', () => {
  const boxes = layout.props.map(rectsFor);
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      assert.equal(overlap(boxes[i], boxes[j]), false,
        boxes[i].id + ' overlaps ' + boxes[j].id);
    }
  }
});

test('cantina seats land on the authored chairs', () => {
  const chairs = new Map(layout.chairs.map(chair => [chair.id, chair]));
  for (const seat of layout.seats) {
    if (!seat.chair) continue;
    const chair = chairs.get(seat.chair);
    assert.ok(chair, seat.id + ' chair missing');
    const distance = Math.hypot(seat.position[0] - chair.position[0],
      seat.position[2] - chair.position[2]);
    assert.ok(distance < .25, seat.id + ' is ' + distance.toFixed(3) + ' m from its chair');
    const yaw = Math.abs(Math.atan2(Math.sin(seat.yaw - chair.yaw),
      Math.cos(seat.yaw - chair.yaw)));
    assert.ok(yaw < .2, seat.id + ' yaw differs from ' + seat.chair);
  }
  const player = layout.seats.find(seat => seat.id === 'player_seat');
  assert.equal(player.chair, 'Cadeira_Mesa_Jogador_1');
  assert.ok(player.position[2] > 2, 'player camera matches the authored camera distance');
});

test('cantina routes stay inside the room, connect the seats and avoid tables', () => {
  const seats = new Map(layout.seats.map(seat => [seat.id, seat]));
  for (const route of Object.values(layout.routes)) {
    const points = Array.isArray(route[0]) ? route : [route];
    for (const [x, , z] of points) {
      assert.ok(x > -5.4 && x < 5.4, 'route x ' + x);
      assert.ok(z > -8.2 && z < 8.0, 'route z ' + z);
    }
  }
  const close = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]) < .05;
  assert.ok(close(layout.routes.arrival.at(-1), seats.get('date_seat').position));
  assert.ok(close(layout.routes.guest.at(-1), seats.get('entry_guest').position));
  assert.ok(close(layout.routes.restroom[0], seats.get('restroom_guest').position));
  for (const [name, route] of Object.entries(layout.routes)) {
    const points = Array.isArray(route[0]) ? route : [route];
    for (let i = 0; i < points.length - 1; i++) {
      for (const table of layout.tables) {
        assert.equal(segmentHitsTable(points[i], points[i + 1], table), false,
          `${name} crosses ${table.id}`);
      }
    }
  }
});

test('each cantina audio anchor has one audible cue', () => {
  const { ambience, music } = DEFAULT_AUDIO_CATALOG;
  const cues = [...ambience.bistro, music.bistro].filter(cue => cue.anchor);
  // The swinging kitchen door is deliberately silent: its looping spring/bang
  // made the date sound like a door slamming nonstop.
  assert.equal(cues.filter(cue => cue.anchor === 'Porta_Vaivem_Cozinha').length, 0);
  const anchors = ['Ventilador_1_Pas', 'Ventilador_2_Pas', 'Caixa_Registradora',
    'Relogio_Parede', 'Radio_Cantina', 'Passa_Pratos',
    'Bar_Balcao_e_Adega', 'Cozinha_Sala', 'Janela_Oeste_2', 'Rua_e_Calcada'];
  for (const anchor of anchors) {
    const matches = cues.filter(cue => cue.anchor === anchor);
    assert.equal(matches.length, 1, anchor);
    assert.match(matches[0].source, /^file:/);
    assert.equal(matches[0].spatial, 'emitter');
  }
});


test('packed cantina fan rotors spin around their authored vertical axes', async () => {
  await MeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  const doc = await io.readBinary(readFileSync(new URL('public/assets/cantina/cantina-room.glb', root)));
  const source = new THREE.Group();
  const cluster = new THREE.Group();
  cluster.position.set(1, 0, 1);
  cluster.rotation.y = Math.PI / 6;
  source.add(cluster);
  const expected = [];
  const point = new THREE.Vector3();
  for (const id of [1, 2]) {
    const asset = doc.getRoot().listNodes().find(node => node.getName() === 'CantinaFan_' + id);
    const hub = new THREE.Vector3(...asset.getExtras().rotationHub);
    const packedOrigin = new THREE.Vector3(...asset.getTranslation());
    assert.ok(Math.abs(packedOrigin.y - hub.y) > .001, 'packed node has a different origin');
    const rotor = new THREE.Group();
    rotor.name = asset.getName();
    rotor.userData = asset.getExtras();
    rotor.position.copy(packedOrigin);
    rotor.scale.fromArray(asset.getScale());
    source.add(rotor);
    cluster.attach(rotor);
    const roomShift = new THREE.Vector3(0, 0, layout.transform.z);
    expected.push({ hub: hub.add(roomShift), packedOrigin: packedOrigin.add(roomShift) });
  }
  const { fans, update } = prepareCantinaRoom(THREE, source);
  fans.children.forEach((pivot, index) => {
    const { hub, packedOrigin } = expected[index];
    assert.ok(pivot.position.distanceTo(hub) < 1e-6);
    const rotor = pivot.children[0];
    assert.ok(rotor.getWorldPosition(point).distanceTo(packedOrigin) < 1e-6);
  });
  fans.children.forEach((pivot, index) => {
    const { hub } = expected[index];
    const rotor = pivot.children[0];
    update(0);
    const tip = rotor.localToWorld(new THREE.Vector3(.5, .02, .3));
    update(Math.PI / 2 / 1.25);
    const turned = rotor.localToWorld(new THREE.Vector3(.5, .02, .3));
    const expectedTip = tip.sub(hub).applyAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2).add(hub);
    assert.ok(turned.distanceTo(expectedTip) < 1e-6);
  });
});

test('cantina GLBs are small, named and inside the Quest budgets', async () => {
  await MeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  const roomFile = new URL('public/assets/cantina/cantina-room.glb', root);
  const propFile = new URL('public/assets/cantina/cantina-props.glb', root);
  // Lossless (float32 + meshopt, authored textures): a download budget, not a quality cap.
  assert.ok(statSync(roomFile).size < 7 * 1024 * 1024, 'room GLB size');
  assert.ok(statSync(propFile).size < 1.5 * 1024 * 1024, 'prop GLB size');
  const room = await io.readBinary(readFileSync(roomFile));
  const props = await io.readBinary(readFileSync(propFile));
  const roomNodes = room.getRoot().listNodes().map(node => node.getName());
  const propNodes = new Set(props.getRoot().listNodes().map(node => node.getName()));
  for (const name of ['CantinaRoom_Flat', 'CantinaTablecloths', 'CantinaCurtains',
    'CantinaFan_1', 'CantinaFan_2', 'CantinaRoom_Floor'])
    assert.ok(roomNodes.includes(name), 'room node ' + name);
  for (const prop of layout.props)
    assert.ok(propNodes.has(prop.node), 'prop node ' + prop.node);
  assert.ok(room.getRoot().listMaterials().length <= 30, 'room material budget');
  assert.ok(props.getRoot().listMaterials().length <= 8, 'prop material budget');
  let roomTriangles = 0, propTriangles = 0;
  for (const mesh of room.getRoot().listMeshes())
    for (const primitive of mesh.listPrimitives())
      roomTriangles += (primitive.getIndices()?.getCount() ?? 0) / 3;
  for (const mesh of props.getRoot().listMeshes())
    for (const primitive of mesh.listPrimitives())
      propTriangles += (primitive.getIndices()?.getCount() ?? 0) / 3;
  // The room ships close to authored: decimating Isa's low-poly pieces
  // detached sills and frames, and the seated view targets 300-420k triangles
  // in total. It merges into a handful of draw calls.
  // Authored 202k + shape-preserving lamp tessellation (scripts/light-tessellation.mjs).
  assert.ok(roomTriangles <= 260000, 'room triangles ' + roomTriangles);
  assert.ok(propTriangles <= 40000, 'prop triangles ' + propTriangles);
});
