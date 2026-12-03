/**
 * Animatable faces for the low-poly Quaternius characters.
 *
 * The GLBs have no blendshapes and no jaw/face bones, so the rig hangs a small
 * vertex-coloured mesh (one draw call, 162 triangles) off the existing Head
 * bone and deforms that mesh procedurally from the shared 18-parameter
 * contract used by the lip-sync engine.
 *
 * Usage:
 *   const rig = createFaceRig(THREE, gltf.scene, { persona: 'bia' });
 *   rig.set({ jaw: .8, lipOpen: .5 });
 *   rig.update(dt, { lookAt: playerHeadWorldPosition });
 *   rig.setVisible(false);
 *   rig.dispose();
 */

import { createFaceMesh as createFaceRigMesh } from './face-rig-mesh.js';
import { FACE_PARAMS, neutralFace } from './face-params.mjs';

export { FACE_PARAMS };

// Local neutral copy; the engine's neutralFace() is the single source of truth
// for the 18 shared parameters.
export const NEUTRAL_FACE_PARAMS = Object.freeze(neutralFace());

const PARAM_INDEX = Object.fromEntries(FACE_PARAMS.map((name, index) => [name, index]));

// Bind-pose anatomy in head-bone-local metres. Measured from the CC0 GLBs
// (all characters share the Quaternius skeleton and the same eye line); each
// model is re-measured at rig creation and only these fallbacks/overrides are
// used for finicky characters.
const ANATOMY = {
  male: {
    eyeY: 0.109, eyeZ: 0.116, eyeSpan: 0.0445, eyeWidth: 0.025, eyeHeight: 0.027,
    browY: 0.126, browZ: 0.1245, mouthY: 0.030, mouthZ: 0.102, mouthWidth: 0.052
  },
  female: {
    eyeY: 0.104, eyeZ: 0.118, eyeSpan: 0.047, eyeWidth: 0.025, eyeHeight: 0.027,
    browY: 0.122, browZ: 0.126, mouthY: 0.023, mouthZ: 0.101, mouthWidth: 0.046
  }
};

// Per-persona fine tuning. Only offsets are listed; everything else is
// auto-calibrated from the loaded head. Keys are lowercase GLB/persona names.
// Values are in head-bone-local metres.
export const FACE_OVERRIDES = Object.freeze({
  bia: { mouthWidth: 0.048, mouthZOffset: 0.0008 },
  caio: { mouthWidth: 0.053 },
  rafa: { mouthWidth: 0.051 },
  luiza: { mouthWidth: 0.046, mouthZOffset: 0.0008 },
  playerwoman: { mouthWidth: 0.047 },
  playerman: { mouthWidth: 0.052 },
  jacketwoman: { mouthWidth: 0.046 },
  jacketman: { mouthWidth: 0.051 },
  formalman: { mouthWidth: 0.052 },
  formalwoman: { mouthWidth: 0.047 }
});

function boneLike(object) {
  return object && object.isBone;
}

/**
 * Head-bone-local bounds and vertex samples in metres. Every vertex is
 * skinned in the bind pose, transformed to world, then into head-bone local
 * space and scaled so 1 unit = 1 m.
 */
function headLocalVertices(THREE, mesh, headBone, boneScale, inverse) {
  const position = mesh.geometry.attributes.position;
  const point = new THREE.Vector3();
  const bounds = new THREE.Box3();
  const verts = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i++) {
    point.fromBufferAttribute(position, i);
    mesh.applyBoneTransform(i, point);
    point.applyMatrix4(mesh.matrixWorld);
    point.applyMatrix4(inverse);
    point.multiplyScalar(boneScale);
    verts[i * 3] = point.x;
    verts[i * 3 + 1] = point.y;
    verts[i * 3 + 2] = point.z;
    bounds.expandByPoint(point);
  }
  const index = mesh.geometry.index ? mesh.geometry.index.array : null;
  return { bounds, verts, index };
}

