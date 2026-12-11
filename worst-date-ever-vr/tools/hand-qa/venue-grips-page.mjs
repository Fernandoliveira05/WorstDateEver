// Page-side renderer for the venue grip screenshots.
//
// `venue-grips-render.mjs` boots the real game in a venue (via `?venue=`),
// then imports this module in the page and calls `captureVenue`. The real
// first-person hand rig is posed on the real venue prop through the same
// `authoredGrip` / `createStandaloneHand` path the game uses, and the studio
// renderer below photographs it from two angles. Every shot also reports the
// signed fingertip-to-mesh distance so the image and the geometry can be
// checked together.
import * as THREE from 'three';
import { Box, Vec3 } from 'cannon-es';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { createStandaloneHand } from '../../src/avatar-hands.js';
import { PLAYER_HAND_COLOR } from '../../src/xr-hands.mjs';
import { authoredGrip, heldGripPose } from '../../src/grip-pose.mjs';
import { seatVenueGripZones, tabletopGripZones } from '../../src/date/venue-grips.js';
import { venueGripSurface } from '../../src/date/venue-grip-surface.js';

const APPROACH = {
  side: new THREE.Vector3(1, .08, .12).normalize(),
  top: new THREE.Vector3(.06, 1, 0).normalize(),
  front: new THREE.Vector3(.12, .08, 1).normalize()
};
const TIP_BONES = ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky'];
const VIEWS = [
  { id: 'a', direction: new THREE.Vector3(.92, .54, .80).normalize() },
  { id: 'b', direction: new THREE.Vector3(-.58, .88, .74).normalize() }
];

// The authored chair has no grip zones (the game grabs the compound body
// directly). Anchor both hands on the two sides of the real backrest; this is
// the only synthetic zone in the set.
function chairZones(body) {
  const index = body.shapes.findIndex(shape => {
    const half = shape.halfExtents;
    return half && half.y < .07 && half.x > .2 && half.z > .2;
  });
  if (index < 0) return null;
  const half = body.shapes[index].halfExtents;
  const offset = body.shapeOffsets[index];
  const zones = [];
  for (const sign of [-1, 1]) {
    zones.push({
      zone_id: 'chair-seat-' + (sign < 0 ? 'left' : 'right'),
      left_hand_allowed: true, right_hand_allowed: true,
      local_position_m: [sign * half.x * .96, offset.y + half.y * .45, offset.z],
      local_normal: [sign, 0, 0],
      local_tangent: [0, 0, 1],
      approach_half_angle_deg: 105,
      finger_pose: 'power',
      reach_m: .076,
      clearance_m: .024,
      wrist_offset_m: [sign > 0 ? .023 : 0, 0, -.023],
      fixed_wrist_tangent: false
    });
  }
  return zones;
}

function zonesFor(def) {
  return tabletopGripZones(def.id, def.size, def.hint ?? {});
}

function handBasis(direction, hand = 'right') {
  const palmar = direction.clone().negate();
  const tangent = Math.abs(direction.x) > .9 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0);
  const wrist = tangent.sub(palmar.clone().multiplyScalar(tangent.dot(palmar))).normalize();
  const y = hand === 'left' ? palmar.clone().negate() : palmar.clone();
  const thumb = new THREE.Vector3().crossVectors(y, wrist).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(thumb, y, wrist));
}

