import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';
import { createBedroomPhysics } from '../src/bedroom-physics.js';
import { createWardrobe } from '../src/bedroom-wardrobe.js';
import { createStandaloneHand, handBasis } from '../src/avatar-hands.js';
import { approachPoint } from '../src/hand-grab.mjs';
import { authoredGrip, gripSurface, palmSign } from '../src/grip-pose.mjs';
import { GRASP } from '../src/grasp.mjs';

// Headless grip QA for the drawer / wardrobe contents listed in
// docs/pietra-bedroom/AUDIT-DRAWERS.md §3. The real scene GLB (gzipped),
// wardrobe GLB, and standalone hand rigs are loaded once, and each object is
// placed in an isolated cannon world at open space for every case. The test
// drives the same four grab paths as the game:
//   - controller nearby grab (authored zone, or objectGrip when unauthored)
//   - tracked-hand physical grab (physical hand proxy present)
//   - tracked-hand adaptive pinch profile
//   - tracked-hand adaptive power/wrap profile
// for both hands, checks the hand sits on the surface, fingers stay outside
// the mesh/collider, the seat does not snap wildly, the hold does not drift
// more than 1 cm over 2 s, and release/throw works.

globalThis.self = globalThis;
if (!globalThis.URL.createObjectURL) globalThis.URL.createObjectURL = () => 'blob:x';
if (!globalThis.URL.revokeObjectURL) globalThis.URL.revokeObjectURL = () => {};
globalThis.createImageBitmap = async () => ({ width: 1, height: 1, close() {} });

const shape = (size, extra = {}) => ({
  position: [0, 0, 0], rotation: [0, 0, 0, 1], size, sphere: false,
  friction: .56, bounce: .05, ...extra
});

const OPEN = new THREE.Vector3(0, 1.5, 0);
const sceneJson = JSON.parse(await readFile(new URL('../public/assets/bedroom/scene.json', import.meta.url), 'utf8'));
const byId = new Map(sceneJson.props.map(def => [def.id, def]));

const sceneRaw = gunzipSync(await readFile(new URL('../public/assets/bedroom/scene.glb.gz', import.meta.url)));
const sceneGltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
  .parseAsync(Uint8Array.from(sceneRaw).buffer, '');
const sceneTemplate = sceneGltf.scene;
sceneTemplate.updateMatrixWorld(true);

const wardrobeRaw = await readFile(new URL('../public/assets/bedroom/wardrobe_2door.glb', import.meta.url));
const wardrobeGltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
  .parseAsync(Uint8Array.from(wardrobeRaw).buffer, '');
const wardrobeTemplate = createWardrobe(THREE, new THREE.Group(), {
  colliders: [], soft: [], props: [], pulls: [], drawers: [],
  phone: { id: 'phone' }, door: { id: 'door', shapes: [shape([.85, 2.12, .071])] },
  station: { position: [9, 9, 9], shape: shape([.1, .1, .1]) }
}, wardrobeGltf);
const wardrobeSpecs = new Map(wardrobeTemplate.physics.contents.map(spec => [spec.id, spec]));

const hands = {};
for (const side of ['left', 'right']) {
  const bytes = await readFile(new URL(`../public/assets/hand/${side}.glb`, import.meta.url));
  const sideLetter = side === 'left' ? 'L' : 'R';
  const { scene } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
    .parseAsync(Uint8Array.from(bytes).buffer, '');
  const hand = createStandaloneHand(THREE, scene, sideLetter);
  scene.updateMatrixWorld(true);
  const get = name => scene.getObjectByName(name + sideLetter);
  const wrist = get('Wrist').getWorldPosition(new THREE.Vector3());
  const restBasis = handBasis(THREE, wrist,
    get('Index2').getWorldPosition(new THREE.Vector3()),
    get('Pinky2').getWorldPosition(new THREE.Vector3()));
  const inverseRest = restBasis.clone().invert();
  const middle = get('Middle2').getWorldPosition(new THREE.Vector3()).sub(wrist)
    .applyQuaternion(inverseRest);
  const palmOffset = middle.multiplyScalar(.66);
  // Palmar skin plane near the palm centre, measured from the hand asset so
  // the adaptive hold seats the visible palm (not just the bone centre) on the
  // object.
  const mesh = scene.getObjectByProperty('isSkinnedMesh', true);
  const position = mesh.geometry.attributes.position;
  const vertex = new THREE.Vector3();
  let palmarY = side === 'right' ? -Infinity : Infinity;
  for (let i = 0; i < position.count; i++) {
    mesh.getVertexPosition(i, vertex);
    vertex.applyMatrix4(mesh.matrixWorld).sub(wrist).applyQuaternion(inverseRest);
    if (Math.hypot(vertex.x - palmOffset.x, vertex.z - palmOffset.z) > .015) continue;
    palmarY = side === 'right' ? Math.max(palmarY, vertex.y) : Math.min(palmarY, vertex.y);
  }
  const palmSkinOffset = new THREE.Vector3(palmOffset.x, palmarY, palmOffset.z);
  hands[side] = { hand, scene, sideLetter, palmOffset, palmSkinOffset };
  hand.update(null, false);
}

