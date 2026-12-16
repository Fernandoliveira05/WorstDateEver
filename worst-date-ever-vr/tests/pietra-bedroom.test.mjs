// Parity, drawer-clearance and fan-cord checks for the in-place Pietra
// bedroom replacement. These read the shipped artifacts (scene.glb.gz,
// scene.json, interaction profiles, legacy build inputs) so a regression in
// the build pipeline or the profile table fails here first.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { createBedroomPhysics } from '../src/bedroom-physics.js';
import { interactableProfile, profileProblems } from '../src/interaction/profiles.mjs';
import { batchStaticMeshes } from '../src/static-matrices.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const json = path => JSON.parse(readFileSync(root + path, 'utf8'));

function readGlb(path) {
  const raw = readFileSync(root + path);
  const bytes = raw[0] === 0x1f && raw[1] === 0x8b ? gunzipSync(raw) : raw;
  const jsonLength = bytes.readUInt32LE(12);
  return JSON.parse(bytes.subarray(20, 20 + jsonLength).toString('utf8'));
}

const legacy = json('tools/bedroom-build/legacy-scene.json');
const legacyExteriorGlb = readGlb('tools/bedroom-build/legacy-exterior.glb.gz');
const scene = json('public/assets/bedroom/scene.json');
const glb = readGlb('public/assets/bedroom/scene.glb.gz');
const profiles = json('content/shared/interaction-profiles.json');

const names = new Set(glb.nodes.map(node => node.name).filter(Boolean));
const legacyExteriorNames = new Set(legacyExteriorGlb.nodes.map(node => node.name).filter(Boolean));
const parents = new Map();
glb.nodes.forEach((node, index) => (node.children ?? []).forEach(child => parents.set(child, index)));
const nodeIndex = new Map(glb.nodes.map((node, index) => [node.name, index]));
function worldTranslation(name) {
  let index = nodeIndex.get(name);
  assert.notEqual(index, undefined, `GLB node ${name}`);
  const out = [0, 0, 0];
  while (index !== undefined) {
    const node = glb.nodes[index];
    const t = node.translation ?? [0, 0, 0];
    out[0] += t[0]; out[1] += t[1]; out[2] += t[2];
    index = parents.get(index);
  }
  return out;
}

test('every legacy exterior/content node and gameplay id survives the merge', () => {
  // The legacy source carried old unpaired keyboard/notebook geometry
  // (wde_131/wde_132); the new model replaces those subtrees, so only their
  // generic child mesh names may disappear from the merged scene.
  const legacyRoot = legacyExteriorGlb.nodes[legacyExteriorGlb.scenes[legacyExteriorGlb.scene ?? 0].nodes[0]];
  const replacedLegacy = new Set();
  const collect = index => {
    const node = legacyExteriorGlb.nodes[index];
    if (node.name) replacedLegacy.add(node.name);
    for (const child of node.children ?? []) collect(child);
  };
  for (const index of legacyRoot.children ?? []) {
    const node = legacyExteriorGlb.nodes[index];
    if (node.name === 'wde_131' || node.name === 'wde_132') collect(index);
  }
  const missingNodes = [...legacyExteriorNames].filter(name => !names.has(name) && !replacedLegacy.has(name));
  assert.deepEqual(missingNodes, [], 'legacy exterior/content nodes missing from scene.glb.gz');

  // Old props keep their ids, masses and break thresholds for profile parity.
  const byId = new Map(scene.props.map(prop => [prop.id, prop]));
  for (const old of legacy.props) {
    const current = byId.get(old.id);
    assert.ok(current, `legacy prop ${old.id}`);
    assert.equal(current.mass, old.mass, `${old.id} mass`);
    assert.equal(current.breakSpeed, old.breakSpeed, `${old.id} breakSpeed`);
    assert.ok(names.has(old.id), `${old.id} GLB node`);
    for (const fracture of (old.fractures ?? []).flat()) {
      assert.ok(names.has(fracture.id), `${old.id} fracture ${fracture.id}`);
    }
  }
  assert.deepEqual(scene.soft, legacy.soft, 'soft deformable rigs unchanged');
  assert.deepEqual(scene.garments, legacy.garments, 'garments unchanged');
  assert.deepEqual(scene.drawers.map(d => d.id), legacy.drawers.map(d => d.id));
  assert.deepEqual(scene.pulls.map(p => p.id), legacy.pulls.map(p => p.id));
  assert.equal(scene.door.id, legacy.door.id);
  assert.equal(scene.door.handle, legacy.door.handle);
  assert.equal(scene.phone.id, legacy.phone.id);
  assert.equal(scene.mirror, legacy.mirror);
  assert.equal(scene.monitor, legacy.monitor);
  assert.deepEqual(scene.curtains, legacy.curtains);
  assert.deepEqual(scene.window, legacy.window, 'window contents, clouds, birds and mountain ids');
  assert.deepEqual(scene.cars.map(car => car.id), legacy.cars.map(car => car.id));
  assert.deepEqual(Object.keys(scene.specials), Object.keys(legacy.specials));
});

