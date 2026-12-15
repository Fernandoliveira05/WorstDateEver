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
  bia: { mouthWidth: 0.048, mouthZOffset: 0.0008 }
});

function boneLike(object) {
  return object && object.isBone;
}

function materialOf(mesh) {
  return Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
}

/** A whole mesh as a region, so merged and unmerged pieces share one API. */
function wholeRegion(mesh) {
  const geometry = mesh.geometry;
  return {
    mesh: mesh.name || '', material: materialOf(mesh)?.name || '',
    vertexStart: 0, vertexCount: geometry.attributes.position.count,
    indexStart: 0, indexCount: geometry.index ? geometry.index.count : geometry.attributes.position.count,
    color: materialOf(mesh)?.color?.getHex?.() ?? 0xffffff
  };
}

/** Region sources for every mesh: one per merged source region, or one per mesh. */
function sourcesOf(meshes) {
  const sources = [];
  for (const mesh of meshes) {
    const regions = mesh.userData?.regions;
    if (regions?.length) for (const region of regions) sources.push({ mesh, region, merged: true });
    else sources.push({ mesh, region: wholeRegion(mesh), merged: false });
  }
  return sources;
}

/** The authored colour of a source, even after the merged palette went white. */
function sourceColorHex(source) {
  if (source.merged) return source.region.color ?? 0xffffff;
  return materialOf(source.mesh)?.color?.getHex?.() ?? 0xffffff;
}

/**
 * Head-bone-local bounds and vertex samples in metres. Every vertex is
 * skinned in the bind pose, transformed to world, then into head-bone local
 * space and scaled so 1 unit = 1 m. If `source` is a merged region, only that
 * region's vertices/triangles are sampled.
 */