function buildFixture({ targetId, group = null, wardrobe = false }) {
  const root = new THREE.Group();
  const nodes = {};
  let defs, soft = [], garments = [];
  if (wardrobe) {
    const spec = wardrobeSpecs.get(targetId);
    const clone = spec.object.clone(true);
    clone.position.copy(OPEN);
    clone.quaternion.identity();
    clone.scale.set(1, 1, 1);
    root.add(clone);
    nodes[targetId] = clone;
    defs = [{
      id: spec.id, profileId: spec.profileId, startAsleep: true,
      shapes: spec.shapes ?? [{ size: spec.size, position: [0, 0, 0], rotation: [0, 0, 0, 1], friction: .6, bounce: .02 }]
    }];
  } else if (!group) {
    const template = sceneTemplate.getObjectByName(targetId);
    const clone = cloneSkeleton(template);
    clone.position.copy(OPEN);
    clone.quaternion.copy(template.getWorldQuaternion(new THREE.Quaternion()));
    clone.scale.copy(template.getWorldScale(new THREE.Vector3()));
    root.add(clone);
    nodes[targetId] = clone;
    defs = [JSON.parse(JSON.stringify(byId.get(targetId)))];
  } else {
    const template = sceneTemplate.getObjectByName(group.core);
    const clone = cloneSkeleton(template);
    clone.position.copy(OPEN);
    clone.quaternion.copy(template.getWorldQuaternion(new THREE.Quaternion()));
    root.add(clone);
    const ids = [group.core, ...group.ends];
    for (const id of ids) nodes[id] = id === group.core ? clone : clone.getObjectByName(id);
    const softSpec = sceneJson.soft.find(entry => entry.core === group.core);
    soft = [softSpec];
    garments = sceneJson.garments.filter(entry => entry.core === group.core);
    defs = ids.map(id => JSON.parse(JSON.stringify(byId.get(id))));
  }
  const door = new THREE.Group();
  door.position.set(-5, 0, 0);
  root.add(door);
  nodes.wde_187 = door;
  const phone = new THREE.Group();
  phone.position.set(5, 1, 0);
  root.add(phone);
  nodes.__phone = phone;
  root.updateMatrixWorld(true);

  const data = {
    colliders: [], soft, garments, props: defs, pulls: [], drawers: [],
    phone: { id: '__phone' },
    door: { id: 'wde_187', handle: 'wde_36', shapes: [shape([.85, 2.12, .071])] },
    station: { position: [9, 9, 9], shape: shape([.1, .1, .1]) },
    monitor: '__monitor'
  };
  const physics = createBedroomPhysics(THREE, root, data,
    id => nodes[id] ?? root.getObjectByName(id), () => {}, undefined, { strict: true });
  return { root, nodes, physics, prop: physics.props.get(targetId) };
}

function closestColliderPoint(body, point) {
  let best = null, bestDistance = Infinity;
  const bodyQ = new THREE.Quaternion().copy(body.quaternion);
  const bodyPos = new THREE.Vector3().copy(body.position);
  for (const [index, shape] of body.shapes.entries()) {
    const center = new THREE.Vector3().copy(body.shapeOffsets[index]).applyQuaternion(bodyQ).add(bodyPos);
    const orientation = new THREE.Quaternion().copy(body.shapeOrientations[index]);
    const shapeQ = bodyQ.clone().multiply(orientation);
    const local = point.clone().sub(center).applyQuaternion(shapeQ.clone().invert());
    let closest = null;
    if (shape instanceof CANNON.Box) {
      const half = shape.halfExtents;
      closest = new THREE.Vector3(
        Math.max(-half.x, Math.min(half.x, local.x)),
        Math.max(-half.y, Math.min(half.y, local.y)),
        Math.max(-half.z, Math.min(half.z, local.z)));
    } else if (shape instanceof CANNON.Sphere) {
      closest = local.lengthSq() > 1e-12 ? local.clone().setLength(shape.radius) : new THREE.Vector3(0, 0, shape.radius);
    } else if (shape instanceof CANNON.Cylinder) {
      const half = shape.height / 2;
      const y = THREE.MathUtils.clamp(local.y, -half, half);
      const radius = THREE.MathUtils.lerp(shape.radiusBottom, shape.radiusTop, (y + half) / shape.height);
      const radial = new THREE.Vector3(local.x, 0, local.z);
      if (radial.lengthSq() > radius * radius) radial.setLength(radius);
      closest = radial.setY(y);
    }
    if (!closest) continue;
    const world = closest.applyQuaternion(shapeQ).add(center);
    const distance = world.distanceTo(point);
    if (distance < bestDistance) { bestDistance = distance; best = world; }
  }
  return best;
}

function digitCurlDegrees(bones, sideLetter) {
  // world positions of each joint in the chain, from knuckle to tip
  const points = bones.map(bone => bone.getWorldPosition(new THREE.Vector3()));
  const segments = [];
  for (let i = 1; i < points.length; i++) {
    const segment = points[i].clone().sub(points[i - 1]);
    if (segment.lengthSq() > 1e-10) segments.push(segment.normalize());
  }
  let total = 0;
  for (let i = 1; i < segments.length; i++) {
    total += Math.acos(THREE.MathUtils.clamp(segments[i - 1].dot(segments[i]), -1, 1));
  }
  return THREE.MathUtils.radToDeg(total);
}

function palmPose(palm, basis, side) {
  const offset = hands[side].palmOffset.clone().applyQuaternion(basis);
  return { palm: palm.clone(), wrist: palm.clone().sub(offset) };
}

// Natural hand orientation that matches an authored zone's grip frame, so the
// seat does not have to twist the object into an arbitrary hand roll.
function zoneBasis(zone, body, side) {
  const quaternion = new THREE.Quaternion().copy(body.quaternion);
  const normal = new THREE.Vector3(...zone.local_normal).normalize();
  const tangent = new THREE.Vector3(...zone.local_tangent).projectOnPlane(normal).normalize();
  const soft = zone.finger_pose === 'soft_pinch';
  const precision = zone.finger_pose === 'precision';
  let backward = tangent.clone();
  if (zone.finger_pose === 'handle_hook') backward.crossVectors(normal, tangent).normalize();
  if (soft || precision) backward.copy(normal);
  const outward = zone.local_palm_normal ? new THREE.Vector3(...zone.local_palm_normal).normalize()
    : soft || precision ? new THREE.Vector3(0, 1, 0) : normal.clone();
  if (zone.local_wrist_direction) backward.set(...zone.local_wrist_direction).projectOnPlane(outward).normalize();
  else backward.projectOnPlane(outward).normalize();
  const palm = outward.clone().multiplyScalar(-palmSign(side));
  const thumb = palm.clone().cross(backward);
  if (zone.thumb_up && thumb.y < 0) { thumb.negate(); backward.negate(); }
  const local = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(thumb, palm, backward));
  return {
    basis: quaternion.clone().multiply(local),
    normal: normal.clone().applyQuaternion(quaternion),
    outward: outward.clone().applyQuaternion(quaternion)
  };
}