/**
 * Front-most skin z exactly under (x, y): intersects a ray along +z with the
 * head's triangles in head-local space. The low-poly heads have few vertices
 * near the brows and lips, so nearest-vertex sampling picked the nose tip or
 * the back of the skull. Returns `fallback` when no front triangle covers it.
 */
function surfaceZAt(head, x, y, fallback) {
  const { verts, index } = head;
  const count = index ? index.length : verts.length / 3;
  let best = -Infinity;
  for (let i = 0; i + 2 < count; i += 3) {
    const a = (index ? index[i] : i) * 3;
    const b = (index ? index[i + 1] : i + 1) * 3;
    const c = (index ? index[i + 2] : i + 2) * 3;
    const ax = verts[a], ay = verts[a + 1], bx = verts[b], by = verts[b + 1], cx = verts[c], cy = verts[c + 1];
    const det = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
    if (Math.abs(det) < 1e-12) continue;
    const u = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / det;
    const v = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / det;
    const w = 1 - u - v;
    if (u < -1e-6 || v < -1e-6 || w < -1e-6) continue;
    const z = u * verts[a + 2] + v * verts[b + 2] + w * verts[c + 2];
    if (z > best) best = z;
  }
  return best === -Infinity ? fallback : best;
}

/** Front-most skin vertex near a (x, y) spot, used to seat parts on the face. */
function frontSurfaceZ(verts, x, y, radiusX, radiusY, fallback) {
  let best = -Infinity;
  for (let i = 0; i < verts.length; i += 3) {
    const vx = verts[i];
    const vy = verts[i + 1];
    if (Math.abs(vx - x) > radiusX || Math.abs(vy - y) > radiusY) continue;
    const vz = verts[i + 2];
    if (vz > best) best = vz;
  }
  return best === -Infinity ? fallback : best;
}

function meshBoundsLocal(THREE, mesh, headBone, boneScale, inverse) {
  const position = mesh.geometry.attributes.position;
  const point = new THREE.Vector3();
  const bounds = new THREE.Box3();
  for (let i = 0; i < position.count; i++) {
    point.fromBufferAttribute(position, i);
    mesh.applyBoneTransform(i, point);
    point.applyMatrix4(mesh.matrixWorld);
    point.applyMatrix4(inverse);
    point.multiplyScalar(boneScale);
    bounds.expandByPoint(point);
  }
  return bounds;
}

function cullBrowTriangles(THREE, mesh, headBone, boneScale, inverse, region) {
  const geometry = mesh.geometry;
  const index = geometry.index;
  if (!index) return null;
  const position = geometry.attributes.position;
  const point = new THREE.Vector3();
  const local = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i++) {
    point.fromBufferAttribute(position, i);
    mesh.applyBoneTransform(i, point);
    point.applyMatrix4(mesh.matrixWorld);
    point.applyMatrix4(inverse);
    point.multiplyScalar(boneScale);
    local[i * 3] = point.x;
    local[i * 3 + 1] = point.y;
    local[i * 3 + 2] = point.z;
  }
  const kept = [];
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i), b = index.getX(i + 1), c = index.getX(i + 2);
    const cx = (local[a * 3] + local[b * 3] + local[c * 3]) / 3;
    const cy = (local[a * 3 + 1] + local[b * 3 + 1] + local[c * 3 + 1]) / 3;
    const cz = (local[a * 3 + 2] + local[b * 3 + 2] + local[c * 3 + 2]) / 3;
    const brow = Math.abs(cx) > region.innerX && Math.abs(cx) < region.outerX &&
      cy > region.minY && cy < region.maxY && cz > region.minZ;
    if (!brow) kept.push(a, b, c);
  }
  if (kept.length === index.count) return null;
  const original = { array: index.array, count: index.count };
  geometry.setIndex(kept);
  return () => {
    geometry.setIndex(new THREE.BufferAttribute(original.array, 1));
    geometry.index.count = original.count;
  };
}