function headLocalVertices(THREE, source, headBone, boneScale, inverse) {
  const mesh = source.mesh;
  const region = source.region;
  const position = mesh.geometry.attributes.position;
  const point = new THREE.Vector3();
  const bounds = new THREE.Box3();
  const verts = new Float32Array(region.vertexCount * 3);
  for (let i = 0; i < region.vertexCount; i++) {
    const at = region.vertexStart + i;
    point.fromBufferAttribute(position, at);
    mesh.applyBoneTransform(at, point);
    point.applyMatrix4(mesh.matrixWorld);
    point.applyMatrix4(inverse);
    point.multiplyScalar(boneScale);
    verts[i * 3] = point.x;
    verts[i * 3 + 1] = point.y;
    verts[i * 3 + 2] = point.z;
    bounds.expandByPoint(point);
  }
  const geometryIndex = mesh.geometry.index;
  let index = null;
  if (geometryIndex) {
    index = new Uint32Array(region.indexCount);
    for (let i = 0; i < region.indexCount; i++)
      index[i] = geometryIndex.getX(region.indexStart + i) - region.vertexStart;
  }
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

function meshBoundsLocal(THREE, source, headBone, boneScale, inverse) {
  const mesh = source.mesh;
  const region = source.region;
  const position = mesh.geometry.attributes.position;
  const point = new THREE.Vector3();
  const bounds = new THREE.Box3();
  for (let i = 0; i < region.vertexCount; i++) {
    const at = region.vertexStart + i;
    point.fromBufferAttribute(position, at);
    mesh.applyBoneTransform(at, point);
    point.applyMatrix4(mesh.matrixWorld);
    point.applyMatrix4(inverse);
    point.multiplyScalar(boneScale);
    bounds.expandByPoint(point);
  }
  return bounds;
}

/** Head-bone-local position of every vertex in a region, indexed by global vertex. */
function localVertices(THREE, source, headBone, boneScale, inverse) {
  const mesh = source.mesh;
  const region = source.region;
  const position = mesh.geometry.attributes.position;
  const point = new THREE.Vector3();
  const local = new Float32Array(region.vertexCount * 3);
  for (let i = 0; i < region.vertexCount; i++) {
    const at = region.vertexStart + i;
    point.fromBufferAttribute(position, at);
    mesh.applyBoneTransform(at, point);
    point.applyMatrix4(mesh.matrixWorld);
    point.applyMatrix4(inverse);
    point.multiplyScalar(boneScale);
    local[i * 3] = point.x;
    local[i * 3 + 1] = point.y;
    local[i * 3 + 2] = point.z;
  }
  return local;
}

function findHead(root) {
  let bone = null;
  const meshes = [];
  const bones = [];
  root.traverse(object => {
    if (boneLike(object)) bones.push(object);
    if (object.isSkinnedMesh) meshes.push(object);
  });
  bone = bones.find(candidate => /^head$/i.test(candidate.name)) ??
    bones.find(candidate => /head/i.test(candidate.name)) ?? bones[0] ?? null;
  const sources = sourcesOf(meshes);
  const headSources = sources.filter(source => /head/i.test(source.region.mesh));
  // Prefer the Skin primitive that belongs to the head mesh. Merged
  // characters keep the source mesh name on each region.
  let headSource = headSources.find(source => /^skin$/i.test(source.region.material)) ??
    sources.find(source => /^skin$/i.test(source.region.material) && /head/i.test(source.region.mesh)) ??
    headSources[0] ?? null;
  const skinMesh = headSource?.mesh ?? null;
  return { bone, skinMesh, headSource, sources, meshes };
}

function findOverlay(sources, matcher) {
  for (const source of sources) {
    if (!source.region.material) continue;
    if (matcher(source.region.material, source.region, source)) return source;
  }
  return null;
}

function styleForName(name) {
  return /^(bia|cowgirl|parkredhead|barblond|biawaitress|yuki)$/i.test(name ?? '')
    ? 'female' : 'male';
}

const clamp01 = value => Math.min(1, Math.max(0, value ?? 0));

/** Mouth opening and width factor (1 = rest) from the shared contract. */
export function mouthShape(params) {
  const open = clamp01(Math.max(params.jaw ?? 0, params.lipOpen ?? 0)) * (1 - .5 * clamp01(params.lipPress));
  const width = 1 + .2 * clamp01(params.smile) + .12 * clamp01(params.lipWidth) - .3 * clamp01(params.lipRound) -
    .08 * clamp01(params.lipPress);
  return { open, width };
}

/** Brow lift in -1..1 from the shared contract (sad lifts the inner brow). */
export function browLift(params) {
  return clamp01(params.browRaise) + .5 * clamp01(params.browSad) - clamp01(params.browFurrow);
}

/**
 * @param {object} THREE three.js namespace (injected for tests/headless use)
 * @param {object} characterRoot loaded gltf.scene (or any Object3D containing it)
 * @param {{ persona?: string, skinColor?: number, idleBlink?: boolean }} options
 */
function createAuthoredFaceRig(THREE, root, options) {
  const mouth = root.getObjectByName?.('FaceMouth');
  if (!mouth?.isBone) return null;
  const head = mouth.parent;
  const sides = ['L', 'R'];
  const eyes = sides.map(side => root.getObjectByName('FaceEye' + side));
  const brows = sides.map(side => root.getObjectByName('FaceBrow' + side));
  const rest = [...eyes, ...brows, mouth].map(bone => [bone, bone.position.clone(),
    bone.rotation.clone(), bone.scale.clone()]);
  const target = new THREE.Vector3();
  let params = neutralFace();
  let visible = true;
  let idleBlink = options.idleBlink !== false;
  let clock = 0;
  let gazeX = 0, gazeY = 0;
  const clamp = (value, min, max) => THREE.MathUtils.clamp(value, min, max);

  const rig = {
    group: null, mesh: null, parts: { eyes, brows, mouth }, anchors: {}, head,
    get visible() { return visible; },
    get params() { return params; },
    set(values) { Object.assign(params, values); return rig; },
    reset() { params = neutralFace(); return rig; },
    setVisible(next) { visible = next; },
    setIdleBlink(next) { idleBlink = next; },
    update(dt, frame = {}) {
      clock = (clock + dt) % 4.1;
      if (!visible) return;
      const blink = idleBlink && clock < .14 ? Math.sin(Math.PI * clock / .14) : 0;
      if (frame.lookAt) {
        head.worldToLocal(target.copy(frame.lookAt));
        // Blender's bone-local Y runs up the skinned head and Z faces forward.
        const front = Math.max(.20, target.z);
        gazeX = THREE.MathUtils.damp(gazeX, clamp(target.x / front, -.18, .18), 13, dt);
        gazeY = THREE.MathUtils.damp(gazeY, clamp((target.y - .32) / front, -.10, .10), 13, dt);
      }
      eyes.forEach((eye, index) => {
        const [, position, rotation, scale] = rest[index];
        const close = clamp(Math.max(blink, params['blink' + sides[index]]), 0, 1);
        eye.scale.copy(scale).y *= 1 - .93 * close;
        eye.position.copy(position);
        eye.rotation.copy(rotation);
        eye.rotation.y += gazeX;
        eye.rotation.x -= gazeY;
      });
      // The shared 17-parameter contract (face-params.mjs). This rig used to
      // read browInnerUp/browDown*/smileL/R, which nothing emits, so brows
      // and smile never moved and visemes only opened the jaw.
      const brow = browLift(params);
      brows.forEach((bone, index) => { bone.position.copy(rest[index + 2][1]).y += .027 * brow; });
      mouth.scale.copy(rest[4][3]);
      const { open, width } = mouthShape(params);
      mouth.scale.y *= .55 + .95 * open;
      mouth.scale.x *= .86 * width;
      return rig;
    },
    metrics: () => ({ triangles: 0, vertices: 0, drawCalls: 0, headBone: head.name, open: params.jaw }),
    dispose() {
      for (const [bone, position, rotation, scale] of rest) {
        bone.position.copy(position);
        bone.rotation.copy(rotation);
        bone.scale.copy(scale);
      }
    }
  };
  return rig;
}

/**
 * The teammate sculpts (Cowgirl, Roxo, Topete) model their eyes and mouth in
 * the skin, so an overlay would draw a second face over theirs.  Instead the
 * merged mesh's own vertices move: the dark eye vertices squash for a blink and
 * the mouth vertices drop open from their top edge for lip sync.  Regions come
 * from character-merge.mjs (material names `*_escuro`, `*_boca`, `*_lingua`);
 * a sculpt without a mouth material keeps it in the dark region below the eyes.
 */
/** Reference outer-brow half-span the modelled offsets were tuned on (metres). */
export const MODELLED_BROW_REFERENCE = .07;

/** Expression offset scale for a modelled face from its outer-brow half-span. */
export function modelledFaceScale(browHalfSpan) {
  return Number.isFinite(browHalfSpan) && browHalfSpan > MODELLED_BROW_REFERENCE
    ? Math.min(3, browHalfSpan / MODELLED_BROW_REFERENCE) : 1;
}

export function createModelledFaceRig(THREE, characterRoot, options = {}) {
  let mesh = null;
  characterRoot.traverse(node => { if (!mesh && node.isSkinnedMesh && node.userData.regions) mesh = node; });
  const position = mesh?.geometry.attributes.position;
  const vertices = test => (mesh?.userData.regions ?? []).filter(region => test(region.material))
    .flatMap(region => Array.from({ length: region.vertexCount }, (_, i) => region.vertexStart + i));
  let eyes = vertices(material => /_escuro$/i.test(material));
  let mouth = vertices(material => /_(boca|lingua)$/i.test(material));
  const y = index => position.getY(index);
  const x = index => position.getX(index);
  if (position && !mouth.length && eyes.length > 1) {
    // Split the dark region at its widest vertical gap: eyes above, mouth below.
    const sorted = [...eyes].sort((a, b) => y(a) - y(b));
    let cut = 0, gap = 0;
    for (let i = 1; i < sorted.length; i++)
      if (y(sorted[i]) - y(sorted[i - 1]) > gap) { gap = y(sorted[i]) - y(sorted[i - 1]); cut = i; }
    if (gap > .02) { mouth = sorted.slice(0, cut); eyes = sorted.slice(cut); }
  }
  const rest = position ? Float32Array.from(position.array) : new Float32Array();
  const centreX = eyes.length ? eyes.reduce((sum, i) => sum + x(i), 0) / eyes.length : 0;
  const sides = [eyes.filter(i => x(i) >= centreX), eyes.filter(i => x(i) < centreX)]
    .map(list => ({ list, y: list.reduce((sum, i) => sum + rest[i * 3 + 1], 0) / Math.max(1, list.length) }));

  // Brow band: the top of the dark (brow/eye) region. Roxo sculpts a distinct
  // brow above the eyes — separated by a vertical gap and clearly wider — while
  // the other sculpts fuse brow and eye, so those fall back to the top ~1/5.
  let brows = [];
  if (position && eyes.length > 1) {
    const sorted = [...eyes].sort((a, b) => y(a) - y(b));
    const yMin = y(sorted[0]);
    const height = y(sorted[sorted.length - 1]) - yMin;
    const widthOf = list => list.reduce((w, i) => Math.max(w, Math.abs(x(i) - centreX)), 0);
    let cut = -1, gap = 0;
    for (let i = 1; i < sorted.length; i++) {
      const g = y(sorted[i]) - y(sorted[i - 1]);
      const at = (y(sorted[i]) + y(sorted[i - 1])) / 2;
      if (at < yMin + 0.4 * height) continue;
      if (g > gap) { gap = g; cut = i; }
    }
    const above = cut > 0 ? sorted.slice(cut) : [];
    const below = cut > 0 ? sorted.slice(0, cut) : sorted;
    if (gap > 0.008 && above.length > 4 && below.length > 4 &&
        widthOf(above) > widthOf(below) * 1.10) {
      brows = above;
    } else if (height > 0) {
      const top = y(sorted[sorted.length - 1]);
      brows = sorted.filter(i => y(i) > top - height * 0.20);
    }
  }
  // Brow vertex weights: inner (1 at the nose bridge, 0 at the outer tip) and
  // side (-1 left, +1 right), so pain can drop the inner ends together and
  // worry can lift them.
  const browMaxX = brows.reduce((w, i) => Math.max(w, Math.abs(x(i) - centreX)), 0) || 1;
  const browInner = brows.map(i => Math.max(0, Math.min(1, 1 - Math.abs(x(i) - centreX) / browMaxX)));
  const browSide = brows.map(i => (x(i) >= centreX ? 1 : -1));
  // The brow/mouth offsets below are absolute (metres) and were sized for a
  // human-scale face (outer brow tip ~7 cm from the centre line). Roxo's
  // stylised face is twice that wide, so the same 9 mm furrow and 10 mm sneer
  // read as nothing at 1.38 m (QA run 2). Scale them with the measured brows;
  // never shrink a smaller face. Neutral is unchanged (every weight is 0).
  const faceScale = modelledFaceScale(brows.length ? browMaxX : 0);

  const mouthTop = mouth.reduce((top, i) => Math.max(top, rest[i * 3 + 1]), -Infinity);
  const mouthBottom = mouth.reduce((bottom, i) => Math.min(bottom, rest[i * 3 + 1]), Infinity);
  const mouthCentreY = (mouthTop + mouthBottom) / 2;
  const mouthCentreX = mouth.length ? mouth.reduce((sum, i) => sum + rest[i * 3], 0) / mouth.length : 0;
  const mouthHalfX = mouth.reduce((w, i) => Math.max(w, Math.abs(rest[i * 3] - mouthCentreX)), 0) || 1;
  const mouthSx = mouth.map(i => (rest[i * 3] - mouthCentreX) / mouthHalfX); // -1..1 across the mouth
  const mouthCorner = mouthSx.map(s => Math.abs(s)); // 0 centre, 1 corners
  const mouthUpper = mouth.map(i => {
    const span = mouthTop - mouthCentreY;
    return span > 1e-6 ? Math.max(0, Math.min(1, (rest[i * 3 + 1] - mouthCentreY) / span)) : 0;
  });

  // Disgust detail (opt-in: Roxo/caio, the only date with a disgust action).
  // On the stylised sculpt the old sneer was a 2 cm lift of half the painted
  // "O" mouth and read as nothing next to anger (VISUAL-QA §3/§4). With the
  // option, `sneer` also drives what a sneer is made of on this face:
  //  - the moustache (`_bigode`) hikes up and bunches on the sneer side
  //    (upper-lip raise / nose wrinkle — the face has no modelled nose),
  //  - an eyes-only squint (lower lids pushed up; the brows are NOT squashed,
  //    unlike blink, so the brow shape stays readable),
  //  - asymmetric brows: the sneer side drops, the other side lifts a little
  //    (anger is the symmetric V of browFurrow),
  //  - the mouth narrows, shifts toward the sneer and its far corner drops.
  // Without the option every one of these weights is empty: other modelled
  // characters (Cowgirl, Topete) stay byte-identical.
  const detail = Boolean(options.disgustDetail);
  const moustache = detail ? vertices(material => /_bigode$/i.test(material)) : [];
  const browSet = new Set(brows);
  const eyeOnly = detail ? eyes.filter(i => !browSet.has(i)) : [];
  const eyeSides = [eyeOnly.filter(i => rest[i * 3] >= centreX), eyeOnly.filter(i => rest[i * 3] < centreX)]
    .map(list => {
      const ys = list.map(i => rest[i * 3 + 1]);
      const top = Math.max(...ys), bottom = Math.min(...ys);
      return { list, top, bottom, anchor: bottom + (top - bottom) * 0.72 };
    });
  const tashX = moustache.length ? moustache.reduce((sum, i) => sum + rest[i * 3], 0) / moustache.length : 0;
  const tashHalf = moustache.reduce((w, i) => Math.max(w, Math.abs(rest[i * 3] - tashX)), 0) || 1;
  const tashSx = moustache.map(i => (rest[i * 3] - tashX) / tashHalf);

  let params = neutralFace();
  let visible = true;
  let idleBlink = options.idleBlink !== false;
  let clock = 0;
  const shown = { blinkL: 0, blinkR: 0, open: 0, width: 1, browRaise: 0, browFurrow: 0,
    browSad: 0, smile: 0, frown: 0, sneer: 0 };
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

  function write(next) {
    if (!position) return;
    // Blink squashes the whole dark region (eyes + brow) toward its centre,
    // exactly as before; the brow band then adds its own offset on top.
    sides.forEach(({ list, y: centre }, index) => {
      const squash = 1 - .93 * (index === 0 ? next.blinkL : next.blinkR);
      for (const i of list) position.array[i * 3 + 1] = centre + (rest[i * 3 + 1] - centre) * squash;
    });
    // Eyes-only squint (disgust detail): lower lids rise toward a point high
    // in each eye, stronger on the sneer side. Applied over the blink squash.
    const sneer = detail ? next.sneer : 0;
    if (sneer > 0) eyeSides.forEach(({ list, anchor }, index) => {
      const squint = sneer * (index === 1 ? 0.55 : 0.38);
      for (const i of list) {
        const y0 = position.array[i * 3 + 1];
        if (y0 < anchor) position.array[i * 3 + 1] = anchor + (y0 - anchor) * (1 - squint);
      }
    });
    // Mouth open/width, as before, plus the new corner/sneer offsets.
    const drop = 1 + 1.1 * next.open;
    const tighten = 1 - 0.16 * sneer;
    for (let k = 0; k < mouth.length; k++) {
      const i = mouth[k];
      const sx = mouthSx[k];
      position.array[i * 3 + 1] = mouthTop - (mouthTop - rest[i * 3 + 1]) * drop +
        (mouthCorner[k] * (next.smile * 0.009 - next.frown * 0.009) +
        next.sneer * 0.010 * mouthUpper[k] * (sx < 0 ? 1 : -0.3) +
        // Disgust detail: the far corner sags (asymmetric frown), the sneer
        // side's upper lip lifts further.
        sneer * (sx > 0 ? -0.007 * sx : 0.006 * mouthUpper[k] * -sx)) * faceScale;
      position.array[i * 3] = mouthCentreX + (rest[i * 3] - mouthCentreX) * next.width * tighten -
        sneer * 0.005 * faceScale;
    }
    // Moustache (disgust detail): the sneer side hikes up and bunches toward
    // the centre — the upper-lip raise / nose wrinkle of a sneer.
    for (let k = 0; k < moustache.length; k++) {
      const i = moustache[k];
      const sx = tashSx[k];
      const lift = sx < 0 ? 0.013 * -sx + 0.003 : -0.002 * sx + 0.002;
      position.array[i * 3 + 1] = rest[i * 3 + 1] + sneer * lift * faceScale;
      position.array[i * 3] = rest[i * 3] - sneer * (sx < 0 ? 0.14 * (rest[i * 3] - tashX) * -sx : 0);
    }
    // Brows: raise/lower, inner-down-together (pain) and inner-up (worry).
    // Written from `rest` every frame, never accumulated: the old `+=` added
    // the offset to the previous frame's result, so a held expression grew the
    // brows a little more each frame (they visibly crept upward and outward).
    for (let k = 0; k < brows.length; k++) {
      const i = brows[k];
      const inner = browInner[k], outer = 1 - inner, side = browSide[k];
      // Brow vertices are inside the dark-region blink squash written above, so
      // start from the squashed rest position for this side, then add once.
      const sideIndex = side >= 0 ? 0 : 1;
      const blink = sideIndex === 0 ? next.blinkL : next.blinkR;
      const centre = sides[sideIndex].y;
      const squashed = centre + (rest[i * 3 + 1] - centre) * (1 - .93 * blink);
      const lift = next.browRaise * 0.010;
      const furrow = next.browFurrow * (-0.009 * inner + 0.002 * outer);
      const sad = next.browSad * (0.010 * inner - 0.007 * outer);
      // Disgust detail: the sneer side (-x) drops and tilts in, the other
      // side lifts at its outer end — an asymmetric, not a V, brow.
      const sneerBrow = sneer * (side < 0 ? -0.008 * inner - 0.004 : 0.006 * outer + 0.001);
      position.array[i * 3 + 1] = squashed + (lift + furrow + sad + sneerBrow) * faceScale;
      position.array[i * 3] = rest[i * 3] - side * next.browFurrow * 0.006 * inner * faceScale;
    }
    position.needsUpdate = true;
    Object.assign(shown, next);
  }

  const rig = {
    kind: 'modelled', group: null, mesh: null, parts: { eyes, mouth, brows, moustache }, anchors: {}, head: null,
    disgustDetail: detail,
    get visible() { return visible; },
    get params() { return params; },
    set(values) { Object.assign(params, values); return rig; },
    reset() { params = neutralFace(); return rig; },
    setVisible(next) { visible = next; },
    setIdleBlink(next) { idleBlink = next; },
    update(dt) {
      clock = (clock + dt) % 4.1;
      if (!visible) return rig;
      const blink = idleBlink && clock < .14 ? Math.sin(Math.PI * clock / .14) : 0;
      const next = {
        blinkL: clamp(Math.max(blink, params.blinkL ?? 0), 0, 1),
        blinkR: clamp(Math.max(blink, params.blinkR ?? 0), 0, 1),
        ...mouthShape(params),
        browRaise: clamp(params.browRaise ?? 0, 0, 1),
        browFurrow: clamp(params.browFurrow ?? 0, 0, 1),
        browSad: clamp(params.browSad ?? 0, 0, 1),
        smile: clamp(params.smile ?? 0, 0, 1),
        frown: clamp(params.frown ?? 0, 0, 1),
        sneer: clamp(params.sneer ?? 0, 0, 1)
      };
      // Re-upload only when the face actually changes (most frames it rests).
      const keys = ['blinkL', 'blinkR', 'open', 'width', 'browRaise', 'browFurrow',
        'browSad', 'smile', 'frown', 'sneer'];
      let total = 0;
      for (const key of keys) total += Math.abs(next[key] - shown[key]);
      if (total > .002) write(next);
      return rig;
    },
    metrics: () => ({ triangles: 0, vertices: eyes.length + mouth.length, drawCalls: 0, headBone: null,
      lidCoverageL: shown.blinkL, lidCoverageR: shown.blinkR, open: shown.open,
      browY: shown.browRaise, frown: shown.frown, sneer: shown.sneer, faceScale }),
    dispose() {
      if (!position) return;
      position.array.set(rest);
      position.needsUpdate = true;
    }
  };
  return rig;
}

export function createFaceRig(THREE, characterRoot, options = {}) {
  const authored = createAuthoredFaceRig(THREE, characterRoot, options);
  if (authored) return authored;
  const persona = (options.persona ?? '').toLowerCase();
  const { bone: headBone, skinMesh, headSource, sources, meshes } = findHead(characterRoot);
  if (!headBone) throw new Error('face-rig: no Head bone found');
  if (!skinMesh || !headSource) throw new Error('face-rig: no head skinned mesh found');

  // Make sure the model is posed and world matrices are current before
  // sampling bind-pose geometry. updateMatrixWorld(true) refreshes the whole
  // subtree; updateWorldMatrix alone can leave skeleton bones stale.
  characterRoot.updateWorldMatrix(true, false);
  characterRoot.updateMatrixWorld(true);

  const boneScaleVector = headBone.getWorldScale(new THREE.Vector3());
  const boneScale = (Math.abs(boneScaleVector.x) + Math.abs(boneScaleVector.y) +
    Math.abs(boneScaleVector.z)) / 3 || 1;
  const inverse = new THREE.Matrix4().copy(headBone.matrixWorld).invert();

  const head = headLocalVertices(THREE, headSource, headBone, boneScale, inverse);
  const headBounds = head.bounds;
  const headWidth = Math.max(0.10, headBounds.max.x - headBounds.min.x);
  const style = styleForName(persona) === 'female' ? 'female' : 'male';
  const anatomy = { ...ANATOMY[style] };

  // Auto-calibrate from the model's own eye / brow overlays when they are
  // separate primitives. Bia's and Luiza's brow geometry is fused into the
  // hair mesh, so those fall back to the measured anatomy constants above.
  const eyeSource = findOverlay(sources, name => name === 'Eye' || name === 'Brown');
  if (eyeSource) {
    const bounds = meshBoundsLocal(THREE, eyeSource, headBone, boneScale, inverse);
    const size = bounds.getSize(new THREE.Vector3());
    // Brown is eyes on some characters and eyes+brows on Bia; only trust it
    // when its height matches an eye box.
    if (eyeSource.region.material === 'Eye' || (eyeSource.region.material === 'Brown' && size.y < 0.032)) {
      anatomy.eyeY = (bounds.min.y + bounds.max.y) / 2;
      anatomy.eyeSpan = Math.max(0.030, (size.x - anatomy.eyeWidth) / 2);
      anatomy.eyeWidth = Math.min(0.030, Math.max(0.022, size.x / 4.6));
      anatomy.eyeHeight = Math.min(0.030, Math.max(0.022, size.y));
    }
  }

  const browSource = findOverlay(sources, (name, region) => {
    if (name === 'Eyebrows') return true;
    if (name !== 'Hair_Brown') return false;
    return region.vertexCount <= 140;
  });
  if (browSource) {
    const bounds = meshBoundsLocal(THREE, browSource, headBone, boneScale, inverse);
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
  if (options.skinColor == null) anchors.skinColor = sourceColorHex(headSource);
  if (browSource) anchors.browColor = sourceColorHex(browSource);

  // Replaced parts: the CC0 heads paint eyes and brows as small dark overlay
  // primitives. Hiding them lets the rig own eyes, brows and blinking instead
  // of stacking two pairs. Luiza's brows share the hair mesh, so her hair
  // index is filtered around the brow band instead.
  //
  // On a merged character the parts are not separate meshes anymore, so the
  // rig removes those triangles from the merged index and restores it on
  // dispose. Non-merged pieces keep the old per-mesh visibility behaviour so
  // raw GLB tests exercise the same calibration path.
  const hidden = [];
  const restores = [];
  const mergedFilters = new Map();
  const browBand = {
    innerX: 0.005,
    outerX: Math.max(0.078, anatomy.eyeSpan + 0.032),
    minY: anatomy.eyeY - 0.008,
    maxY: anatomy.eyeY + 0.030,
    minZ: eyeSurfaceZ - 0.016
  };

  function mergedFilter(mesh) {
    let entry = mergedFilters.get(mesh);
    if (entry) return entry;
    const index = mesh.geometry.index;
    if (!index) return null;
    entry = { index, removed: new Uint8Array(Math.floor(index.count / 3)) };
    mergedFilters.set(mesh, entry);
    return entry;
  }

  function removeSource(source) {
    if (source.merged) {
      const entry = mergedFilter(source.mesh);
      if (!entry) return;
      const from = Math.floor(source.region.indexStart / 3);
      const to = Math.floor((source.region.indexStart + source.region.indexCount) / 3);
      for (let triangle = from; triangle < to; triangle++) entry.removed[triangle] = 1;
      return;
    }
    hidden.push([source.mesh, source.mesh.visible]);
    source.mesh.visible = false;
  }

  function cullBrowBand(source) {
    const entry = source.merged ? mergedFilter(source.mesh) : null;
    const mesh = source.mesh;
    const local = localVertices(THREE, source, headBone, boneScale, inverse);
    const index = mesh.geometry.index;
    if (!index) return;
    const from = Math.floor(source.region.indexStart / 3);
    const to = Math.floor((source.region.indexStart + source.region.indexCount) / 3);
    const isBrow = triangle => {
      const ia = index.getX(triangle * 3) - source.region.vertexStart;
      const ib = index.getX(triangle * 3 + 1) - source.region.vertexStart;
      const ic = index.getX(triangle * 3 + 2) - source.region.vertexStart;
      const cx = (local[ia * 3] + local[ib * 3] + local[ic * 3]) / 3;
      const cy = (local[ia * 3 + 1] + local[ib * 3 + 1] + local[ic * 3 + 1]) / 3;
      const cz = (local[ia * 3 + 2] + local[ib * 3 + 2] + local[ic * 3 + 2]) / 3;
      return Math.abs(cx) > browBand.innerX && Math.abs(cx) < browBand.outerX &&
        cy > browBand.minY && cy < browBand.maxY && cz > browBand.minZ;
    };
    if (entry) {
      for (let triangle = from; triangle < to; triangle++) if (isBrow(triangle)) entry.removed[triangle] = 1;
      return;
    }
    const kept = [];
    for (let triangle = 0; triangle < Math.floor(index.count / 3); triangle++) {
      if (triangle >= from && triangle < to && isBrow(triangle)) continue;
      kept.push(index.getX(triangle * 3), index.getX(triangle * 3 + 1), index.getX(triangle * 3 + 2));
    }
    if (kept.length === index.count) return;
    mesh.geometry.setIndex(kept);
    restores.push(() => mesh.geometry.setIndex(index));
  }

  for (const source of sources) {
    if (!/head/i.test(source.region.mesh)) continue;
    const name = source.region.material;
    if (/^(eye|eyebrows|brown)$/i.test(name) ||
      (name === 'Hair_Brown' && source.region.vertexCount <= 140)) {
      removeSource(source);
    } else if (name === 'Hair_Brown') {
      cullBrowBand(source);
    }
  }
  for (const [mesh, entry] of mergedFilters) {
    const kept = [];
    const index = entry.index;
    for (let triangle = 0; triangle < entry.removed.length; triangle++) {
      if (entry.removed[triangle]) continue;
      kept.push(index.getX(triangle * 3), index.getX(triangle * 3 + 1), index.getX(triangle * 3 + 2));
    }
    mesh.geometry.setIndex(kept);
    restores.push(() => mesh.geometry.setIndex(index));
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
    for (const restore of restores) restore();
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