function genericBasis(direction, side) {
  const palmar = direction.clone().negate();
  const tangent = Math.abs(direction.x) > .9 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0);
  const wrist = tangent.sub(palmar.clone().multiplyScalar(tangent.dot(palmar))).normalize();
  const y = side === 'left' ? palmar.clone().negate() : palmar.clone();
  const thumb = new THREE.Vector3().crossVectors(y, wrist).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(thumb, y, wrist));
}

function surfacePoint(prop, direction) {
  const center = new THREE.Vector3().copy(prop.body.position);
  const surface = gripSurface(THREE, prop.body);
  let high = .05;
  while (surface(center.clone().addScaledVector(direction, high)) < 0 && high < 2) high *= 2;
  let low = 0;
  for (let i = 0; i < 60; i++) {
    const mid = (low + high) / 2;
    if (surface(center.clone().addScaledVector(direction, mid)) > 0) high = mid;
    else low = mid;
  }
  return center.addScaledVector(direction, (low + high) / 2);
}

function digitChains(scene, sideLetter) {
  const chains = [];
  for (const digit of ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky']) {
    const bones = [];
    scene.traverse(object => {
      if (!object.name.startsWith(digit)) return;
      if (!(object.name.endsWith(sideLetter) || object.name.endsWith(sideLetter + '_end'))) return;
      bones.push(object);
    });
    bones.sort((a, b) => {
      const na = Number(a.name.match(/\d+/)?.[0] ?? 0), nb = Number(b.name.match(/\d+/)?.[0] ?? 0);
      if (na !== nb) return na - nb;
      return (a.name.endsWith('_end') ? 1 : 0) - (b.name.endsWith('_end') ? 1 : 0);
    });
    if (bones.length >= 2) chains.push({ digit, bones });
  }
  return chains;
}

const chainCache = new Map();
function chainsFor(side) {
  if (!chainCache.has(side)) {
    chainCache.set(side, {
      collected: digitChains(hands[side].scene, hands[side].sideLetter),
      world: new Map()
    });
  }
  return chainCache.get(side);
}

function measureHand({ physics, prop, object, handId, side, poseInput }) {
  const { hand, scene, sideLetter } = hands[side];
  let pose = physics.handOnObject(handId, poseInput);
  if (pose.heldBody && pose.preset) pose = { ...pose, tracked: null, squeeze: 1 };
  hand.update(pose, true);
  scene.updateMatrixWorld(true);

  const wristWorld = new THREE.Vector3().copy(pose.position);
  const orientation = new THREE.Quaternion().copy(pose.orientation);
  const middle = scene.getObjectByName('Middle2' + sideLetter);
  const palmWorld = middle
    ? wristWorld.clone().lerp(middle.getWorldPosition(new THREE.Vector3()), .66)
    : wristWorld.clone();
  const palmSurface = hands[side].palmSkinOffset.clone().applyQuaternion(orientation).add(wristWorld);

  const surface = gripSurface(THREE, prop.body);
  const palmCollider = surface(palmWorld);
  // Cloth's collider undershoots the visible fold (sock/outfits), so soft
  // props are measured against the real oriented visual bounds proxy that
  // follows the cloth core (the same surface the hand solver and renderer
  // use); rigid props use their collider solid surface below.
  const visualCoreProp = prop.soft ? prop.soft.parts?.[0] ?? prop : null;
  const visualProxy = visualCoreProp?.grasp ?? null;
  if (visualProxy) visualProxy.setPose(visualCoreProp.body.position, visualCoreProp.body.quaternion);
  const pointSurface = point => visualProxy ? visualProxy.surface(point) : surface(point);
  const closestSurface = point => visualProxy ? visualProxy.closest(point, new THREE.Vector3())
    : closestColliderPoint(prop.body, point);
  let fingerCollider = Infinity;
  let fingerVisual = Infinity;
  let fingerWhere = null;
  let fingerVisualWhere = null;

  // Finger chains: index 0 is the metacarpal inside the palm; digits 1.. are
  // the actual finger phalanges. Sample the phalanx and each joint.
  const cache = chainsFor(side);
  const tips = {};
  const curls = {};
  for (const { digit, bones } of cache.collected) {
    const tipBone = bones.at(-1);
    const tip = tipBone.getWorldPosition(new THREE.Vector3());
    tips[digit] = tip;
    curls[digit] = digitCurlDegrees(bones, sideLetter);
    for (let k = 1; k < bones.length - 1; k++) {
      const a = bones[k].getWorldPosition(new THREE.Vector3());
      const b = bones[k + 1].getWorldPosition(new THREE.Vector3());
      for (const t of [0, .25, .5, .75, 1]) {
        const point = a.clone().lerp(b, t);
        const collider = surface(point);
        if (collider < fingerCollider) {
          fingerCollider = collider;
          fingerWhere = { digit, k, t };
        }
        if (visualProxy) {
          const visual = visualProxy.surface(point);
          if (visual < fingerVisual) { fingerVisual = visual; fingerVisualWhere = { digit, k, t, point: point.toArray() }; }
        }
      }
    }
    for (const bone of bones.slice(1)) {
      const point = bone.getWorldPosition(new THREE.Vector3());
      const collider = surface(point);
      if (collider < fingerCollider) {
        fingerCollider = collider;
        fingerWhere = { digit, joint: bone.name };
      }
      if (visualProxy) {
        const visual = visualProxy.surface(point);
        if (visual < fingerVisual) { fingerVisual = visual; fingerVisualWhere = { digit, joint: bone.name, point: point.toArray() }; }
      }
    }
  }

  const tipGaps = {};
  for (const [digit, tip] of Object.entries(tips)) tipGaps[digit] = pointSurface(tip);
  const palmNormal = new THREE.Vector3(0, palmSign(side), 0).applyQuaternion(orientation).normalize();
  const nearest = closestSurface(palmWorld);
  const palmFacing = nearest ? palmNormal.dot(nearest.clone().sub(palmWorld).normalize()) : -1;
  // Thumb and index must straddle the object: the line between their closest
  // surface points passes through the solid (or visible cloth) volume.
  const thumbPoint = closestSurface(tips.Thumb);
  const indexPoint = closestSurface(tips.Index);
  let oppositionMin = Infinity;
  for (let k = 1; k < 10; k++)
    oppositionMin = Math.min(oppositionMin, pointSurface(thumbPoint.clone().lerp(indexPoint, k / 10)));
  const nearTips = Object.values(tipGaps).filter(gap => gap <= .015 && gap >= -.002).length;

  return {
    pose, palmWorld, palmSurface, palmCollider, fingerCollider, fingerVisual, fingerWhere, fingerVisualWhere,
    wristWorld, orientation, tipGaps, curls, palmFacing, oppositionMin, nearTips, tipsWorld: tips
  };
}