function findHead(root) {
  let bone = null;
  let skinMesh = null;
  const meshes = [];
  const bones = [];
  root.traverse(object => {
    if (boneLike(object)) bones.push(object);
    if (object.isSkinnedMesh) meshes.push(object);
  });
  bone = bones.find(candidate => /^head$/i.test(candidate.name)) ??
    bones.find(candidate => /head/i.test(candidate.name)) ?? bones[0] ?? null;
  // Prefer the mesh that owns the face skin.
  for (const mesh of meshes) {
    if (!/head/i.test(mesh.name) && !/head/i.test(mesh.parent?.name ?? '')) continue;
    const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    if (material?.name === 'Skin') { skinMesh = mesh; break; }
  }
  if (!skinMesh) {
    skinMesh = meshes.find(mesh => /head/i.test(mesh.name)) ?? meshes[0] ?? null;
  }
  return { bone, skinMesh, meshes };
}

function findOverlay(meshes, matcher) {
  for (const mesh of meshes) {
    const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    if (!material) continue;
    if (matcher(material.name, mesh)) return mesh;
  }
  return null;
}

function styleForName(name) {
  return /^(bia|luiza|playerwoman|jacketwoman|formalwoman)$/i.test(name ?? '')
    ? 'female' : 'male';
}

/**
 * @param {object} THREE three.js namespace (injected for tests/headless use)
 * @param {object} characterRoot loaded gltf.scene (or any Object3D containing it)
 * @param {{ persona?: string, skinColor?: number, idleBlink?: boolean }} options
 */