test('new model nodes map to gameplay ids and removed helper nodes stay gone', () => {
  const required = [
    'wde_36', 'wde_51', 'wde_77', 'wde_78', 'wde_106', 'wde_131', 'wde_132',
    'wde_181', 'wde_182', 'wde_183', 'wde_184', 'wde_185', 'wde_186',
    'wde_187', 'wde_188', 'wde_32', 'wde_34', 'wde_35', 'wde_46', 'wde_50',
    'wde_52', 'wde_54', 'wde_56', 'wde_139', 'wde_149',
    'Ventilador_Pas', 'Ventilador_Cordao', 'Abajur', 'bedside-clock',
    'Luminária de lava', 'laundry-basket', 'wardrobe-box-rose',
    'wardrobe-box-plum', 'shelf-plant', 'shelf-book-1', 'shelf-book-2',
    'shelf-book-3', 'shelf-book-4', 'shelf-book-5',
    'picture-1', 'picture-2', 'picture-3', 'picture-4', 'picture-5',
    'Guarda_Roupa', 'Guarda_Roupa_Porta_Esq', 'Guarda_Roupa_Porta_Dir',
    'Guarda_Roupa_Gaveta', 'Guarda_Roupa_Porta_Esq_Handle',
    'Guarda_Roupa_Porta_Dir_Handle',
    'wardrobe-shirt-1', 'wardrobe-shirt-2', 'wardrobe-shirt-3',
    'wardrobe-hanging-shirt-1', 'wardrobe-hanging-shirt-2', 'wardrobe-hanging-shirt-3',
    'wardrobe-shoe-box', 'wardrobe-hat', 'wardrobe-scarf',
    'wardrobe-storage-box-1', 'wardrobe-storage-box-2',
    'Parede_Norte_B', 'Parede_Norte_SobrePorta', 'Porta_Batente', 'Janela_Vidro'
  ];
  for (const id of required) assert.ok(names.has(id), `mapped node ${id}`);
  for (const removed of ['Celular', 'Travesseiro_Branco', 'Travesseiro_Verde', 'Notebook']) {
    assert.equal(names.has(removed), false, `${removed} must not ship as a duplicate`);
  }
  // Gameplay ids must resolve to exactly one node: a legacy leftover with the
  // same wde_* name would shadow the mapped new node in the runtime name map.
  const gameplayCounts = new Map();
  for (const node of glb.nodes) {
    if (/^wde_\d+$/.test(node.name ?? '')) gameplayCounts.set(node.name, (gameplayCounts.get(node.name) ?? 0) + 1);
  }
  assert.deepEqual([...gameplayCounts].filter(([, count]) => count !== 1), [],
    'duplicate wde_* nodes in scene.glb.gz');
  // New model props that became interactive are profiled scene props.
  const propIds = new Set(scene.props.map(prop => prop.id));
  for (const id of ['' +
    'bedside-clock', 'Luminária de lava', 'laundry-basket', 'wardrobe-box-rose',
    'wardrobe-box-plum', 'shelf-plant', 'Caderno_2', 'Caderno_3', 'Pasta_Verde',
    'Vasinho_Cacto', 'Gabinete_PC', 'Biscoito_1', 'Biscoito_2']) {
    assert.ok(propIds.has(id), `scene prop ${id}`);
  }
  for (const id of propIds) assert.doesNotThrow(() => interactableProfile(id), id);
});