function tipGaps(handScenes, poses, surface, body) {
  const gaps = [];
  const byHand = {};
  const inverse = body.quaternion.clone().invert();
  for (const { side, pose } of poses) {
    const suffix = side[0].toUpperCase();
    const handGaps = {};
    const required = pose.profile === 'pinch' || pose.profile === 'precision' || pose.profile === 'rim'
      ? ['Thumb', 'Index'] : ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky'];
    for (const digit of TIP_BONES) {
      const bone = handScenes[side].getObjectByName(
        digit + (digit === 'Thumb' ? 3 : 4) + suffix + '_end');
      if (!bone) continue;
      const point = bone.getWorldPosition(new THREE.Vector3()).sub(body.position).applyQuaternion(inverse);
      const gap = surface.signedDistance(point);
      gaps.push(gap);
      handGaps[digit] = gap;
    }
    byHand[side] = {
      gaps: handGaps,
      required,
      maxGap: Math.max(...required.map(digit => handGaps[digit] ?? Infinity)),
      contacting: Object.values(handGaps).filter(gap => gap >= -.005 && gap <= .015).length
    };
  }
  const deepest = gaps.length ? Math.min(...gaps) : null;
  const maxGap = Math.max(...Object.values(byHand).map(hand => hand.maxGap));
  return {
    min: deepest,
    penetration: deepest == null ? null : Math.max(0, -deepest),
    contacting: gaps.filter(gap => gap >= -.005 && gap <= .015).length,
    maxGap,
    pass: deepest !== null && deepest >= -.005 && maxGap <= .015,
    byHand
  };
}

function tipWorld(handScenes, side, digit) {
  const suffix = side[0].toUpperCase();
  return handScenes[side].getObjectByName(digit + (digit === 'Thumb' ? 3 : 4) + suffix + '_end');
}

function localPoint(object, body, inverse) {
  return object.getWorldPosition(new THREE.Vector3()).sub(body.position).applyQuaternion(inverse);
}

// The caipirinha tumbler is a short, wide, transparent vessel. A wrap that
// reaches past the wall reads as a top grab through the glass, so measure the
// real wall: no fingertip may sit inside the inner radius, either in the
// opening above the rim or in the body below it.
function glassCheck(surface, poses, handScenes, body) {
  const bounds = surface.bounds;
  const center = bounds.getCenter(new THREE.Vector3());
  const samples = [];
  for (let y = bounds.min.y; y <= bounds.max.y + 1e-6; y += .002) {
    let inner = null;
    let outer = null;
    for (const direction of [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]]) {
      const vector = new THREE.Vector3(...direction);
      const origin = new THREE.Vector3(center.x, y, center.z);
      const insideHit = surface.hit(origin, vector);
      const outsideHit = surface.hit(origin.clone().addScaledVector(vector, 0.4), vector.clone().negate());
      const innerRadius = insideHit ? Math.hypot(insideHit.x - center.x, insideHit.z - center.z) : null;
      const outerRadius = outsideHit ? Math.hypot(outsideHit.x - center.x, outsideHit.z - center.z) : null;
      if (innerRadius !== null && innerRadius > .004 && (inner === null || innerRadius > inner)) inner = innerRadius;
      if (outerRadius !== null && outerRadius > .004 && (outer === null || outerRadius > outer)) outer = outerRadius;
    }
    if (outer !== null) samples.push({ y, inner, outer });
  }
  const outerSorted = samples.map(sample => sample.outer).sort((a, b) => a - b);
  const medianOuter = outerSorted[Math.floor(outerSorted.length / 2)] ?? .04;
  // Ignore the straw, lime and liquid spikes; keep the near-constant outer wall.
  const wall = samples.filter(sample => sample.outer > medianOuter * .9 && sample.outer < medianOuter * 1.1);
  const rimY = wall.length ? Math.max(...wall.map(sample => sample.y)) : bounds.max.y;
  const nearRim = wall.filter(sample => sample.y > rimY - .02 &&
    sample.inner !== null && sample.inner > sample.outer * .7 && sample.outer - sample.inner > .0015);
  const innerSorted = nearRim.map(sample => sample.inner).sort((a, b) => a - b);
  // The inner wall is the largest inside hit near the rim; liquid, lime and
  // straw produce smaller radii and must not shrink the opening.
  const openingRadius = innerSorted.length
    ? innerSorted[innerSorted.length - 1]
    : (medianOuter - .002);
  const inverse = body.quaternion.clone().invert();
  const offenders = [];
  let worstClearance = Infinity;
  for (const { side } of poses) {
    for (const digit of TIP_BONES) {
      const bone = tipWorld(handScenes, side, digit);
      if (!bone) continue;
      const point = localPoint(bone, body, inverse);
      const radius = Math.hypot(point.x - center.x, point.z - center.z);
      const inBody = point.y > bounds.min.y + .001;
      const inside = inBody && radius < openingRadius;
      const inOpening = radius < openingRadius && point.y > rimY - .002;
      if (inBody) worstClearance = Math.min(worstClearance, radius - openingRadius);
      if (inside || inOpening)
        offenders.push({ side, digit, radius, y: point.y, inOpening });
    }
  }
  const pass = offenders.length === 0;
  return {
    kind: 'water-glass',
    pass,
    openingRadius,
    rimY,
    bottomY: bounds.min.y,
    worstClearance: Number.isFinite(worstClearance) ? worstClearance : null,
    offenders,
    detail: pass
      ? `opening Ø${(openingRadius * 2000).toFixed(0)} mm above +${(rimY * 1000).toFixed(0)} mm, tips stay ${(worstClearance * 1000).toFixed(0)} mm outside`
      : `${offenders.length} tip(s) inside the glass wall: ` +
        offenders.map(hit => `${hit.side[0].toUpperCase()} ${hit.digit} r${(hit.radius * 1000).toFixed(0)} mm`)
          .join(', ')
  };
}