function zoneOutward(zone, body, side, approachWorld) {
  const quaternion = new THREE.Quaternion().copy(body.quaternion);
  const outwardLocal = zone.local_palm_normal ? new THREE.Vector3(...zone.local_palm_normal).normalize()
    : (zone.finger_pose === 'soft_pinch' || zone.finger_pose === 'precision')
      ? new THREE.Vector3(0, approachWorld.clone().applyQuaternion(quaternion.clone().invert()).y < -.20 ? -1 : 1, 0)
      : new THREE.Vector3(...zone.local_normal).normalize();
  return outwardLocal.applyQuaternion(quaternion);
}

const MODES = ['controller', 'tracked-physical', 'adaptive-pinch', 'adaptive-power'];
const HANDS = ['left', 'right'];
const rows = [];

function scenarioFor(prop, hand, scenario) {
  const zones = prop.def.gripZones ?? [];
  if (scenario.zone) {
    const zone = typeof scenario.zone === 'string'
      ? zones.find(entry => entry.zone_id === scenario.zone) : scenario.zone;
    assert.ok(zone, `${prop.def.id} is missing zone ${scenario.zone?.zone_id ?? scenario.zone}`);
    const frame = zoneBasis(zone, prop.body, hand);
    const anchor = new THREE.Vector3(...zone.local_position_m)
      .applyQuaternion(new THREE.Quaternion().copy(prop.body.quaternion))
      .add(new THREE.Vector3().copy(prop.body.position));
    const anchorProbe = scenario.topDown
      ? anchor.clone().addScaledVector(new THREE.Vector3(0, 1, 0), .025)
      : anchor.clone().addScaledVector(frame.normal, .025);
    return { zone, frame, anchor, anchorProbe };
  }
  const direction = new THREE.Vector3(...scenario.direction).normalize();
  const surface = surfacePoint(prop, direction);
  return { zone: null, frame: { basis: genericBasis(direction, hand), normal: direction },
    anchor: surface, anchorProbe: surface.clone().addScaledVector(direction, .025) };
}