function subtreeSummary(source, rootName) {
  const index = source.nodes.findIndex(node => node.name === rootName);
  assert.notEqual(index, -1, `${rootName} in GLB`);
  const names = [], materials = new Set();
  let meshes = 0;
  const visit = i => {
    const node = source.nodes[i];
    if (node.name) names.push(node.name);
    if (node.mesh !== undefined) {
      meshes++;
      for (const primitive of source.meshes[node.mesh].primitives ?? []) {
        const material = source.materials?.[primitive.material];
        if (material?.name) materials.add(material.name);
      }
    }
    for (const child of node.children ?? []) visit(child);
  };
  visit(index);
  return { names: names.sort(), materials: [...materials].sort(), meshes };
}

test('the old iClona phone asset is preserved and the new Celular mesh is excluded', () => {
  const oldPhone = subtreeSummary(legacyExteriorGlb, 'wde_51');
  const newPhone = subtreeSummary(glb, 'wde_51');
  assert.equal(newPhone.names.length, oldPhone.names.length, 'phone mesh subtree nodes');
  assert.deepEqual(newPhone.names, oldPhone.names, 'old phone mesh names preserved');
  assert.deepEqual(newPhone.materials, oldPhone.materials, 'old phone materials preserved');
  assert.equal(newPhone.meshes, oldPhone.meshes, 'old phone mesh count preserved');
  assert.deepEqual(scene.phone, legacy.phone, 'old phone metadata kept');
  assert.ok(oldPhone.names.some(name => /iClona/.test(name)), 'old phone glass mesh present');
  for (const node of glb.nodes) {
    assert.equal(/celular/i.test(node.name ?? ''), false, `Celular node leaked: ${node.name}`);
  }
  for (const material of glb.materials ?? []) {
    assert.equal(/celular/i.test(material.name ?? ''), false, `Celular material leaked: ${material.name}`);
  }
  assert.equal(scene.props.some(prop => /celular/i.test(prop.id) || /celular/i.test(prop.name ?? '')), false);
});

test('static batching keeps the mirror reflection layer on merged meshes', () => {
  const root = new THREE.Group();
  const material = new THREE.MeshStandardMaterial({ color: 0x998877, roughness: .8 });
  for (let i = 0; i < 3; i++) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(.2, .2, .2), material);
    mesh.position.x = i * .3;
    mesh.layers.enable(27);
    root.add(mesh);
  }
  batchStaticMeshes(THREE, root, { min: 2 });
  const merged = root.children.filter(child => child.isMesh);
  assert.equal(merged.length, 1, 'meshes were merged into one draw');
  assert.ok((merged[0].layers.mask & (1 << 27)) !== 0, 'merged mesh keeps layer 27');
});

test('every static collider has an explicit profiled material sound class', () => {
  assert.ok(scene.colliders.length > 20);
  for (const collider of scene.colliders) {
    assert.ok(collider.profileId, 'collider profileId is explicit');
    assert.doesNotThrow(() => interactableProfile(collider.profileId), collider.profileId);
    const profile = interactableProfile(collider.profileId);
    assert.deepEqual(profileProblems(profile), [], collider.profileId);
    const body = profile.modules.PhysicsBody;
    assert.equal(body.dynamic, false, `${collider.profileId} is static/kinematic`);
    assert.ok(profiles.materials[body.material], `${collider.profileId} material ${body.material}`);
    assert.ok(profiles.materials[body.material].impactSoundBank, `${collider.profileId} impact bank`);
  }
  const staticProfiles = new Set(scene.colliders.map(collider => collider.profileId));
  for (const expected of ['room-floor', 'room-structure', 'room-furnishing',
    'room-glass', 'room-cloth', 'wardrobe', 'bedside-lamp-static']) {
    assert.ok(staticProfiles.has(expected), `static collider profile ${expected}`);
  }
});