export function createFaceRig(THREE, characterRoot, options = {}) {
  const persona = (options.persona ?? '').toLowerCase();
  const { bone: headBone, skinMesh, meshes } = findHead(characterRoot);
  if (!headBone) throw new Error('face-rig: no Head bone found');
  if (!skinMesh) throw new Error('face-rig: no head skinned mesh found');

  // Make sure the model is posed and world matrices are current before
  // sampling bind-pose geometry. updateMatrixWorld(true) refreshes the whole
  // subtree; updateWorldMatrix alone can leave skeleton bones stale.
  characterRoot.updateWorldMatrix(true, false);
  characterRoot.updateMatrixWorld(true);

  const boneScaleVector = headBone.getWorldScale(new THREE.Vector3());
  const boneScale = (Math.abs(boneScaleVector.x) + Math.abs(boneScaleVector.y) +
    Math.abs(boneScaleVector.z)) / 3 || 1;
  const inverse = new THREE.Matrix4().copy(headBone.matrixWorld).invert();

  const head = headLocalVertices(THREE, skinMesh, headBone, boneScale, inverse);
  const headBounds = head.bounds;
  const headWidth = Math.max(0.10, headBounds.max.x - headBounds.min.x);
  const style = styleForName(persona) === 'female' ? 'female' : 'male';
  const anatomy = { ...ANATOMY[style] };

  // Auto-calibrate from the model's own eye / brow overlays when they are
  // separate primitives. Bia's and Luiza's brow geometry is fused into the
  // hair mesh, so those fall back to the measured anatomy constants above.
  const eyeMesh = findOverlay(meshes, name => name === 'Eye' || name === 'Brown');
  if (eyeMesh) {
    const material = Array.isArray(eyeMesh.material) ? eyeMesh.material[0] : eyeMesh.material;
    const bounds = meshBoundsLocal(THREE, eyeMesh, headBone, boneScale, inverse);
    const size = bounds.getSize(new THREE.Vector3());
    // Brown is eyes on some characters and eyes+brows on Bia; only trust it
    // when its height matches an eye box.
    if (material.name === 'Eye' || (material.name === 'Brown' && size.y < 0.032)) {
      anatomy.eyeY = (bounds.min.y + bounds.max.y) / 2;
      anatomy.eyeSpan = Math.max(0.030, (size.x - anatomy.eyeWidth) / 2);
      anatomy.eyeWidth = Math.min(0.030, Math.max(0.022, size.x / 4.6));
      anatomy.eyeHeight = Math.min(0.030, Math.max(0.022, size.y));
    }
  }

  const browMesh = findOverlay(meshes, (name, mesh) => {
    if (name === 'Eyebrows') return true;
    if (name !== 'Hair_Brown') return false;
    return mesh.geometry.attributes.position.count <= 140;
  });
  if (browMesh) {
    const bounds = meshBoundsLocal(THREE, browMesh, headBone, boneScale, inverse);
    anatomy.browY = (bounds.min.y + bounds.max.y) / 2;
  }

  // Slight proportional correction: the Quaternius heads vary a little in
  // width, and scaling the whole face with the skull keeps the parts seated.
  const widthScale = Math.min(1.10, Math.max(0.92, headWidth / 0.218));
  anatomy.eyeSpan *= widthScale;
  anatomy.eyeWidth *= widthScale;
  anatomy.mouthWidth *= widthScale;
  anatomy.mouthY = style === 'female'
    ? Math.max(headBounds.min.y + 0.035, anatomy.mouthY)
    : Math.max(headBounds.min.y + 0.045, anatomy.mouthY);

  // Seat every part on the actual skin surface. The head is round-ish, so a
  // single global plane would leave the mouth floating; sample the front-most
  // skin vertex under each region instead.
  const eyeSurfaceZ = (
    frontSurfaceZ(head.verts, -anatomy.eyeSpan, anatomy.eyeY, 0.022, 0.016, anatomy.eyeZ) +
    frontSurfaceZ(head.verts, anatomy.eyeSpan, anatomy.eyeY, 0.022, 0.016, anatomy.eyeZ)
  ) / 2;
  // Brows and lips sit on the exact skin surface under their centre (the
  // brow is averaged over its inner and outer end so the bar hugs the curve).
  const browSides = [];
  for (const side of [-1, 1]) for (const dx of [-0.012, 0, 0.012]) {
    const z = surfaceZAt(head, side * (anatomy.eyeSpan + dx), anatomy.browY, NaN);
    if (Number.isFinite(z)) browSides.push(z);
  }
  const browSurfaceZ = browSides.length
    ? browSides.reduce((sum, z) => sum + z, 0) / browSides.length
    : eyeSurfaceZ + 0.004;
  const mouthSurfaceZ = surfaceZAt(head, 0, anatomy.mouthY,
    frontSurfaceZ(head.verts, 0, anatomy.mouthY, 0.028, 0.007, anatomy.mouthZ));

  const override = FACE_OVERRIDES[persona] ?? {};
  const anchors = {
    eyeSpan: (override.eyeSpan ?? anatomy.eyeSpan),
    eyeWidth: (override.eyeWidth ?? anatomy.eyeWidth),
    eyeHeight: (override.eyeHeight ?? anatomy.eyeHeight),
    mouthY: (override.mouthY ?? anatomy.mouthY) - anatomy.eyeY,
    mouthZ: mouthSurfaceZ - eyeSurfaceZ + 0.0030 + (override.mouthZOffset ?? 0),
    mouthWidth: (override.mouthWidth ?? anatomy.mouthWidth),
    browY: (override.browY ?? anatomy.browY) - anatomy.eyeY,
    browZ: browSurfaceZ - eyeSurfaceZ + 0.0025,
    browWidth: (override.browWidth ?? 0.026),
    skinColor: options.skinColor ?? 0xd2ab84,
    browColor: 0x33261a
  };

  // Match the character's material colours so the face belongs to the model.
  const skinMaterial = Array.isArray(skinMesh.material) ? skinMesh.material[0] : skinMesh.material;
  if (options.skinColor == null && skinMaterial?.color) anchors.skinColor = skinMaterial.color.getHex();
  const browMaterial = browMesh && (Array.isArray(browMesh.material) ? browMesh.material[0] : browMesh.material);
  if (browMaterial?.color) anchors.browColor = browMaterial.color.getHex();

  // Replaced parts: the CC0 heads paint eyes and brows as small dark overlay
  // primitives. Hiding them lets the rig own eyes, brows and blinking instead
  // of stacking two pairs. Luiza's brows share the hair mesh, so her hair
  // index is filtered around the brow band instead.
  const hidden = [];
  let restoreHair = null;
  for (const mesh of meshes) {
    if (!/head/i.test(mesh.name)) continue;
    const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    const name = material?.name ?? '';
    if (/^(eye|eyebrows|brown)$/i.test(name) ||
      (name === 'Hair_Brown' && mesh.geometry.attributes.position.count <= 140)) {
      hidden.push([mesh, mesh.visible]);
      mesh.visible = false;
    } else if (name === 'Hair_Brown') {
      restoreHair = cullBrowTriangles(THREE, mesh, headBone, boneScale, inverse, {
        innerX: 0.005,
        outerX: Math.max(0.078, anatomy.eyeSpan + 0.032),
        minY: anatomy.eyeY - 0.008,
        maxY: anatomy.eyeY + 0.030,
        minZ: eyeSurfaceZ - 0.016
      });
    }
  }

  // Head world orbit for placing geometry in metres.
  const headPosition = headBone.getWorldPosition(new THREE.Vector3());
  const headQuaternion = headBone.getWorldQuaternion(new THREE.Quaternion());
  const anchor = new THREE.Vector3(0, anatomy.eyeY, eyeSurfaceZ)
    .applyQuaternion(headQuaternion)
    .add(headPosition);

  const { mesh, geometry, material, write, state, parts } = createFaceRigMesh(THREE, anchors);

  const group = new THREE.Group();
  group.name = 'Face rig';
  // characterRoot may itself be scaled/positioned (fitCharacter does both), so
  // express the anchor in the root's local space and make the group's *world*
  // scale exactly 1: face geometry is authored in metres.
  const parentInverse = new THREE.Matrix4().copy(characterRoot.matrixWorld).invert();
  const parentQuaternion = characterRoot.getWorldQuaternion(new THREE.Quaternion());
  const parentScale = characterRoot.getWorldScale(new THREE.Vector3());
  group.position.copy(anchor).applyMatrix4(parentInverse);
  group.quaternion.copy(parentQuaternion).invert().multiply(headQuaternion);
  group.scale.set(
    1 / Math.max(1e-6, parentScale.x),
    1 / Math.max(1e-6, parentScale.y),
    1 / Math.max(1e-6, parentScale.z)
  );
  characterRoot.add(group);
  group.updateWorldMatrix(true, true);
  headBone.attach(group);
  group.updateWorldMatrix(true, true);
  group.add(mesh);

  const values = new Float32Array(FACE_PARAMS.length);
  const blinkIndexL = PARAM_INDEX.blinkL;
  const blinkIndexR = PARAM_INDEX.blinkR;

  const gaze = {
    x: 0, y: 0, targetX: 0, targetY: 0, saccadeX: 0, saccadeY: 0,
    timer: 1.3, valid: false
  };
  const target = new THREE.Vector3();
  const idle = { timer: 1.8 + Math.random() * 2.2, phase: 0, duration: 0.14, eye: 2 };
  const optionsState = { idleBlink: options.idleBlink !== false };
  let visible = true;

  function set(params = {}) {
    for (let i = 0; i < FACE_PARAMS.length; i++) {
      const value = params[FACE_PARAMS[i]];
      if (value == null) continue;
      values[i] = Math.min(1, Math.max(0, Number(value) || 0));
    }
    return rig;
  }

  function reset() {
    values.fill(0);
    return rig;
  }

  function update(dt, frame = {}) {
    const step = Math.min(0.1, Math.max(0, Number(dt) || 0));

    // Idle blink fallback: keeps faces alive before the lip-sync engine is
    // wired. External blinkL/blinkR values take precedence via Math.max().
    let idleL = 0, idleR = 0;
    if (optionsState.idleBlink) {
      if (idle.phase > 0) {
        idle.phase += step / idle.duration;
        if (idle.phase >= 1) {
          idle.phase = 0;
          idle.timer = 2.2 + Math.random() * 3.2;
        }
      } else {
        idle.timer -= step;
        if (idle.timer <= 0) {
          idle.phase = 1e-4;
          idle.duration = 0.12 + Math.random() * 0.06;
          idle.eye = Math.random() < 0.08 ? (Math.random() < 0.5 ? 0 : 1) : 2;
        }
      }
      if (idle.phase > 0) {
        const blink = Math.sin(Math.PI * idle.phase);
        if (idle.eye !== 1) idleL = blink;
        if (idle.eye !== 0) idleR = blink;
      }
    }

    // Gaze. Convert the world target into face space; only targets in front of
    // the face drive the pupils.
    if (frame.lookAt) {
      group.updateWorldMatrix(true, false);
      target.copy(frame.lookAt);
      group.worldToLocal(target);
      if (target.z > 0.03) {
        const azimuth = Math.atan2(target.x, target.z);
        const elevation = Math.atan2(target.y, target.z);
        gaze.targetX = Math.max(-1, Math.min(1, azimuth / 0.42)) * 0.0042;
        gaze.targetY = Math.max(-1, Math.min(1, elevation / 0.30)) * 0.0026;
        gaze.valid = true;
      }
    }

    // Small saccades keep the eyes alive; they are deterministic per timer.
    gaze.timer -= step;
    if (gaze.timer <= 0) {
      gaze.timer = 0.55 + Math.random() * 1.8;
      gaze.saccadeX = (Math.random() - 0.5) * 0.0012;
      gaze.saccadeY = (Math.random() - 0.5) * 0.0007;
    }
    const wantedX = (gaze.valid ? gaze.targetX : 0) + gaze.saccadeX;
    const wantedY = (gaze.valid ? gaze.targetY : 0) + gaze.saccadeY;
    gaze.x += (wantedX - gaze.x) * Math.min(1, step * 16);
    gaze.y += (wantedY - gaze.y) * Math.min(1, step * 16);

    // Never let the blink channels fight the engine: idle blinks are additive
    // only while the external channels are at rest.
    const externalBlink = values[blinkIndexL] > 0.001 || values[blinkIndexR] > 0.001;
    write(values, gaze.x, gaze.y,
      externalBlink ? 0 : idleL, externalBlink ? 0 : idleR);
    return state;
  }

  function setVisible(next) {
    visible = Boolean(next);
    group.visible = visible;
  }

  // The lip-sync engine can own blinking completely once wired.
  function setIdleBlink(enabled) {
    optionsState.idleBlink = Boolean(enabled);
  }

  function metrics() {
    return {
      triangles: state.triangles,
      vertices: state.vertices,
      drawCalls: state.drawCalls,
      mouthGap: state.mouthGap,
      lowerLipY: state.lowerLipY,
      upperLipY: state.upperLipY,
      lidCoverageL: state.lidCoverageL,
      lidCoverageR: state.lidCoverageR,
      pupilX: state.pupilX,
      pupilY: state.pupilY,
      browY: state.browY,
      open: state.open,
      headBone: headBone.name,
      headWidth,
      style
    };
  }

  function dispose() {
    mesh.removeFromParent();
    geometry.dispose();
    material.dispose();
    group.removeFromParent();
    for (const [hiddenMesh, visible] of hidden) hiddenMesh.visible = visible;
    restoreHair?.();
  }

  const rig = {
    group,
    mesh,
    parts,
    anchors,
    head: headBone,
    get visible() { return visible; },
    set,
    reset,
    update,
    setVisible,
    setIdleBlink,
    metrics,
    dispose,
    get params() { return values; }
  };

  // Start neutral so faces are present even before the engine writes params.
  update(0);
  return rig;
}