function exercise({ target, scenario, hand, mode, fixture }) {
  const { physics, prop, nodes } = fixture;
  const object = nodes[target.visualId ?? target.id] ?? nodes[target.id];
  const zone = scenario.zone
    ? (prop.def.gripZones ?? []).find(entry => entry.zone_id === scenario.zone)
    : null;
  assert.ok(!scenario.zone || zone, `${prop.def.id} is missing zone ${scenario.zone}`);
  const label = zone?.zone_id ?? scenario.name;
  const resolved = { ...scenario, zone };
  const { frame, anchorProbe } = scenarioFor(prop, hand, resolved);
  const bodyQ = new THREE.Quaternion().copy(prop.body.quaternion);
  const bodyPos = new THREE.Vector3().copy(prop.body.position);
  const contact = zone
    ? new THREE.Vector3(...zone.local_position_m).applyQuaternion(bodyQ).add(bodyPos)
    : anchorProbe.clone();
  let basis = frame.basis;
  let wrist, palm;
  if (zone) {
    // The natural hand pose for this zone, computed by the same authoredGrip
    // math the game uses. Placing the physical hand there keeps the held prop
    // at its rest pose and lets the authored clearance drive palm placement.
    const authored = authoredGrip(THREE, prop.body, prop.def.gripZones, contact,
      contact.clone().addScaledVector(frame.normal, .05), frame.basis, hand, false);
    assert.ok(authored, `${prop.def.id} authoredGrip returned nothing for ${zone.zone_id}`);
    assert.equal(authored.zone, zone.zone_id,
      `${prop.def.id} ${hand} picked zone ${authored.zone} instead of ${zone.zone_id}`);
    basis = bodyQ.clone().multiply(authored.orientation);
    wrist = authored.position.clone().applyQuaternion(bodyQ).add(bodyPos);
    palm = wrist.clone().add(hands[hand].palmOffset.clone().applyQuaternion(basis));
  } else {
    palm = anchorProbe.clone();
    ({ wrist } = palmPose(palm, basis, hand));
  }
  const initialQ = new THREE.Quaternion().copy(prop.body.quaternion);
  const initialPos = new THREE.Vector3().copy(prop.body.position);
  const handId = mode === 'controller' ? 'controller-' + hand : hand;
  // Use the same canonical zone-normal approach the capture harness uses, so
  // the authored hold is resolved from the approached zone on every scenario.
  const from = zone ? contact.clone().addScaledVector(frame.normal, .05) : approachPoint(palm, basis, hand);
  let holdPoint = palm.clone();

  if (mode.startsWith('adaptive')) {
    // Adaptive tracked grabs happen without a physical proxy: a tracked hand
    // closes on the visible surface and the adaptive profile carries it
    // (authored zones win only when a physical proxy exists). The palm skin
    // point, not the wrist bone, is seated on the surface for a power wrap.
    const gripType = mode === 'adaptive-pinch' ? 'pinch' : 'power';
    if (mode === 'adaptive-power') {
      // A one-hand power wrap on a chunky solid closes around a face edge (or
      // the crown of a ball), not flat into the middle of a large face.
      const primary = prop.grasp.primary;
      const normal = new THREE.Vector3(0, 1, 0).applyQuaternion(bodyQ).normalize();
      basis = genericBasis(normal, hand);
      const sphere = prop.def.shapes?.length === 1 && prop.def.shapes[0].sphere;
      if (sphere) {
        contact.copy(surfacePoint(prop, normal));
      } else {
        const inverseBody = bodyQ.clone().invert();
        const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(basis).applyQuaternion(inverseBody);
        const thumbDir = new THREE.Vector3(1, 0, 0).applyQuaternion(basis).applyQuaternion(inverseBody);
        const local = primary.center.clone();
        for (const direction of [forward, thumbDir]) {
          const axis = Math.abs(direction.x) >= Math.abs(direction.z) ? 0 : 2;
          const sign = direction.getComponent(axis) >= 0 ? 1 : -1;
          const extent = primary.half.getComponent(axis);
          const offset = Math.min(.045, extent * .45);
          local.setComponent(axis, primary.center.getComponent(axis) + sign * (extent - offset));
        }
        local.y = primary.center.y + primary.half.y;
        contact.copy(local).applyQuaternion(bodyQ).add(bodyPos);
      }
      const skin = contact.clone().addScaledVector(normal, .002);
      wrist = skin.clone().sub(hands[hand].palmSkinOffset.clone().applyQuaternion(basis));
      holdPoint = skin;
    } else {
      const adaptivePalm = contact.clone().addScaledVector(frame.outward ?? frame.normal, .025);
      ({ wrist } = palmPose(adaptivePalm, basis, hand));
      holdPoint = contact.clone().addScaledVector(frame.normal, .002);
    }
    const adaptiveFrom = approachPoint(wrist.clone().add(hands[hand].palmOffset.clone().applyQuaternion(basis)), basis, hand);
    assert.equal(physics.grab(hand, contact, basis, prop, {
      contact, from: adaptiveFrom, wrist, adaptive: true, gripType
    }), true);
  } else if (mode === 'tracked-physical') {
    const physical = physics.physicalHands.setPose(hand, wrist, basis, 0, wrist, { open: false });
    assert.ok(physical, 'physical hand proxy could not be created');
    assert.equal(physics.grab(hand, palm, basis, prop, { contact, from, wrist }), true);
  } else {
    assert.equal(physics.grab(handId, palm, basis, prop, { contact, from, wrist }), true);
  }

  const held = physics.hand.get(handId);
  assert.ok(held, 'grab created no hold');
  const grip = held.grip;
  if (mode === 'controller' || mode === 'tracked-physical') {
    assert.ok(prop.def.gripZones?.length, `${prop.def.id} has no authored zones for ${mode}`);
    assert.equal(grip.zone, zone.zone_id,
      `${prop.def.id} ${label} ${hand} ${mode} picked zone ${grip.zone} instead of ${zone.zone_id}`);
  } else {
    assert.equal(grip.zone, 'adaptive');
    assert.equal(grip.profile, mode === 'adaptive-pinch' ? 'pinch' : 'wrap');
    assert.equal(held.adaptive, true);
  }

  if (mode === 'controller' && hand === 'right' && target.capture && zone) {
    // The studio capture harness grabs the zone with the same canonical hand
    // frame and then renders physics.handOnObject(); verify the resolved grip
    // is byte-for-byte the same pose the test measures.
    const captureGrip = authoredGrip(THREE, prop.body, prop.def.gripZones, contact,
      contact.clone().addScaledVector(frame.normal, .05), frame.basis, hand, false);
    assert.ok(captureGrip, `${prop.def.id} capture grip resolved nothing`);
    assert.equal(captureGrip.zone, grip.zone, `${prop.def.id} capture zone differs from test zone`);
    assert.ok(captureGrip.position.distanceTo(grip.position) < 1e-6,
      `${prop.def.id} capture wrist differs from test wrist by ${captureGrip.position.distanceTo(grip.position)}`);
    assert.ok(captureGrip.orientation.angleTo(grip.orientation) < 1e-6,
      `${prop.def.id} capture orientation differs from test orientation`);
  }

  // Draw the authored grip exactly as the capture harness does: through
  // physics.handOnObject(), before any soft-cloth draping, so the rendered
  // hand pose is identical to the studio screenshot pose.
  const poseInput = mode === 'controller'
    ? { position: wrist, orientation: basis }
    : { position: wrist, orientation: basis, tracked: {} };
  const restMeasured = measureHand({ physics, prop, object, handId, side: hand, poseInput });

  // Seat for 0.5 s, then carry for 2 s while tracking drift from the grasp target.
  let maxDrift = 0;
  const settleSteps = 60;
  for (let i = 0; i < settleSteps + 240; i++) {
    if (mode === 'tracked-physical') {
      const physical = physics.physicalHands.setPose(hand, wrist, basis, i / 120, wrist, { open: false });
      assert.ok(physical);
      physics.updateGrab(hand, holdPoint, basis);
    } else {
      physics.updateGrab(handId, holdPoint, basis, mode.startsWith('adaptive') ? (mode === 'adaptive-pinch' ? 'pinch' : 'power') : null);
    }
    physics.tick(1 / 120);
    assert.equal(prop.held, handId, `${prop.def.id} ${mode} ${hand} dropped at step ${i}`);
    if (i >= settleSteps) {
      const target = held.fixedPosition
        ? new THREE.Vector3().copy(held.fixedPosition)
        : held.offset.clone().applyQuaternion(held.orientation).add(held.point);
      const driftNow = new THREE.Vector3().copy(prop.body.position).distanceTo(target);
      maxDrift = Math.max(maxDrift, driftNow);
    }
  }
  assert.ok(maxDrift <= .01, `${prop.def.id} ${label} ${hand} ${mode} drifted ${(maxDrift * 1000).toFixed(1)} mm`);

  const bodyRotationSettled = initialQ.angleTo(new THREE.Quaternion().copy(prop.body.quaternion)) * 180 / Math.PI;

  // Drawn hand pose after the hold settles.
  const measured = measureHand({
    physics, prop, object, handId, side: hand, poseInput
  });
  const pose = measured.pose;
  const drawnWrist = new THREE.Vector3().copy(pose.position);
  const drawnOrientation = new THREE.Quaternion().copy(pose.orientation);

  // Seat alignment: the drawn grip frame should match the requested hand basis
  // for authored/adaptive holds, and the prop centre should not teleport.
  const seatAngle = drawnOrientation.angleTo(basis) * 180 / Math.PI;
  if ((mode === 'controller' || mode === 'tracked-physical') && prop.def.gripZones?.length && !prop.soft) {
    assert.ok(seatAngle < 20, `${prop.def.id} ${mode} ${hand} seat rotation error ${seatAngle.toFixed(1)} deg`);
  }
  const jump = new THREE.Vector3().copy(prop.body.position).distanceTo(initialPos);
  assert.ok(jump < .35, `${prop.def.id} ${label} ${hand} ${mode} object jumped ${(jump * 1000).toFixed(1)} mm`);

  // Palm-to-surface clearance.
  let planeClearance = null;
  let expectedClearance = null;
  if (mode === 'controller' || mode === 'tracked-physical') {
    assert.ok(grip.zone, `${prop.def.id} used no authored zone (${grip.zone})`);
    const zoneEntry = prop.def.gripZones.find(entry => entry.zone_id === grip.zone);
    assert.ok(zoneEntry, `${prop.def.id} zone ${grip.zone} not found`);
    const outward = zoneOutward(zoneEntry, prop.body, hand, from.clone().sub(contact));
    const anchorWorld = grip.anchor.clone().applyQuaternion(new THREE.Quaternion().copy(prop.body.quaternion))
      .add(new THREE.Vector3().copy(prop.body.position));
    planeClearance = new THREE.Vector3().copy(pose.position).sub(anchorWorld).dot(outward);
    expectedClearance = zoneEntry.clearance_m ?? (zoneEntry.finger_pose === 'soft_pinch' ? .042 :
      zoneEntry.finger_pose === 'precision' ? .043 : zoneEntry.finger_pose === 'handle_hook' ? .060 : .052);
    assert.ok(Math.abs(planeClearance - expectedClearance) <= .01,
      `${prop.def.id} ${label} ${hand} ${mode} palm clearance ` +
      `${(planeClearance * 1000).toFixed(1)} mm vs zone ${(expectedClearance * 1000).toFixed(1)} mm`);
  } else {
    // Adaptive power maps the contact surface onto the palm; adaptive pinch
    // maps it onto the pinched point, so palm clearance is bounded.
    const outward = new THREE.Vector3(0, -palmSign(hand), 0).applyQuaternion(basis).normalize();
    const anchorWorld = grip.anchor.clone().applyQuaternion(new THREE.Quaternion().copy(prop.body.quaternion))
      .add(new THREE.Vector3().copy(prop.body.position));
    if (mode === 'adaptive-power') {
      planeClearance = measured.palmSurface.clone().sub(anchorWorld).dot(outward);
      expectedClearance = 0;
      assert.ok(Math.abs(planeClearance) <= .01,
        `${prop.def.id} ${hand} adaptive power palm clearance ${(planeClearance * 1000).toFixed(1)} mm`);
    } else {
      planeClearance = measured.palmWorld.clone().sub(anchorWorld).dot(outward);
      expectedClearance = null;
      assert.ok(planeClearance >= -.01 && planeClearance <= .06,
        `${prop.def.id} ${hand} adaptive pinch palm clearance ${(planeClearance * 1000).toFixed(1)} mm`);
    }
  }

  // Fingers must stay outside the solid collider and the visual mesh bounds.
  assert.ok(measured.fingerCollider >= -.001,
    `${prop.def.id} ${label} ${hand} ${mode} finger inside collider by ` +
    `${(-measured.fingerCollider * 1000).toFixed(1)} mm at ${JSON.stringify(measured.fingerWhere)}`);
  const visualChecked = mode === 'controller' || mode === 'tracked-physical';
  if (restMeasured.fingerVisual !== Infinity && visualChecked) {
    assert.ok(restMeasured.fingerVisual >= -.001,
      `${prop.def.id} ${label} ${hand} ${mode} finger inside visual bounds by ` +
      `${(-restMeasured.fingerVisual * 1000).toFixed(1)} mm`);
  }
  if (mode === 'controller' || mode === 'tracked-physical') {
    assert.ok(restMeasured.fingerCollider >= -.001,
      `${prop.def.id} ${label} ${hand} ${mode} rendered-pose finger inside collider by ` +
      `${(-restMeasured.fingerCollider * 1000).toFixed(1)} mm at ${JSON.stringify(restMeasured.fingerWhere)}`);
  }

  // The drawn fixed hold (the pose the capture renders) must actually hold the
  // object: palm faces the object, at least three fingertips (including the
  // thumb) sit on the surface, the thumb opposes the index across the volume,
  // and the digits are curled. Adaptive paths are checked above for clearance,
  // drift and release; their hand pose follows the tracked wrist, not a
  // screenshot-authored fixed grip.
  const authoredMode = mode === 'controller' || mode === 'tracked-physical';
  if (authoredMode) {
  assert.ok(restMeasured.palmFacing > .6,
    `${prop.def.id} ${label} ${hand} ${mode} palm faces surface ${restMeasured.palmFacing.toFixed(2)} (need > 0.6)`);
  const tipSummary = Object.entries(restMeasured.tipGaps)
    .map(([digit, gap]) => `${digit}:${(gap * 1000).toFixed(1)}`).join(' ');
  assert.ok(restMeasured.tipGaps.Thumb <= .015 && restMeasured.tipGaps.Thumb >= -.002,
    `${prop.def.id} ${label} ${hand} ${mode} thumb tip is ${(restMeasured.tipGaps.Thumb * 1000).toFixed(1)} mm from surface (${tipSummary})`);
  assert.ok(restMeasured.nearTips >= 3,
    `${prop.def.id} ${label} ${hand} ${mode} only ${restMeasured.nearTips} fingertips near surface (${tipSummary})`);
  assert.ok(restMeasured.oppositionMin < -.0005,
    `${prop.def.id} ${label} ${hand} ${mode} thumb/index do not straddle the object ` +
    `(closest points line min ${(restMeasured.oppositionMin * 1000).toFixed(1)} mm)`);
  const profile = grip.profile;
  const curlList = ['Index', 'Middle', 'Ring', 'Pinky'].map(digit => restMeasured.curls[digit] ?? 0);
  const minCurl = profile === 'wrap' || profile === 'handle' ? 55
    : profile === 'hook' ? 45
    : profile === 'pinch' || profile === 'fabric' || profile === 'precision' ? 35 : 25;
  const curledFingers = curlList.filter(value => value >= minCurl).length;
  const needed = profile === 'wrap' || profile === 'handle' ? 3 : 2;
  assert.ok(curledFingers >= needed,
    `${prop.def.id} ${label} ${hand} ${mode} ${profile} fingers too straight ` +
    `(${curlList.map(value => value.toFixed(0)).join('/')} deg, need ${needed} >= ${minCurl})`);
  if (profile !== 'support' && profile !== 'phone') {
    assert.ok(restMeasured.curls.Thumb >= 20,
      `${prop.def.id} ${label} ${hand} ${mode} thumb too straight ${(restMeasured.curls.Thumb ?? 0).toFixed(0)} deg`);
  }
  }

  // Release/throw: move the hand smoothly for 0.25 s, then let go.
  const throws = [];
  const offThrow = physics.events.on('throw', event => throws.push(event));
  const beforeRelease = new THREE.Vector3().copy(prop.body.position);
  const velocity = new THREE.Vector3(.9, 1.05, .35); // ~1.42 m/s
  for (let i = 1; i <= 30; i++) {
    const delta = velocity.clone().multiplyScalar(i / 120);
    if (mode === 'tracked-physical') {
      const targetWrist = wrist.clone().add(delta);
      physics.physicalHands.setPose(hand, targetWrist, basis, (settleSteps + 240 + i) / 120, targetWrist, { open: false });
      physics.updateGrab(hand, holdPoint.clone().add(delta), basis);
    } else if (mode.startsWith('adaptive')) {
      physics.updateGrab(handId, holdPoint.clone().add(delta), basis);
    } else {
      physics.updateGrab(handId, palm.clone().add(delta), basis);
    }
    physics.tick(1 / 120);
  }
  assert.equal(physics.release(handId, true), true, 'release returned false');
  offThrow?.();
  assert.equal(prop.held, false, 'prop still held after release');
  assert.equal(prop.body.type, CANNON.Body.DYNAMIC, 'prop not dynamic after release');
  const releaseSpeed = prop.body.velocity.length();
  assert.ok(releaseSpeed > .25 || throws.length > 0,
    `${prop.def.id} ${label} ${hand} ${mode} throw had speed ${releaseSpeed.toFixed(2)}`);
  for (let i = 0; i < 10; i++) physics.tick(1 / 120);
  const moved = new THREE.Vector3().copy(prop.body.position).distanceTo(beforeRelease);
  assert.ok(moved > .01, `${prop.def.id} ${mode} ${hand} did not move after release (${moved.toFixed(3)} m)`);

  // Seat snap from the authored grip frame: natural basis should not twist the
  // object, and a non-seated hold keeps its world orientation.
  const snap = bodyRotationSettled;
  rows.push({
    object: target.label, id: prop.def.id, scenario: label,
    hand, mode, pass: true, zone: grip.zone ?? '-', profile: grip.profile,
    clearanceMm: planeClearance === null ? null : planeClearance * 1000,
    expectedClearanceMm: expectedClearance === null ? null : expectedClearance * 1000,
    fingerColliderMm: measured.fingerCollider * 1000,
    fingerVisualMm: measured.fingerVisual === Infinity ? null : measured.fingerVisual * 1000,
    fingerVisualWhere: measured.fingerVisualWhere,
    renderedFingerColliderMm: restMeasured.fingerCollider * 1000,
    renderedFingerVisualMm: restMeasured.fingerVisual === Infinity ? null : restMeasured.fingerVisual * 1000,
    driftMm: maxDrift * 1000, seatAngle, jumpMm: jump * 1000, bodySnap: snap,
    palmFacing: restMeasured.palmFacing, nearTips: restMeasured.nearTips,
    tipGapsMm: Object.fromEntries(Object.entries(restMeasured.tipGaps).map(([digit, gap]) => [digit, gap * 1000])),
    oppositionMinMm: restMeasured.oppositionMin * 1000, curlsDeg: restMeasured.curls,
    releaseSpeed, throwEvent: throws.length > 0
  });
  return { snap };
}