// A closed menu is an edge pinch: thumb pad on the top cover near the edge,
// at least two fingertips under the bottom cover, palm outside the footprint.
function menuCheck(surface, poses, handScenes, body) {
  const bounds = surface.bounds;
  const center = bounds.getCenter(new THREE.Vector3());
  const halfX = (bounds.max.x - bounds.min.x) / 2;
  const halfZ = (bounds.max.z - bounds.min.z) / 2;
  const inverse = body.quaternion.clone().invert();
  const results = [];
  for (const { side } of poses) {
    const suffix = side[0].toUpperCase();
    const thumbBone = tipWorld(handScenes, side, 'Thumb');
    const thumb = thumbBone ? localPoint(thumbBone, body, inverse) : null;
    let under = 0;
    const underTips = [];
    for (const digit of ['Index', 'Middle', 'Ring', 'Pinky']) {
      const bone = tipWorld(handScenes, side, digit);
      if (!bone) continue;
      const point = localPoint(bone, body, inverse);
      if (point.y < bounds.min.y - .0005) { under++; underTips.push(digit); }
    }
    const wrist = handScenes[side].getObjectByName('Wrist' + suffix);
    const knuckles = ['Index', 'Middle', 'Ring', 'Pinky']
      .map(digit => handScenes[side].getObjectByName(digit + '2' + suffix))
      .filter(Boolean);
    let palm = null;
    if (wrist && knuckles.length) {
      const knuckleMean = knuckles.reduce((sum, bone) =>
        sum.add(bone.getWorldPosition(new THREE.Vector3())), new THREE.Vector3()).divideScalar(knuckles.length);
      const palmWorld = wrist.getWorldPosition(new THREE.Vector3()).add(knuckleMean).multiplyScalar(.5);
      palm = palmWorld.sub(body.position).applyQuaternion(inverse);
    }
    const outside = palm
      ? Math.abs(palm.x - center.x) > halfX + .001 || Math.abs(palm.z - center.z) > halfZ + .001
      : false;
    const thumbAbove = thumb ? thumb.y > bounds.max.y + .0005 : false;
    const nearEdge = thumb
      ? Math.abs(thumb.x - center.x) <= halfX + .006 && Math.abs(thumb.z - center.z) <= halfZ + .006
      : false;
    results.push({ side, thumbAbove, thumbY: thumb?.y ?? null, under, underTips, palmOutside: outside,
      palm: palm ? { x: palm.x, z: palm.z } : null, nearEdge });
  }
  const pass = results.every(result => result.thumbAbove && result.under >= 2 && result.palmOutside && result.nearEdge);
  const first = results[0];
  return {
    kind: 'menu',
    pass,
    topY: bounds.max.y,
    bottomY: bounds.min.y,
    results,
    detail: pass
      ? `thumb ${(first.thumbY * 1000 - bounds.max.y * 1000).toFixed(0)} mm above cover, ${first.under} tips under, palm outside`
      : results.map(result => `${result.side[0].toUpperCase()}: thumb ${result.thumbAbove ? 'above' : 'not above'}, ` +
        `${result.under} under, palm ${result.palmOutside ? 'outside' : 'inside'}`).join('; ')
  };
}