test('drawer trays sweep their full travel without intersecting static colliders', () => {
  // Colliders are axis-aligned via shape.position + collider.position.
  const colliders = scene.colliders.map(collider => {
    const rotation = collider.shape.rotation;
    assert.ok(!rotation || (Math.abs(rotation[0]) < 1e-6 && Math.abs(rotation[1]) < 1e-6 &&
      Math.abs(rotation[2]) < 1e-6) || Math.abs(Math.abs(rotation[1]) - 1) < 1e-6,
      'unexpected rotated static shape');
    const centre = collider.position.map((v, i) => v + collider.shape.position[i]);
    // A 180-degree yaw only mirrors x/z; sizes stay axis-aligned.
    const size = collider.shape.size;
    return { centre, half: size.map(v => v / 2), profileId: collider.profileId };
  });
  function overlaps(a, b, eps = 1e-5) {
    for (let i = 0; i < 3; i++) {
      if (a.centre[i] - a.half[i] >= b.centre[i] + b.half[i] - eps) return false;
      if (a.centre[i] + a.half[i] <= b.centre[i] - b.half[i] + eps) return false;
    }
    return true;
  }
  function sweep({ id, base, axis, travel, shapes }) {
    const hits = [];
    for (let s = 0; s <= travel + 1e-9; s += .01) {
      for (const shape of shapes) {
        const centre = base.map((v, i) => v + shape.position[i] + axis[i] * s);
        const box = { centre, half: shape.size.map(v => v / 2) };
        for (const collider of colliders) {
          if (overlaps(box, collider)) hits.push({ s: +s.toFixed(2), profileId: collider.profileId });
        }
      }
    }
    return hits;
  }

  const pulls = new Map(scene.pulls.map(pull => [pull.id, pull]));
  const drawerPulls = new Map();
  for (const pull of scene.pulls) if (pull.drawer) drawerPulls.set(pull.drawer, pull);
  for (const drawer of scene.drawers) {
    const pull = drawerPulls.get(drawer.id);
    assert.ok(pull, `pull for ${drawer.id}`);
    const profile = interactableProfile(pull.id);
    assert.equal(profile.modules.MechanicalJoint.type, 'slider');
    assert.equal(profile.modules.MechanicalJoint.travelM, pull.Travel, `${pull.id} travel`);
    const base = worldTranslation(drawer.id);
    const axis = pull.direction.map(v => Math.sign(v) * (Math.abs(v) > 1e-6 ? 1 : 0));
    const hits = sweep({ id: drawer.id, base, axis, travel: pull.Travel, shapes: drawer.shapes });
    assert.deepEqual(hits, [], `${drawer.id} tray intersects static geometry while sliding`);
  }

  // The new wardrobe's plinth drawer is built in code: Guarda_Roupa_Gaveta
  // starts at [-.85,.09,1.889] and slides along -Z by .52 m.
  const wardrobeBase = worldTranslation('Guarda_Roupa_Gaveta');
  const wardrobeShapes = [
    { position: [0, 0, .01], size: [1.14, .13, .02] },
    { position: [0, -.047, .262], size: [1.088, .016, .484] },
    { position: [.552, -.002, .262], size: [.016, .074, .484] },
    { position: [-.552, -.002, .262], size: [.016, .074, .484] },
    { position: [0, -.002, .512], size: [1.088, .074, .016] }
  ];
  const wardrobeHits = sweep({ id: 'wardrobe-drawer', base: wardrobeBase, axis: [0, 0, -1],
    travel: .52, shapes: wardrobeShapes });
  assert.deepEqual(wardrobeHits, [], 'wardrobe bottom drawer intersects static geometry');
  assert.ok(pulls.has('wde_149'), 'wardrobe legacy pull id retained');
});