function defineObject(label, spec) {
  const group = spec.group ?? null;
  const wardrobe = spec.wardrobe ?? false;
  const targetId = spec.target ?? label;
  const def = wardrobe ? {
    shapes: wardrobeSpecs.get(targetId).shapes
      ?? [{ size: wardrobeSpecs.get(targetId).size, position: [0, 0, 0] }]
  } : byId.get(targetId);
  const bodyShape = def.shapes.reduce((largest, entry) =>
    entry.size[0] * entry.size[1] * entry.size[2] >
    largest.size[0] * largest.size[1] * largest.size[2] ? entry : largest);
  const pinchSupported = Math.min(...bodyShape.size) <= GRASP.pinchThickness + 1e-9;
  for (const hand of HANDS) {
    test(`${label} (${targetId}) holds for ${hand} hand through all grab paths`, () => {
      for (const scenario of spec.scenarios) {
        for (const mode of MODES) {
          if (mode === 'adaptive-pinch' && !pinchSupported) {
            assert.ok(Math.min(...bodyShape.size) > GRASP.pinchThickness,
              `${targetId} should support adaptive pinch`);
            if (scenario === spec.scenarios[0]) rows.push({
              object: label, id: targetId, scenario: 'all', hand, mode, pass: true,
              zone: '-', profile: '-', pinchNotOffered: true,
              reason: 'adaptive pinch not offered: body thickness exceeds the 40 mm pinch limit; adaptive power applies'
            });
            continue;
          }
          const fixture = buildFixture({ targetId, group, wardrobe });
          exercise({
            target: { id: targetId, label, visualId: group?.core ?? targetId, capture: scenario === spec.scenarios[0] },
            scenario: { zone: scenario.zone, name: scenario.name, direction: scenario.direction, topDown: scenario.topDown },
            hand, mode, fixture
          });
        }
      }
    });
  }
}