function propCheck(def, surface, poses, handScenes, body) {
  if (def.id === 'water-glass') return glassCheck(surface, poses, handScenes, body);
  if (def.id === 'menu') return menuCheck(surface, poses, handScenes, body);
  return null;
}

export async function captureVenue({ venue, label, props }) {
  const studio = new THREE.Scene();
  studio.background = new THREE.Color(0x2b2730);
  studio.add(new THREE.HemisphereLight(0xffead5, 0x746682, 2.4));
  const lamp = new THREE.DirectionalLight(0xffe4c7, 2.4);
  lamp.position.set(1.6, 3, 1.2);
  studio.add(lamp);
  const fill = new THREE.DirectionalLight(0xb9c7ff, .8);
  fill.position.set(-2, 1.2, -1.4);
  studio.add(fill);

  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const hands = {};
  const handScenes = {};
  for (const [side, suffix] of [['left', 'L'], ['right', 'R']]) {
    const { scene } = await loader.loadAsync('/assets/hand/' + side + '.glb');
    scene.updateMatrixWorld(true);
    scene.traverse(node => {
      if (!node.isSkinnedMesh) return;
      node.material = node.material.clone();
      node.material.color.set(PLAYER_HAND_COLOR);
      node.material.metalness = 0;
      node.material.roughness = .72;
    });
    studio.add(scene);
    handScenes[side] = scene;
    const hand = createStandaloneHand(THREE, scene, suffix);
    if (!hand) throw new Error('no ' + side + ' hand rig');
    hands[side] = hand;
  }

  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(768, 768);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const stage = window.__wde?.date?.active();
  if (!stage) throw new Error('No active venue — open the page with ?venue=' + venue);
  const shots = [];
  const problems = [];

  function addProp(id) {
    const source = stage.group.getObjectByName(id);
    if (!source) throw new Error('Prop not found in the venue graph: ' + id);
    source.updateWorldMatrix(true, true);
    const model = source.clone(true);
    model.matrixAutoUpdate = false;
    model.matrix.copy(source.matrixWorld);
    studio.add(model);
    model.updateMatrixWorld(true);
    return model;
  }

  for (const def of props) {
    const model = addProp(def.id);
    const bounds = new THREE.Box3().setFromObject(model);
    const rig = def.chair ? stage.chairRigs?.get(def.id) : null;
    const sourceBody = rig?.body;
    // The chair keeps its real compound collider (seat, back and legs); the
    // table props use the same single box collider the game gives them.
    const body = sourceBody ? {
      position: new THREE.Vector3().copy(sourceBody.position),
      quaternion: new THREE.Quaternion().copy(sourceBody.quaternion),
      shapes: sourceBody.shapes,
      shapeOffsets: sourceBody.shapeOffsets,
      shapeOrientations: sourceBody.shapeOrientations
    } : (() => {
      const half = new THREE.Vector3(...def.size).multiplyScalar(.5);
      return {
        position: model.getWorldPosition(new THREE.Vector3()),
        quaternion: model.getWorldQuaternion(new THREE.Quaternion()),
        half,
        shapes: [new Box(new Vec3(half.x, half.y, half.z))],
        shapeOffsets: [new Vec3(0, 0, 0)],
        shapeOrientations: [new THREE.Quaternion()]
      };
    })();
    const surface = venueGripSurface(THREE, model, body);
    if (!surface) throw new Error('No visible mesh for ' + def.id);
    const zones = seatVenueGripZones(THREE, def.chair ? chairZones(body) : zonesFor(def), surface);
    if (!zones?.length) throw new Error('No grip zones for ' + def.id);

    body.venueGripSurface = surface;
    const poses = [];
    const directions = def.twoHanded
      ? ['right', 'left'].map(side => [side, new THREE.Vector3(side === 'right' ? 1 : -1,
        APPROACH[def.approach ?? 'side'].y, APPROACH[def.approach ?? 'side'].z)])
      : [['right', APPROACH[def.approach ?? 'side']]];
    for (const [side, rawDirection] of directions) {
      const handleZone = zones.find(zone => zone.finger_pose === 'handle_hook');
      const direction = handleZone ? new THREE.Vector3(...handleZone.local_normal).applyQuaternion(body.quaternion) : def.chair
        ? new THREE.Vector3(side === 'right' ? 1 : -1, 0, 0).applyQuaternion(body.quaternion).normalize()
        : rawDirection.clone().normalize();
      const chairZone = def.chair ? zones[side === 'right' ? 1 : 0] : null;
      const topZone = def.approach === 'top' && zones.find(zone => zone.zone_id === def.id + '-top');
      const preferredZone = chairZone ?? handleZone ?? (topZone || null);
      const inverse = body.quaternion.clone().invert();
      const localDirection = direction.clone().applyQuaternion(inverse);
      const center = surface.bounds.getCenter(new THREE.Vector3());
      const origin = center.clone().addScaledVector(localDirection, surface.bounds.getSize(new THREE.Vector3()).length());
      const hit = surface.hit(origin, localDirection.negate());
      const contact = preferredZone
        ? new THREE.Vector3(...preferredZone.local_position_m).applyQuaternion(body.quaternion)
          .add(body.position).addScaledVector(direction, .002)
        : (hit ?? center).applyQuaternion(body.quaternion).add(body.position);
      const from = contact.clone().addScaledVector(direction, .04);
      const basis = handBasis(direction, side);
      const pose = authoredGrip(THREE, body, zones, contact, from, basis, side);
      if (!pose) throw new Error('No grip zone matched ' + def.id + ' (' + side + ')');
      // authoredGrip returns the wrist in the prop's local frame; the game
      // applies the body transform in heldGripPose before drawing the hand.
      poses.push({ side, pose: {
        ...pose,
        ...heldGripPose(THREE, body, pose, { position: body.position }, Infinity)
      } });
    }
    for (const { side, pose } of poses)
      hands[side].update({ ...pose, preset: pose.profile, heldBody: body }, true);
    studio.updateMatrixWorld(true);

    const frameBounds = bounds.clone();
    for (const { side } of poses) {
      // SkinnedMesh bounding boxes are in bind pose, so they do not follow the
      // posed wrist. Frame from the real joint positions instead.
      handScenes[side].traverse(node => {
        if (!(node.isBone || /_end$/i.test(node.name))) return;
        if (!/^(Wrist|Thumb|Index|Middle|Ring|Pinky)/.test(node.name)) return;
        frameBounds.expandByPoint(node.getWorldPosition(new THREE.Vector3()));
      });
    }
    if (!frameBounds.isEmpty()) frameBounds.expandByScalar(.045);
    const target = frameBounds.getCenter(new THREE.Vector3());
    const size = frameBounds.getSize(new THREE.Vector3()).length();
    const camera = new THREE.PerspectiveCamera(38, 1, .005, 25);

    const metrics = tipGaps(handScenes, poses, surface, body);
    const check = propCheck(def, surface, poses, handScenes, body);
    if (check) {
      metrics.propCheck = check;
      if (!check.pass) metrics.pass = false;
    }
    for (const view of VIEWS) {
      const distance = Math.max(size * 1.55, .34);
      camera.position.copy(target).addScaledVector(view.direction, distance);
      camera.lookAt(target);
      camera.updateMatrixWorld(true);
      renderer.render(studio, camera);
      const png = renderer.domElement.toDataURL('image/png').split(',')[1];
      shots.push({
        venue, venueLabel: label, prop: def.id, propLabel: def.label,
        angle: view.id, hands: poses.map(pose => pose.side),
        zones: poses.map(pose => pose.pose.zone),
        png,
        metrics
      });
    }

    for (const { side } of poses) hands[side].update(null, false);
    studio.remove(model);
  }

  renderer.dispose();
  return { venue, label, shots, problems };
}