test('fan cord is wired to the new cord node and clicking it fires the fan toggle', () => {
  const cordRoot = worldTranslation('Ventilador_Cordao');
  const knob = worldTranslation('wde_50');
  const pull = scene.pulls.find(entry => entry.id === 'wde_50');
  assert.ok(pull?.cord, 'wde_50 is the pull cord');
  for (let i = 0; i < 3; i++) assert.ok(Math.abs(pull.cord[i] - cordRoot[i]) < 1e-3,
    `cord anchor matches Ventilador_Cordao (${cordRoot})`);
  assert.ok(knob[1] < cordRoot[1] - .5, 'wde_50 knob hangs below the cord root');
  assert.equal(interactableProfile('wde_50').modules.MechanicalJoint.role, 'cord');

  const def = scene.props.find(prop => prop.id === 'wde_50');
  const rootGroup = new THREE.Group();
  const knobNode = new THREE.Group();
  knobNode.name = 'wde_50';
  knobNode.position.fromArray(knob);
  rootGroup.add(knobNode);
  const door = new THREE.Group();
  door.position.set(1.155, 1.05, -2.47);
  const lever = new THREE.Group();
  const phone = new THREE.Group();
  phone.position.set(.3, .7, 2.2);
  rootGroup.add(door, lever, phone);
  const nodes = { wde_50: knobNode, wde_187: door, wde_36: lever, wde_51: phone };
  const events = [];
  const data = {
    colliders: [], soft: [], garments: [], props: [def], pulls: [pull], drawers: [],
    phone: { id: 'wde_51' }, door: scene.door, station: scene.station, monitor: '__monitor'
  };
  const physics = createBedroomPhysics(THREE, rootGroup, data, id => nodes[id],
    kind => events.push(kind), () => new THREE.Vector3(), { strict: true, seedContents: true });
  const prop = physics.props.get('wde_50');
  assert.ok(prop?.pull?.cord, 'pull cord line created');
  assert.ok(prop.pull.cord.anchor.distanceTo(new THREE.Vector3(...cordRoot)) < 1e-3);
  assert.equal(physics.click(prop), true);
  assert.deepEqual(events, ['fan'], 'clicking the cord toggles the fan once');
  assert.ok(physics.hitCord(new THREE.Vector3(cordRoot[0] - .06, 1.9, cordRoot[2]),
    new THREE.Vector3(cordRoot[0] + .06, 1.9, cordRoot[2]), .05), 'a passing hand can hit the cord');
});

test('the bed, bedding, curtains and mirrors use the upgraded model meshes', () => {
  const meshSummary = (rootName) => {
    let tris = 0;
    const materials = new Set();
    const visit = index => {
      const node = glb.nodes[index];
      if (node.mesh !== undefined) {
        for (const prim of glb.meshes[node.mesh].primitives ?? []) {
          const position = glb.accessors[prim.attributes.POSITION];
          const indexAccessor = prim.indices !== undefined ? glb.accessors[prim.indices] : null;
          tris += (indexAccessor ? indexAccessor.count : position.count) / 3;
          const material = glb.materials?.[prim.material];
          if (material?.name) materials.add(material.name);
        }
      }
      for (const child of node.children ?? []) visit(child);
    };
    const index = glb.nodes.findIndex(node => node.name === rootName);
    assert.notEqual(index, -1, `${rootName} in GLB`);
    visit(index);
    return { tris, materials: [...materials].sort() };
  };
  for (const [id, material] of [['wde_37', 'QT_Travesseiro_Branco'], ['wde_40', 'QT_Travesseiro_Verde']]) {
    const summary = meshSummary(id);
    assert.equal(summary.tris, 2560, `${id} puffy Round-2 pillow shell`);
    assert.ok(summary.materials.includes(material), `${id} keeps ${material}`);
  }
  assert.equal(meshSummary('Edredom').tris, 4744);
  assert.ok(meshSummary('Edredom').materials.includes('QT_Edredom_Verde'));
  assert.equal(meshSummary('Manta_Rosa').tris, 3924);
  assert.ok(meshSummary('Manta_Rosa').materials.includes('QT_Manta_Rosa'));
  for (const id of ['wde_34', 'wde_35']) {
    const summary = meshSummary(id);
    assert.ok(summary.tris > 4000, `${id} is the pleated thick curtain shell`);
    assert.ok(summary.materials.includes('QT_Cortina'));
  }
});