const sockSoft = {
  core: 'wde_47', ends: ['wde_48', 'wde_49']
};
for (const [target, scenarios] of [
  ['wde_47', [{ zone: 'edge-0' }, { zone: 'edge-2' }]],
  ['wde_48', [{ zone: 'edge-0' }]],
  ['wde_49', [{ zone: 'edge-1' }]]
]) defineObject(`Meia sem par (${target})`, { target, group: sockSoft, scenarios });

const outfitGroups = [
  ['wde_140', 'wde_141', 'wde_142'],
  ['wde_143', 'wde_144', 'wde_145'],
  ['wde_146', 'wde_147', 'wde_148']
];
for (const [core, left, right] of outfitGroups) {
  const group = { core, ends: [left, right] };
  defineObject(byId.get(core).name + ` (${core})`, {
    target: core, group, scenarios: [{ zone: 'edge-0' }, { zone: 'edge-2' }]
  });
  defineObject(byId.get(left).name + ` (${left})`, {
    target: left, group, scenarios: [{ zone: 'edge-0' }]
  });
  defineObject(byId.get(right).name + ` (${right})`, {
    target: right, group, scenarios: [{ zone: 'edge-1' }]
  });
}

defineObject('Carimbo de emergência (wde_53)', {
  target: 'wde_53', scenarios: [{ zone: 'knob' }, { zone: 'side-0' }]
});
defineObject('Caixa de dentes de mentira (wde_55)', {
  target: 'wde_55', scenarios: [{ zone: 'side-0' }, { zone: 'top' }]
});
for (let id = 57; id <= 76; id++) {
  defineObject(`Bolinha de borracha (wde_${id})`, {
    target: 'wde_' + id, scenarios: [{ zone: 'sphere-4' }]
  });
}
defineObject('Sapo de mola (wde_150)', {
  target: 'wde_150', scenarios: [{ zone: 'side-0' }, { zone: 'top' }]
});

