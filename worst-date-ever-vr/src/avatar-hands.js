import { HAND_JOINTS } from './hand-pose.mjs';
import { Box, Vec3 } from 'cannon-es';
import { fitFinger } from './interaction/finger-fit.mjs';
import { clearPhalanx, closePhalanx, contactSurface, fitThumb, oppositionDirection, segmentClearance, thumbContact } from './interaction/finger-contact.mjs';
import { conformJoint, flexionAngle, gripSurface, palmSign, gripCurls, phoneFingerCurl, phoneHandScale, phoneHold, phoneThumbDirections, fitOpposingThumb, wrapBarFinger } from './grip-pose.mjs';

const pointingCurls = [.31, 0, .77, .83, .89];
const THUMB_STATIONS = Object.freeze([0, .02, -.02, .04, -.04]);
const THUMB_THETAS = Object.freeze([0, .45, .9, 1.35, 1.8, 2.3, 2.8]);
const THUMB_AZIMUTHS = Object.freeze(Array.from({ length: 10 }, (_, i) => i * Math.PI * 2 / 10));
const THUMB_DIRECTION_SPECS = (() => {
  const specs = [];
  for (const theta of THUMB_THETAS) {
    const cosTheta = Math.cos(theta), sinTheta = Math.sin(theta);
    for (const azimuth of theta === 0 ? [0] : THUMB_AZIMUTHS) {
      specs.push({ cost: theta * .4, cosTheta, sinTheta,
        cosAz: Math.cos(azimuth), sinAz: Math.sin(azimuth) });
    }
  }
  return Object.freeze(specs);
})();
// Cumulative flexion from the extended thumb, at the metacarpal, proximal
// phalanx and distal phalanx respectively.
const THUMB_FLEX = [.25, .72, 1.42];

const digits = [
  ['Thumb', [1, 2, 3, 4]],
  ['Index', [5, 6, 7, 8, 9]],
  ['Middle', [10, 11, 12, 13, 14]],
  ['Ring', [15, 16, 17, 18, 19]],
  ['Pinky', [20, 21, 22, 23, 24]]
];

export function handBasis(THREE, wrist, index, little) {
  const x = index.clone().sub(little).normalize();
  const z = wrist.clone().sub(index.clone().lerp(little, .5));
  z.addScaledVector(x, -z.dot(x)).normalize();
  const y = z.clone().cross(x).normalize();
  if (y.lengthSq() < .5) return null;
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
}

export function trackedHandBasis(THREE, hand) {
  const index = new THREE.Vector3().setFromMatrixPosition(hand.worldMatrices[6]);
  const pinky = new THREE.Vector3().setFromMatrixPosition(hand.worldMatrices[21]);
  if (index.distanceToSquared(pinky) > .0004) {
    const basis = handBasis(THREE, hand.wristPosition, index, pinky);
    if (basis) return basis;
  }
  // The XR wrist pose still provides a palm frame when knuckle positions bunch up.
  if (!hand.wristWorld) return null;
  const basis = new THREE.Quaternion().setFromRotationMatrix(
    new THREE.Matrix4().extractRotation(hand.wristWorld));
  if (hand.name === 'right') basis.multiply(new THREE.Quaternion(0, 0, 1, 0));
  return basis;
}

function belongsToHand(bone, wrist) {
  for (let current = bone; current; current = current.parent) if (current === wrist) return true;
  return false;
}

export function handTriangles(geometry, bones, wrist) {
  const skinIndex = geometry.getAttribute('skinIndex');
  const weight = geometry.getAttribute('skinWeight');
  if (!skinIndex || !weight) return [];
  const isHand = new Set(bones.flatMap((bone, index) => belongsToHand(bone, wrist) ? [index] : []));
  const strong = new Uint8Array(skinIndex.count);
  for (let vertex = 0; vertex < skinIndex.count; vertex++) {
    let influence = 0;
    for (let slot = 0; slot < 4; slot++)
      if (isHand.has(skinIndex.getComponent(vertex, slot))) influence += weight.getComponent(vertex, slot);
    strong[vertex] = influence >= .48;
  }
  const index = geometry.index;
  const triangles = [];
  const vertexAt = i => index ? index.getX(i) : i;
  for (let i = 0; i < (index?.count ?? skinIndex.count); i += 3) {
    const a = vertexAt(i), b = vertexAt(i + 1), c = vertexAt(i + 2);
    // A vertex bound to the forearm stretches across the wrist when isolated.
    if (strong[a] && strong[b] && strong[c]) triangles.push(a, b, c);
  }
  return triangles;
}

function closeWristCut(THREE, source, geometry, triangles, wrist) {
  const positions = geometry.getAttribute('position').clone();
  const point = vertex => new THREE.Vector3().fromBufferAttribute(positions, vertex);
  // The GLB can duplicate vertices along UV seams. Count edges by position so
  // a seam inside the hand is never mistaken for the cut around the wrist.
  const vertices = new Map(), edges = new Map();
  const keyOf = vertex => point(vertex).toArray().map(value => Math.round(value * 1e5)).join('/');
  for (let i = 0; i < triangles.length; i += 3) {
    for (let j = 0; j < 3; j++) {
      const a = triangles[i + j], b = triangles[i + (j + 1) % 3];
      const from = keyOf(a), to = keyOf(b);
      if (!vertices.has(from)) vertices.set(from, new Set());
      vertices.get(from).add(a);
      const key = from < to ? from + ':' + to : to + ':' + from;
      edges.set(key, edges.has(key) ? null : [to, from]);
    }
  }
  const boundary = [...edges.values()].filter(Boolean);
  const next = new Map(boundary);
  if (boundary.length < 4 || next.size !== boundary.length) return;
  const start = boundary[0][0], loop = [start];
  while (next.has(loop.at(-1)) && !loop.includes(next.get(loop.at(-1))))
    loop.push(next.get(loop.at(-1)));
  if (loop.length !== boundary.length || next.get(loop.at(-1)) !== start) return;
  const rim = loop.map(key => [...vertices.get(key)][0]);
  const center = rim.reduce((sum, vertex) => sum.add(point(vertex)), new THREE.Vector3()).divideScalar(rim.length);
  const back = new THREE.Vector3();
  let extent = 0;
  for (let i = 0; i < rim.length; i++) {
    const a = point(rim[i]).sub(center), b = point(rim[(i + 1) % rim.length]).sub(center);
    extent = Math.max(extent, a.lengthSq());
    back.add(a.cross(b));
  }
  // Character GLBs store the skin in centimetre-scale units under a scaled
  // parent, so the cut's area must be judged relative to its own size.
  if (!extent || back.length() < extent * 1e-3) return;
  back.normalize();
  const plane = center.dot(back);
  const right = point(rim[0]).sub(point(rim[1])).projectOnPlane(back).normalize();
  if (right.lengthSq() < .5) return;
  const up = back.clone().cross(right);
  const outline = rim.map(vertex => {
    const at = point(vertex);
    return new THREE.Vector2(at.dot(right), at.dot(up));
  });
  const cap = THREE.ShapeUtils.triangulateShape(outline, []);
  if (cap.length !== rim.length - 2) return;
  const wristIndex = source.skeleton.bones.indexOf(wrist);
  for (const key of loop) {
    for (const vertex of vertices.get(key)) {
      const at = point(vertex);
      at.addScaledVector(back, plane - at.dot(back));
      positions.setXYZ(vertex, at.x, at.y, at.z);
      geometry.getAttribute('skinIndex').setXYZW(vertex, wristIndex, 0, 0, 0);
      geometry.getAttribute('skinWeight').setXYZW(vertex, 1, 0, 0, 0);
    }
  }
  for (const [a, b, c] of cap) {
    const ab = point(rim[b]).sub(point(rim[a])), ac = point(rim[c]).sub(point(rim[a]));
    if (ab.cross(ac).dot(back) >= 0) triangles.push(rim[a], rim[b], rim[c]);
    else triangles.push(rim[a], rim[c], rim[b]);
  }
  geometry.setAttribute('position', positions);
}