test('wardrobe contents sit on the latest ASSETS placements and hanging shirts hook the rails', () => {
  const propsMeta = json('public/assets/bedroom/props/props.json');
  const centres = {
    'wardrobe-scarf': [-1.273, 1.590, 1.9685],
    'wardrobe-shirt-1': [-1.298, 1.5945, 2.102],
    'wardrobe-shirt-2': [-0.996, 1.5945, 2.102],
    'wardrobe-shirt-3': [-1.298, 1.5945, 2.376],
    'wardrobe-hat': [-1.004, 1.6145, 2.3325],
    'wardrobe-shoe-box': [-0.560, 0.280, 2.310],
    'wardrobe-storage-box-1': [-1.140, 0.310, 2.320],
    'wardrobe-storage-box-2': [-1.140, 0.510, 2.320]
  };
  for (const [id, expected] of Object.entries(centres)) {
    const spec = propsMeta.props[id];
    assert.ok(spec, `${id} in props.json`);
    const origin = worldTranslation(id);
    const actual = origin.map((value, axis) => value + spec.bbox_center_local[axis]);
    for (let axis = 0; axis < 3; axis++) {
      assert.ok(Math.abs(actual[axis] - expected[axis]) < 2e-3,
        `${id} centre ${actual} vs ${expected}`);
    }
  }
  const rails = {
    'wardrobe-hanging-shirt-1': { y: 1.48, minX: -1.42, maxX: -.86 },
    'wardrobe-hanging-shirt-2': { y: 1.75, minX: -.82, maxX: -.28 },
    'wardrobe-hanging-shirt-3': { y: 1.75, minX: -.82, maxX: -.28 }
  };
  for (const [id, rail] of Object.entries(rails)) {
    const spec = propsMeta.props[id];
    assert.ok(spec?.legacy_anchor, `${id} legacy_anchor`);
    const origin = worldTranslation(id);
    const mount = origin.map((value, axis) => value + spec.legacy_anchor.local_offset[axis]);
    // Old convention: the hook rail mount (old group anchor) sits 5 cm below
    // the rail axis; node origin = anchor - local_offset.
    const axis = [mount[0], mount[1] + .05, mount[2]];
    assert.ok(Math.abs(axis[0] - origin[0] - spec.legacy_anchor.local_offset[0]) < 1e-4);
    assert.ok(axis[0] >= rail.minX && axis[0] <= rail.maxX, `${id} x ${axis[0]} on rail`);
    assert.ok(Math.abs(axis[1] - rail.y) < 2e-3, `${id} rail y ${axis[1]} vs ${rail.y}`);
    assert.ok(Math.abs(axis[2] - 2.20) < 2e-3, `${id} rail z ${axis[2]}`);
  }
});

test('the city house shell is clipped to the room interior while the camera is inside', () => {
  const street = readFileSync(new URL('../src/bedroom-street.js', import.meta.url), 'utf8');
  assert.match(street, /clipCityInsideRoom\(city\)/);
  assert.match(street, /ROOM_CLIP_MIN = Object\.freeze\(\[-2\.26/);
  assert.match(street, /ROOM_CLIP_MAX = Object\.freeze\(\[2\.26/);
  assert.match(street, /vWdeCityWorld/);
  assert.match(street, /discard;/);
  assert.match(street, /cameraPosition\.x/);
});