for (const n of [1, 2, 3]) {
  defineObject(`Camiseta dobrada do armário ${n}`, {
    target: `wardrobe-shirt-${n}`, wardrobe: true, scenarios: [{ zone: 'edge-0' }]
  });
  defineObject(`Camisa pendurada do armário ${n}`, {
    target: `wardrobe-hanging-shirt-${n}`, wardrobe: true,
    scenarios: [{ zone: 'hanger' }, { zone: 'side-0' }]
  });
}
defineObject('Caixa de sapatos do armário', {
  target: 'wardrobe-shoe-box', wardrobe: true, scenarios: [{ zone: 'edge-0' }, { zone: 'edge-2' }]
});
defineObject('Chapéu do armário', {
  target: 'wardrobe-hat', wardrobe: true, scenarios: [{ zone: 'edge-0' }, { zone: 'edge-2' }]
});
defineObject('Cachecol do armário', {
  target: 'wardrobe-scarf', wardrobe: true, scenarios: [{ zone: 'edge-0' }, { zone: 'edge-2' }]
});
for (const n of [1, 2]) {
  defineObject(`Caixa de armazenamento do armário ${n}`, {
    target: `wardrobe-storage-box-${n}`, wardrobe: true,
    scenarios: [{ zone: 'edge-0' }, { zone: 'edge-2' }]
  });
}

// Round-4 style props: authored block zones generated by build-bedroom from
// the props.json colliders (same construction as src/bedroom-grips.mjs).
for (const [id, label, scenarios] of [
  ['desk-pen-cup', 'Copo de canetas', ['side-0', 'top']],
  ['desk-sticky-notes', 'Bloco de notas adesivas', ['side-0']],
  ['desk-spiral-notebook', 'Caderno espiral', ['top']],
  ['shelf-book-stack', 'Pilha de livros', ['side-0']],
  ['desk-storage-basket', 'Cesto organizador', ['side-0', 'top']],
  ['floor-wastepaper-bin', 'Lixeira de papel', ['side-0']],
  ['shelf-lucky-cat', 'Gatinho da sorte', ['side-0', 'top']],
  ['shelf-pothos', 'Jiboia', ['side-0', 'top']],
  ['desk-lamp', 'Abajur de mesa', ['side-0']],
  ['wardrobe-pothos', 'Jiboia do armário', ['side-0']],
  ['shelf-trailing-plant', 'Jiboia da prateleira', ['side-0', 'top']]
]) {
  defineObject(`${label} (${id})`, { target: id, scenarios: scenarios.map(zone => ({ zone })) });
}

after(async () => {
  const directory = new URL('../docs/pietra-bedroom/evidence/grips/', import.meta.url);
  await mkdir(directory, { recursive: true });
  await writeFile(new URL('drawer-contents-grips.json', directory), JSON.stringify({
    generatedBy: 'tests/drawer-contents-grips.test.mjs',
    rows
  }, null, 2));
});