export function createAvatarHand(THREE, model, named, side, wrist) {
  if (!wrist || !named('Index2', side) || !named('Pinky2', side)) return null;
  const sourceMeshes = [];
  model.traverse(mesh => { if (mesh.isSkinnedMesh) sourceMeshes.push(mesh); });
  const meshes = [];
  for (const source of sourceMeshes) {
    const triangles = handTriangles(source.geometry, source.skeleton.bones, wrist);
    if (!triangles.length) continue;
    const geometry = new THREE.BufferGeometry();
    for (const [name, attribute] of Object.entries(source.geometry.attributes)) geometry.setAttribute(name, attribute);
    const indices = geometry.getAttribute('skinIndex').clone();
    const weights = geometry.getAttribute('skinWeight').clone();
    const handBones = source.skeleton.bones.map(bone => belongsToHand(bone, wrist));
    for (const vertex of new Set(triangles)) {
      let total = 0;
      for (let slot = 0; slot < 4; slot++) {
        if (!handBones[indices.getComponent(vertex, slot)]) weights.setComponent(vertex, slot, 0);
        total += weights.getComponent(vertex, slot);
      }
      for (let slot = 0; slot < 4; slot++)
        weights.setComponent(vertex, slot, weights.getComponent(vertex, slot) / total);
    }
    geometry.setAttribute('skinIndex', indices);
    geometry.setAttribute('skinWeight', weights);
    closeWristCut(THREE, source, geometry, triangles, wrist);
    geometry.setIndex(triangles);
    const mesh = new THREE.SkinnedMesh(geometry, source.material);
    mesh.name = 'First-person hand ' + side;
    mesh.position.copy(source.position);
    mesh.quaternion.copy(source.quaternion);
    mesh.scale.copy(source.scale);
    mesh.bindMode = source.bindMode;
    mesh.bind(source.skeleton, source.bindMatrix);
    mesh.frustumCulled = false;
    mesh.visible = false;
    source.parent.add(mesh);
    meshes.push(mesh);
  }
  return poseHand(THREE, meshes, named, side, wrist);
}

export function createStandaloneHand(THREE, model, side) {
  const joint = HAND_JOINTS.map(name => model.getObjectByName(name));
  const wrist = joint[0];
  const meshes = [];
  model.traverse(mesh => {
    if (!mesh.isSkinnedMesh) return;
    mesh.name = 'First-person hand ' + side;
    mesh.frustumCulled = false;
    mesh.visible = false;
    meshes.push(mesh);
  });
  if (joint.some(bone => !bone) || !meshes.length) throw new Error('Incomplete hand rig: ' + side);

  // The WebXR asset uses sibling joints for direct tracking. Preserve each
  // joint's bind transform while building chains for procedural flexion.
  const named = new Map();
  wrist.name = 'Wrist' + side;
  for (const [digit, indices] of digits) {
    let parent = wrist;
    for (const [i, index] of indices.entries()) {
      const bone = joint[index];
      parent.attach(bone);
      const tip = i === indices.length - 1;
      bone.name = digit + (tip ? i : i + 1) + side + (tip ? '_end' : '');
      named.set(digit + (i + 1), bone);
      parent = bone;
    }
  }
  return poseHand(THREE, meshes, name => named.get(name), side, wrist);
}

function poseHand(THREE, meshes, named, side, wrist) {
  const index = named('Index2', side), little = named('Pinky2', side);
  if (!index || !little) return null;
  const getPosition = bone => bone.getWorldPosition(new THREE.Vector3());
  const rest = handBasis(THREE, getPosition(wrist), getPosition(index), getPosition(little));
  if (!rest) return null;
  const offset = rest.clone().invert().multiply(wrist.getWorldQuaternion(new THREE.Quaternion()));
  const fingers = digits.flatMap(([name, joints], finger) => joints.slice(0, -1).flatMap((joint, i) => {
    const bone = named(name + (i + 1), side);
    // glTF end markers are ordinary Object3Ds when they carry no skin weights.
    const next = named(name + (i + 2), side) ??
      bone?.children.find(child => child.isBone || /_end$/i.test(child.name));
    return bone && next ? [{ bone, next, joint, end: joints[i + 1], finger, i,
      restRotation: bone.quaternion.clone() }] : [];
  }));
  const railSegments = digits.slice(1).map((_, index) =>
    fingers.filter(segment => segment.finger === index + 1 && segment.i > 0));
  const tip = fingers.findLast(segment => segment.finger === 1)?.next;
  const pointAxis = tip ? getPosition(tip).sub(getPosition(index)).normalize().applyQuaternion(rest.clone().invert())
    : new THREE.Vector3(0, 0, -1);
  // The extended index tip in the hand basis, per unit of hand scale. The
  // pointing pose keeps the index chain at rest, so this is where the drawn
  // fingertip is whenever the hand points.
  const restScale = wrist.getWorldScale(new THREE.Vector3()).x || 1;
  const pointTip = tip ? getPosition(tip).sub(getPosition(wrist)).applyQuaternion(rest.clone().invert())
    .divideScalar(restScale) : null;
  const scaleProbe = new THREE.Vector3();
  const handScale = () => wrist.getWorldScale(scaleProbe).x / restScale;
  const phoneSolutions = new Map();
  const joints = [...new Set([wrist, ...fingers.flatMap(segment => [segment.bone, segment.next])])];
  const saved = joints.map(bone => ({ bone, position: new THREE.Vector3(), rotation: new THREE.Quaternion() }));
  const trackedJoints = joints.filter(bone => bone !== wrist);
  let posed = false;
  let trackedBasis;

  function reset() {
    if (!posed) return;
    for (const { bone, position, rotation } of saved) {
      bone.position.copy(position);
      bone.quaternion.copy(rotation);
    }
    posed = false;
  }

  const parentWorldRotation = new THREE.Quaternion();
  const currentWorldRotation = new THREE.Quaternion();
  function rotateTo(bone, worldRotation) {
    bone.parent.getWorldQuaternion(parentWorldRotation);
    bone.quaternion.copy(parentWorldRotation.invert().multiply(worldRotation));
    // World matrices are refreshed lazily by getPosition/getWorldQuaternion
    // (which update parents) instead of rebuilding the whole subtree here.
  }
  const contactRotations = fingers.map(() => new THREE.Quaternion());
  const contactPosition = new THREE.Vector3();
  const contactOrientation = new THREE.Quaternion();
  const contactWristRotation = new THREE.Quaternion();
  const contactInverse = new THREE.Quaternion();
  const mappedRotation = new THREE.Quaternion();
  // In the hand basis, +X is radial and -Z points toward the knuckles.
  // The thumb bends from that diagonal toward the palm and the other digits.
  const thumbExtension = new THREE.Vector3(.72, -.22 * palmSign(side), -.76).normalize();
  const thumbOpposition = new THREE.Vector3(-.25, palmSign(side), -.38);
  const thumbLiftAxis = new THREE.Vector3(-palmSign(side), 0, 0);
  const thumbFlexionAxis = new THREE.Vector3().crossVectors(thumbExtension, thumbOpposition).normalize();
  const thumbDirection = new THREE.Vector3();
  let solvedGrip, contactLift = 0;
  const adaptiveGrips = new WeakMap();
  // Re-fit the digits only when the prop visibly settles in the hand. A held
  // prop is driven by the physics body, so it trails the tracked wrist by
  // sub-millimetre/degree jitter every frame; re-running the fit solver for
  // that noise cost more than the whole frame on Quest.
  const ADAPTIVE_GRIP_POSITION_EPSILON_SQ = .040 ** 2;
  const ADAPTIVE_GRIP_ROTATION_EPSILON = .35;
  const ADAPTIVE_GRIP_LARGE_POSITION_SQ = .45 ** 2;
  const ADAPTIVE_GRIP_LARGE_ROTATION = .9;
  let lastHeldProxy = null;
  const ADAPTIVE_REFIT_COOLDOWN = .5;   // seconds between fits of one grip
  const solvedObstacleRotation = new THREE.Quaternion(), obstacleRotation = new THREE.Quaternion();
  // Reused across grip fits so the thumb candidate search does not allocate.
  const thumbDirections = THUMB_DIRECTION_SPECS.map(() => new THREE.Vector3());
  const thumbCandidates = [], thumbCandidatePool = [];

  function placeContactWrist(pose, lift) {
    contactPosition.set(0, -palmSign(side) * lift, 0).applyQuaternion(pose.orientation).add(pose.position);
    wrist.position.copy(wrist.parent.worldToLocal(contactPosition));
    contactWristRotation.copy(pose.orientation).multiply(offset);
    wrist.quaternion.copy(contactInverse.copy(wrist.parent.getWorldQuaternion(contactOrientation)).invert()
      .multiply(contactWristRotation));
  }

  // Cheap always-on counters read by the perf probe (tools/game-qa/fixes/perf-hand-grab.mjs).
  const stats = globalThis.__wdeHandStats ??= { solves: 0, solveMs: 0, updates: 0, updateMs: 0 };

  function solveContact(pose, basis) {
    const started = performance.now();
    try { solveContactNow(pose, basis); } finally { stats.solves++; stats.solveMs += performance.now() - started; }
  }

  function solveContactNow(pose, basis) {
    const { heldBody, contactGrip } = pose;
    const proxy = pose.heldProxy;
    const shapePose = new THREE.Quaternion().copy(heldBody.quaternion);
    const featurePose = proxy?.quaternion ? new THREE.Quaternion().copy(proxy.quaternion) : shapePose;
    const featurePos = proxy?.position ? new THREE.Vector3().copy(proxy.position) : new THREE.Vector3().copy(heldBody.position);
    const center = proxy?.primary?.center
      ? new THREE.Vector3().copy(proxy.primary.center).applyQuaternion(featurePose).add(featurePos)
      : contactGrip.center.clone().applyQuaternion(shapePose).add(heldBody.position);
    const axis = contactGrip.axis.clone().applyQuaternion(featurePose);
    const outward = new THREE.Vector3(0, -palmSign(side), 0).applyQuaternion(basis);
    const flexion = new THREE.Vector3(palmSign(side), 0, 0).applyQuaternion(basis);
    // A handle's physics hull can include its mounting feet and cover the
    // empty space behind the bar. The articulated hand uses the bar itself.
    const gripBody = contactGrip.barHalfExtents ? {
      position: heldBody.position,
      quaternion: heldBody.quaternion,
      shapes: [new Box(new Vec3(...contactGrip.barHalfExtents))],
      shapeOffsets: [contactGrip.center],
      shapeOrientations: [new THREE.Quaternion()]
    } : heldBody;
    const proxySurface = pose.heldProxy?.surface;
    // Grasp proxies expose their visual box as a single OBB: the fingertip
    // surface probes can then use the analytic OBB ray exit instead of a
    // bisection plus finite-difference normal on every thumb candidate.
    const proxyObb = proxy?.primary?.half && proxySurface === proxy.surface
      ? { position: proxy.position, quaternion: proxy.quaternion, inverse: new THREE.Quaternion().copy(proxy.quaternion).invert(),
        center: proxy.primary.center, half: proxy.primary.half } : null;
    const obbLocal = new THREE.Vector3(), obbDirection = new THREE.Vector3(), obbNormal = new THREE.Vector3();
    function obbContact(base, direction, target, pad) {
      obbLocal.copy(base).sub(proxyObb.position).applyQuaternion(proxyObb.inverse).sub(proxyObb.center);
      obbDirection.copy(direction).applyQuaternion(proxyObb.inverse);
      let t = Infinity, axis = -1, faceSign = 0;
      for (let i = 0; i < 3; i++) {
        const d = i === 0 ? obbDirection.x : i === 1 ? obbDirection.y : obbDirection.z;
        if (Math.abs(d) < 1e-9) continue;
        const halfAxis = i === 0 ? proxyObb.half.x : i === 1 ? proxyObb.half.y : proxyObb.half.z;
        const localAxis = i === 0 ? obbLocal.x : i === 1 ? obbLocal.y : obbLocal.z;
        const face = d > 0 ? halfAxis : -halfAxis;
        const distance = (face - localAxis) / d;
        if (distance >= 0 && distance < t) { t = distance; axis = i; faceSign = d > 0 ? 1 : -1; }
      }
      if (axis < 0 || !Number.isFinite(t)) return false;
      target.copy(base).addScaledVector(direction, t);
      obbNormal.set(0, 0, 0);
      if (axis === 0) obbNormal.x = faceSign;
      else if (axis === 1) obbNormal.y = faceSign;
      else obbNormal.z = faceSign;
      obbNormal.applyQuaternion(proxyObb.quaternion);
      target.addScaledVector(obbNormal, pad);
      return true;
    }
    const meshSurface = heldBody.venueGripSurface;
    const localPoint = new THREE.Vector3();
    const inverseShape = shapePose.clone().invert();
    const bodySurface = meshSurface
      ? point => meshSurface.signedDistance(localPoint.copy(point).sub(heldBody.position).applyQuaternion(inverseShape))
      : contactSurface(THREE, [gripBody, ...(contactGrip.obstacles ?? [])]);
    const surface = proxySurface ? point => Math.min(proxySurface(point), bodySurface(point)) : bodySurface;
    const fingerDirection = contactGrip.fingerDirection?.clone().applyQuaternion(shapePose);
    const featureSurface = fingerDirection && (proxySurface ?? (meshSurface ? surface : contactSurface(THREE, [gripBody], center)));
    const clearance = segmentClearance(THREE, surface);
    const result = new THREE.Vector3(), mean = new THREE.Vector3();
    const rotation = new THREE.Quaternion();
    let count = 0;

    function turn(bone, open, desired) {
      rotation.setFromUnitVectors(open.normalize(), desired.normalize())
        .multiply(bone.getWorldQuaternion(currentWorldRotation));
      rotateTo(bone, rotation);
    }

    const wrapped = new Map();
    const axisTrial = new THREE.Vector3(), forward = new THREE.Vector3();
    contactLift = 0;
    const probe = new THREE.Vector3(), gradient = new THREE.Vector3();
    function closestSurface(point, probeSurface = surface) {
      probe.copy(point);
      for (let i = 0; i < 14; i++) {
        const d = probeSurface(probe);
        if (Math.abs(d) < .0008) break;
        const e = .0015;
        const dx = probeSurface(probe.clone().setX(probe.x + e)) - probeSurface(probe.clone().setX(probe.x - e));
        const dy = probeSurface(probe.clone().setY(probe.y + e)) - probeSurface(probe.clone().setY(probe.y - e));
        const dz = probeSurface(probe.clone().setZ(probe.z + e)) - probeSurface(probe.clone().setZ(probe.z - e));
        gradient.set(dx, dy, dz);
        if (gradient.lengthSq() < 1e-12) break;
        gradient.normalize();
        probe.addScaledVector(gradient, -d);
      }
      const d = probeSurface(probe);
      const e = .0015;
      gradient.set(
        probeSurface(probe.clone().setX(probe.x + e)) - probeSurface(probe.clone().setX(probe.x - e)),
        probeSurface(probe.clone().setY(probe.y + e)) - probeSurface(probe.clone().setY(probe.y - e)),
        probeSurface(probe.clone().setZ(probe.z + e)) - probeSurface(probe.clone().setZ(probe.z - e))
      );
      if (gradient.lengthSq() < 1e-12) gradient.copy(outward);
      gradient.normalize();
      return { point: probe.clone(), normal: gradient.clone(), distance: d };
    }
    if (contactGrip.fit) {
      placeContactWrist(pose, 0);
      wrist.updateWorldMatrix(true, true);
      for (const { bone, restRotation } of fingers) bone.quaternion.copy(restRotation);
      wrist.updateWorldMatrix(true, true);
      const seed = contactGrip.seedCurl ?? .30;
      for (const { bone, next, finger, i } of fingers) {
        if (!finger || !i) continue;
        const origin = getPosition(bone), open = getPosition(next).sub(origin).normalize();
        turn(bone, open, open.clone().applyAxisAngle(flexion, seed));
      }
      wrist.updateWorldMatrix(true, true);
      // Restore rest hand before fitting the four fingers.
      for (const { bone, restRotation } of fingers) bone.quaternion.copy(restRotation);
      wrist.updateWorldMatrix(true, true);
      mean.set(0, 0, 0);
      count = 0;
      const handNormal = new THREE.Vector3(0, 1, 0).applyQuaternion(basis).normalize();
      const fingerDir = new THREE.Vector3(0, 0, -1).applyQuaternion(basis).normalize();
      const spreadAxis = new THREE.Vector3(1, 0, 0).applyQuaternion(basis).normalize();
      const pinchLike = contactGrip.pinchLike || ['pinch', 'precision', 'fabric', 'hook', 'rim'].includes(pose.preset);
      const wrapDir = fingerDir.clone().addScaledVector(outward, -.75).normalize();
      const presetCurls = gripCurls[pose.preset] ?? gripCurls.wrap;
      const fitSurface = proxySurface ?? contactSurface(THREE, [gripBody], center);
      const fitIndices = contactGrip.fitFingers;
      for (const [fingerIndex, chain] of railSegments.entries()) {
        if (chain.length !== 3) continue;
        const fingerNumber = fingerIndex + 1;
        const root = getPosition(chain[0].bone);
        const rest = chain.map(({ bone, next }) => getPosition(next).sub(getPosition(bone)));
        const radius = contactGrip.fingerRadius ?? .009;
        const curl = presetCurls[fingerNumber] ?? .65;
        if (fitIndices && !fitIndices.includes(fingerNumber)) {
          for (const { bone, next } of chain) {
            const origin = getPosition(bone);
            const open = getPosition(next).sub(origin);
            turn(bone, open, open.clone().applyAxisAngle(flexion, curl));
          }
          continue;
        }
        const desired = [curl, curl * 2, Math.min(2.6, curl * 3)];
        const offset = THREE.MathUtils.clamp((root.clone().sub(center).dot(spreadAxis)) / .04, -1.2, 1.2);
        const desiredDir = pinchLike
          ? root.clone().sub(center).normalize()
          : wrapDir.clone().addScaledVector(spreadAxis, offset * .72).normalize();
        const best = fitFinger(THREE, { rest, root, flexion, handNormal, center, desiredDir, desired, radius,
          surface, fitSurface });
        if (best) {
          for (const [index, { bone, next }] of chain.entries())
            turn(bone, getPosition(next).sub(getPosition(bone)), best.dirs[index]);
        }
        const tipNow = getPosition(chain[2].next);
        mean.add(tipNow);
        count++;
      }
      mean.multiplyScalar(1 / Math.max(1, count));
    }
    // If the grip is narrow, a distal bone can start inside a face after
    // its parent closes. First allow modest splay, then move the wrist just
    // far enough along the grip's outward normal to clear the blocked digit.
    const lifts = [0, .008, .016, .025, .037, .052];
    if (!contactGrip.fit) for (const lift of lifts) {
      contactLift = lift;
      placeContactWrist(pose, lift);
      for (const { bone, restRotation } of fingers) bone.quaternion.copy(restRotation);
      wrist.updateWorldMatrix(true, true);
      wrapped.clear();
      mean.set(0, 0, 0);
      count = 0;
      let clear = true;
      for (const { bone, next, finger, i } of fingers) {
        if (!finger || !i) continue;
        const origin = getPosition(bone), open = getPosition(next).sub(origin);
        const limit = i === 1 ? 1.35 : 1.55;
        const radius = contactGrip.fingerRadius ?? (i === 1 ? .011 : .009);
        if (i === 1 && fingerDirection) {
          const segments = railSegments[finger - 1].map(({ bone, next }) => getPosition(next).sub(getPosition(bone)));
          const directions = segments.length === 3 && wrapBarFinger(THREE, origin, segments, flexion,
            center, axis, fingerDirection, featureSurface, surface, clearance, radius);
          if (directions) wrapped.set(finger, directions);
        }
        const directions = wrapped.get(finger);
        const straight = forward.copy(open).normalize();
        if (directions) result.copy(directions[i - 1]);
        else for (const splay of [0, -.30, .30, -.55, .55]) {
          axisTrial.copy(flexion).applyAxisAngle(straight, splay);
          if (closePhalanx(THREE, origin, open, axisTrial, limit, clearance, radius, result)) break;
        }
        const minClearance = Math.min(.007, radius);
        if (clearance(origin, result, minClearance) < minClearance) {
          const lastPlacement = lift === lifts.at(-1);
          if (!clearPhalanx(THREE, origin, open, outward, clearance, radius, result)) {
            clear = false;
            if (!lastPlacement) break;
          }
        }
        turn(bone, open, result);
        if (i === 3 && finger < 4) {
          mean.add(getPosition(next));
          count++;
        }
      }
      if (clear) break;
    }
    if (!contactGrip.fit) mean.multiplyScalar(1 / Math.max(1, count));
    const opposite = contactGrip.thumbDirection?.clone().applyQuaternion(featurePose) ??
      oppositionDirection(THREE, center, mean, axis, outward);
    const thumb = fingers.filter(({ finger }) => finger === 0);
    if (thumb.length === 3) {
      const thumbRoot = getPosition(thumb[0].bone);
      const indexBase = fingers.find(({ finger, i }) => finger === 1 && i === 1);
      const station = contactGrip.thumbStation ??
        (indexBase ? THREE.MathUtils.clamp(getPosition(indexBase.bone).sub(center).dot(axis), -.05, .05) : 0);
      const thumbCenter = contactGrip.thumbCenter?.clone().applyQuaternion(shapePose).add(heldBody.position) ?? center;
      const thumbAxis = contactGrip.thumbAxis?.clone().applyQuaternion(shapePose) ?? axis;
      const feature = meshSurface ? surface : contactSurface(THREE, [gripBody], thumbCenter);
      const segments = thumb.map(({ bone, next }) => getPosition(next).sub(getPosition(bone)));
      const thumbRadius = contactGrip.thumbRadius ?? .008;
      let directions;
      if (contactGrip.fit) {
        const total = segments.reduce((sum, segment) => sum + segment.length(), 0);
        const ref = Math.abs(opposite.dot(axis)) < .9 ? axis : new THREE.Vector3(1, 0, 0);
        const u = opposite.clone().cross(ref).normalize();
        const v = opposite.clone().cross(u).normalize();
        const thumbFeature = proxySurface ?? contactSurface(THREE, [gripBody], center);
        thumbCandidates.length = 0;
        const base = new THREE.Vector3(), target = new THREE.Vector3();
        const fastFeature = proxyObb && thumbFeature === proxySurface;
        let candidateCount = 0;
        for (let specIndex = 0; specIndex < THUMB_DIRECTION_SPECS.length; specIndex++) {
          const spec = THUMB_DIRECTION_SPECS[specIndex];
          thumbDirections[specIndex].copy(opposite).multiplyScalar(spec.cosTheta)
            .addScaledVector(u, spec.sinTheta * spec.cosAz)
            .addScaledVector(v, spec.sinTheta * spec.sinAz).normalize();
        }
        for (const stationOffset of THUMB_STATIONS) {
          base.copy(center).addScaledVector(axis, station + stationOffset);
          if (thumbFeature(base) > 0) continue;
          for (let specIndex = 0; specIndex < THUMB_DIRECTION_SPECS.length; specIndex++) {
            const spec = THUMB_DIRECTION_SPECS[specIndex];
            const direction = thumbDirections[specIndex];
            if (fastFeature) {
              if (!obbContact(base, direction, target, thumbRadius + .003)) continue;
            } else {
              let high = .08;
              while (high < 1 && thumbFeature(base.clone().addScaledVector(direction, high)) < 0) high *= 2;
              let low = 0;
              for (let i = 0; i < 18; i++) {
                const mid = (low + high) / 2;
                if (thumbFeature(base.clone().addScaledVector(direction, mid)) > 0) high = mid;
                else low = mid;
              }
              const hit = base.clone().addScaledVector(direction, (low + high) / 2);
              const contact = closestSurface(hit, thumbFeature);
              target.copy(contact.point).addScaledVector(contact.normal, thumbRadius + .003);
            }
            const distance = thumbRoot.distanceTo(target);
            if (distance > total - .001) continue;
            let candidate = thumbCandidatePool[candidateCount];
            if (!candidate) thumbCandidatePool[candidateCount] = candidate = { target: new THREE.Vector3(), score: 0 };
            candidate.target.copy(target);
            candidate.score = spec.cost + Math.abs(stationOffset) * 6 + Math.abs(distance - total * .55) * .05;
            thumbCandidates.push(candidate);
            candidateCount++;
          }
        }
        thumbCandidates.sort((a, b) => a.score - b.score);
        let best = null, bestScore = Infinity;
        let attempts = 0;
        for (const candidate of thumbCandidates) {
          if (++attempts > 28) break;
          const trial = fitThumb(THREE, thumbRoot, segments, candidate.target, clearance, thumbRadius * .62);
          if (trial === segments) continue;
          const tip = thumbRoot.clone();
          for (const direction of trial) tip.add(direction);
          const error = tip.distanceTo(candidate.target);
          const score = error * 60 + candidate.score;
          if (score < bestScore) { bestScore = score; best = trial; }
          if (error < .0025 && candidate.score < 1.6) break;
        }
        directions = best ?? segments;
      } else {
        directions = contactGrip.thumbSearch && fitOpposingThumb(THREE, thumbRoot, segments,
          thumbCenter, thumbAxis, opposite, station, feature, surface, clearance, thumbRadius);
        if (!directions) {
          const target = thumbContact(THREE, thumbCenter, thumbAxis, opposite, station, feature, .011, surface);
          directions = fitThumb(THREE, thumbRoot, segments, target, clearance, .011);
        }
      }
      for (const { bone, next, i } of thumb)
        turn(bone, getPosition(next).sub(getPosition(bone)), directions[i]);
    }
    if (meshSurface) {
      // The first pass closes along each digit's natural curl. On a tapered
      // or curved visual that arc can finish beside the surface. Give the
      // distal pad a reachable target and keep the result only if its whole
      // chain clears the mesh.
      const pad = new THREE.Vector3();
      const fingerChains = [thumb, ...railSegments];
      const pinch = ['precision', 'pinch', 'rim'].includes(pose.preset);
      for (const chain of pinch ? fingerChains.slice(0, 2) : fingerChains) {
        if (chain.length !== 3) continue;
        const tip = getPosition(chain[2].next);
        const gap = meshSurface.signedDistance(
          localPoint.copy(tip).sub(heldBody.position).applyQuaternion(inverseShape), pad);
        if (gap >= -.005 && gap <= .015) continue;
        pad.applyQuaternion(shapePose).add(heldBody.position);
        const root = getPosition(chain[0].bone);
        const segments = chain.map(({ bone, next }) => getPosition(next).sub(getPosition(bone)));
        const directions = fitThumb(THREE, root, segments, pad, clearance, .007);
        const joint = root.clone();
        let clear = true;
        for (const direction of directions) {
          if (clearance(joint, direction, .006) < .006) clear = false;
          joint.add(direction);
        }
        const fittedGap = surface(joint);
        if (!clear || fittedGap < -.005 || Math.abs(fittedGap) >= Math.abs(gap)) continue;
        for (const [index, { bone, next }] of chain.entries())
          turn(bone, getPosition(next).sub(getPosition(bone)), directions[index]);
      }
    }
    for (const [i, { bone }] of fingers.entries()) contactRotations[i].copy(bone.quaternion);
  }

  // A free, non-anchored hand that aims a ray turns about the wrist so the
  // extended index lies along the ray.
  function aimTilt(pose, basis) {
    const tilt = new THREE.Quaternion();
    const aiming = !pose.physical && !pose.anchored && (pose.rayHold || pose.phonePoint) &&
      pose.pointDirection?.lengthSq() > .5 && !pose.preset && !pose.heldBody && !pose.gesture;
    if (aiming) tilt.setFromUnitVectors(pointAxis.clone().applyQuaternion(basis), pose.pointDirection);
    return tilt;
  }

  // The index is extended whenever the hand drives the laser (UI pointing or
  // the phone), unless the grip is squeezed into a fist.
  function pointsIndex(pose) {
    if (pose.heldBody || pose.preset || pose.gesture) return false;
    return Boolean(pose.phonePoint || (pose.pointing || pose.rayHold) && (pose.squeeze ?? 0) < .16);
  }

  // The laser ray of this hand for `pose`: from the extended index fingertip
  // along the finger (knuckle to tip), exactly as update() draws the pointing
  // hand. Hit-testing and the visible beam both use this one ray.
  function pointerRay(pose) {
    if (!pose?.position || !pose.orientation || !pointTip) return null;
    const basis = pose.orientation.clone();
    basis.premultiply(aimTilt(pose, basis));
    return {
      origin: pointTip.clone().multiplyScalar(handScale()).applyQuaternion(basis).add(pose.position),
      direction: pointAxis.clone().applyQuaternion(basis).normalize()
    };
  }

  // Fixed phone hold. The phone frame is derived from the drawn wrist with the
  // authored hold (not from the live phone body), so the solved finger pose
  // depends only on the hand and its scale, and is cached per scale step.
  function phonePose(basis) {
    const scale = phoneHandScale(handScale());
    const cached = phoneSolutions.get(scale);
    if (cached) return cached;
    wrist.updateWorldMatrix(true, false);
    for (const { bone, restRotation } of fingers) bone.quaternion.copy(restRotation);
    wrist.updateWorldMatrix(true, true);
    const hold = phoneHold(THREE, side, scale);
    const frame = basis.clone().multiply(hold.quaternion.clone().invert());
    const inverse = frame.clone().invert();
    const center = getPosition(wrist).sub(hold.position.clone().applyQuaternion(frame));
    const local = point => point.sub(center).applyQuaternion(inverse);
    const flexionAxis = new THREE.Vector3(palmSign(side), 0, 0).applyQuaternion(basis);
    const localAxis = flexionAxis.clone().applyQuaternion(inverse);
    const segmentOf = ({ bone, next }) => getPosition(next).sub(getPosition(bone));
    const rotation = new THREE.Quaternion(), turn = new THREE.Quaternion();
    for (const chain of railSegments) {
      if (chain.length !== 3) continue;
      const angles = phoneFingerCurl(THREE, side, local(getPosition(chain[0].bone)),
        chain.map(segment => segmentOf(segment).applyQuaternion(inverse)), localAxis,
        [.0105, .0095, .0085].map(radius => radius * scale));
      for (const [j, { bone }] of chain.entries()) {
        rotateTo(bone, bone.getWorldQuaternion(rotation).premultiply(turn.setFromAxisAngle(flexionAxis, angles[j])));
      }
    }
    const thumb = fingers.filter(segment => segment.finger === 0);
    if (thumb.length === 3) {
      const directions = phoneThumbDirections(THREE, side, local(getPosition(thumb[0].bone)),
        thumb.map(segment => segmentOf(segment).applyQuaternion(inverse)), .0095 * scale);
      for (const [j, segment] of thumb.entries()) {
        const desired = directions[j].clone().applyQuaternion(frame).normalize();
        rotateTo(segment.bone, turn.setFromUnitVectors(segmentOf(segment).normalize(), desired)
          .multiply(segment.bone.getWorldQuaternion(rotation)));
      }
    }
    const solution = fingers.map(({ bone }) => bone.quaternion.clone());
    phoneSolutions.set(scale, solution);
    return solution;
  }

  function update(pose, visible) {
    const started = performance.now();
    try { return updateNow(pose, visible); } finally { stats.updates++; stats.updateMs += performance.now() - started; }
  }

  function updateNow(pose, visible) {
    reset();
    for (const mesh of meshes) mesh.visible = Boolean(pose && visible);
    const heldProxy = pose?.heldProxy ?? null;
    if (lastHeldProxy && lastHeldProxy !== heldProxy) {
      // A released prop must be fitted fresh on the next grab.
      adaptiveGrips.delete(lastHeldProxy);
      lastHeldProxy = null;
    }
    if (heldProxy) lastHeldProxy = heldProxy;
    if (!pose) { trackedBasis = null; solvedGrip = null; return; }
    for (const { bone, position, rotation } of saved) {
      position.copy(bone.position);
      rotation.copy(bone.quaternion);
    }
    posed = true;
    let activePose = pose;
    if (!pose.contactGrip && pose.heldBody && pose.heldProxy && !pose.tracked) {
      const proxy = pose.heldProxy;
      let cached = adaptiveGrips.get(proxy);
      if (!cached) {
        cached = { entries: {} };
        adaptiveGrips.set(proxy, cached);
      }
      const key = pose.preset === 'pinch' ? 'pinch' : 'wrap';
      const inverse = pose.orientation.clone().invert();
      const relativePosition = new THREE.Vector3().copy(proxy.position).sub(pose.position).applyQuaternion(inverse);
      const relativeRotation = inverse.clone().multiply(proxy.quaternion);
      const previous = cached[key];
      const relativeAngle = previous
        ? 2 * Math.acos(Math.min(1, Math.abs(previous.relativeRotation.dot(relativeRotation))))
        : Infinity;
      const now = performance.now() / 1000;
      // A prop shoved or shaken in the hand keeps sliding past the thresholds;
      // each re-fit is a frame-sized hitch on Quest, so a settled grip is not
      // re-fitted again before the cooldown has passed (the fingers keep the
      // last fit, the wrist keeps following the hand). A genuinely new hold
      // (contact / hand pose jumped far from the last fit) still re-fits now.
      const positionShift = previous ? previous.relativePosition.distanceToSquared(relativePosition) : Infinity;
      const jumped = positionShift > ADAPTIVE_GRIP_LARGE_POSITION_SQ || relativeAngle > ADAPTIVE_GRIP_LARGE_ROTATION;
      const moved = !previous || jumped || (now - previous.solvedAt >= ADAPTIVE_REFIT_COOLDOWN &&
        (positionShift > ADAPTIVE_GRIP_POSITION_EPSILON_SQ || relativeAngle > ADAPTIVE_GRIP_ROTATION_EPSILON));
      let grip;
      if (moved || !previous) {
        grip = { center: new THREE.Vector3(), axis: new THREE.Vector3(0, 1, 0), thumbSearch: true,
          fingerRadius: .009, thumbRadius: .009, fit: true };
        grip.center.copy(proxy.primary?.center ?? proxy.center ?? new THREE.Vector3());
        cached[key] = { grip, relativePosition, relativeRotation, solvedAt: now };
      } else grip = previous.grip;
      activePose = { ...pose, contactGrip: grip };
    }
    if (activePose.contactGrip) {
      const coupled = activePose.contactGrip.movingObstacle;
      if (coupled) obstacleRotation.copy(activePose.heldBody.quaternion).invert().multiply(coupled.quaternion);
      // Refresh when a linked panel moves relative to the gripped feature.
      // Fixed handles and their panels keep the original grab-time solution.
      if (solvedGrip !== activePose.contactGrip || coupled && obstacleRotation.angleTo(solvedObstacleRotation) > .16) {
        solveContact(activePose, activePose.orientation);
        solvedGrip = activePose.contactGrip;
        if (coupled) solvedObstacleRotation.copy(obstacleRotation);
      } else {
        placeContactWrist(activePose, contactLift);
        for (let i = 0; i < fingers.length; i++) fingers[i].bone.quaternion.copy(contactRotations[i]);
        wrist.updateWorldMatrix(true, true);
      }
      return tip?.getWorldPosition(contactPosition);
    }
    solvedGrip = null;
    const native = pose.tracked;
    const correction = pose.trackingCorrection;
    const frameRotation = correction ?
      correction.rotation.clone().multiply(correction.fromRotation.clone().invert()) : null;
    const targets = native?.worldMatrices;
    const joint = i => new THREE.Vector3().setFromMatrixPosition(targets[i]);
    if (native) {
      const candidate = pose.handBasis ?? trackedHandBasis(THREE, native);
      if (candidate) {
        if (!trackedBasis) trackedBasis = candidate.clone();
        else trackedBasis.slerp(candidate, .72);
      }
    } else trackedBasis = null;
    if (native && !trackedBasis && !pose.preset) {
      for (const mesh of meshes) mesh.visible = false;
      return;
    }
    const basis = (native && !pose.preset ? trackedBasis : pose.orientation).clone();
    const rayTilt = aimTilt(pose, basis);
    basis.premultiply(rayTilt);
    const pointing = pointsIndex(pose);
    wrist.position.copy(wrist.parent.worldToLocal(pose.position.clone()));
    rotateTo(wrist, basis.clone().multiply(offset));
    const flexionAxis = new THREE.Vector3(palmSign(side), 0, 0).applyQuaternion(basis);
    // A cloth sheet folds up to the grip instead of acting like the flat collider;
    // conforming finger segments to the collider drags them down through the fold.
    // Adaptive holds conform each finger to the real visual box that was used
    // for the grab; other holds keep the collider surface.
    // The phone uses one fixed, pre-solved hold; nothing is fitted per frame.
    const phoneSolution = pose.preset === 'phone' && pose.heldBody ? phonePose(basis) : null;
    const surface = phoneSolution || pose.heldBody?.userData?.cloth ? null :
      (pose.heldProxy?.surface ?? gripSurface(THREE, pose.heldBody));
    for (const [k, segment] of fingers.entries()) {
      const { bone, next, restRotation, finger, i } = segment;
      if (phoneSolution) {
        bone.quaternion.copy(phoneSolution[k]);
        continue;
      }
      bone.quaternion.copy(restRotation);
      bone.updateWorldMatrix(true, true);
      const origin = getPosition(bone);
      const segmentVector = getPosition(next).sub(origin);
      const along = segmentVector.normalize();
      if (along.lengthSq() < .5) continue;
      const metacarpal = finger !== 0 && i === 0;
      const rotation = bone.getWorldQuaternion(new THREE.Quaternion());
      if (native && pose.preset !== 'phone' && !pose.phonePoint && (!pose.gesture || surface)) {
        // Tracked joints own the finger pose, including while a prop is held.
        // The surface-conform pass below still seats the fingertips on the prop.
        const desired = joint(segment.end).sub(joint(segment.joint)).normalize();
        if (frameRotation) desired.applyQuaternion(frameRotation);
        desired.applyQuaternion(rayTilt);
        if (desired.lengthSq() > .5)
          rotation.premultiply(new THREE.Quaternion().setFromUnitVectors(along, desired));
      } else if (!metacarpal) {
        const trigger = pose.trigger ?? 0;
        const grip = Math.max(pose.squeeze ?? 0, pose.anchored ? .52 : 0);
        // A free controller hand follows the Alyx mapping. Held props, authored
        // presets, the middle-finger gesture and the phone point keep the
        // existing authored/animated curls.
        const mapped = pose.fingerCurls && !pose.heldBody && !pose.preset && !pose.gesture && !pointing;
        // The thumb keeps following the controller (rest, touch, button press)
        // while the index points the laser.
        if (finger === 0 && pose.fingerCurls && (mapped || pointing)) {
          const flexion = pose.fingerCurls[0] + .2 * (1 - (pose.thumbRaise ?? 0));
          thumbDirection.copy(thumbExtension).applyAxisAngle(thumbFlexionAxis, THUMB_FLEX[i] * flexion)
            .applyAxisAngle(thumbLiftAxis, .18 * (pose.thumbRaise ?? 0))
            .applyQuaternion(basis);
          rotation.premultiply(mappedRotation.setFromUnitVectors(along, thumbDirection));
        } else {
          let angle = pose.fingerCurls?.[finger];
          if (!mapped) {
            const curl = pose.gesture === 'middle_finger' && !surface ? (finger === 2 ? 0 : .94) :
              pointing ? pointingCurls[finger] :
              finger === 1 ? Math.max(trigger, grip * .96) * .94 : grip * 1.04;
            angle = gripCurls[pose.preset]?.[finger] ?? (finger === 0 ? curl * .36 : curl);
          }
          rotation.premultiply(mappedRotation.setFromAxisAngle(flexionAxis, angle));
        }
      }
      rotateTo(bone, rotation);
      if (surface && !metacarpal && pose.preset !== 'phone') {
        const origin = getPosition(bone), end = getPosition(next);
        const flexion = flexionAngle(along, end.clone().sub(origin), flexionAxis);
        // Open to fit a larger prop while keeping the adjusted joint in its flexion range.
        const shapedGrip = ['fabric', 'precision', 'hook'].includes(pose.preset);
        const extension = -.14 - Math.max(0, flexion);
        conformJoint(THREE, origin, end, flexionAxis, rotation, surface,
          Math.min(.009, native?.jointRadii?.[segment.end] || .007), extension,
          shapedGrip || pose.preset === 'rim' || pose.preset === 'support');
        rotateTo(bone, rotation);
      }
    }
    if (phoneSolution) wrist.updateWorldMatrix(true, true);
    if (tip && pose.phoneTip && !pose.physical) {
      const fingerPoint = getPosition(tip);
      const correction = pose.phoneTip.clone().sub(fingerPoint);
      if (correction.lengthSq() < .105 ** 2) {
        const target = getPosition(wrist).add(correction);
        wrist.position.copy(wrist.parent.worldToLocal(target));
        wrist.updateWorldMatrix(true, true);
      }
    }
    if (correction?.clipProbes && trackedJoints.length) {
      // Retargeting preserves the avatar's bone lengths. Sweep the resulting
      // joints as well, since a longer avatar finger can reach past a safe XR tip.
      const points = trackedJoints.map(getPosition);
      const safe = correction.clipProbes(points, true);
      for (let i = 0; i < trackedJoints.length; i++) {
        const bone = trackedJoints[i];
        bone.position.copy(bone.parent.worldToLocal(safe[i]));
        bone.updateWorldMatrix(false, false);
      }
    }
    return tip?.getWorldPosition(new THREE.Vector3());
  }

  return { update, reset, pointerRay };
}
