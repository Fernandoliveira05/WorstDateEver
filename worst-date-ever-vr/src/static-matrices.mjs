import { mergeGeometries as mergeThreeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Runtime helpers that keep three.js from paying for static scenery every
 * frame. They accept the caller's THREE instance so the app keeps using the
 * same module instance as A-Frame.
 */

/**
 * Stop three.js from recomposing the local matrix of every static node.
 *
 * Every frame `Object3D.updateMatrixWorld` multiplies each object's position,
 * rotation and scale into a Matrix4. In a bedroom with hundreds of authored
 * nodes (and a venue with hundreds of boxes) most of those nodes never move,
 * so the compose step is pure overhead. Freezing them once keeps the matrix
 * (and therefore matrixWorld) cached.
 *
 * `dynamic` lists the objects whose own local transform is animated later.
 * By default the whole dynamic subtree is skipped. Pass
 * `skipSubtrees: false` when `dynamic` already enumerates every animated
 * descendant, so static children of a moving prop can still be frozen.
 *
 * @returns {{ frozen: number, skipped: number }}
 */
export function freezeStaticTransforms(root, { dynamic = [], includeRoot = false, skipSubtrees = true } = {}) {
  if (!root) return { frozen: 0, skipped: 0 };
  const moving = dynamic instanceof Set ? dynamic : new Set(dynamic);
  let frozen = 0;
  let skipped = 0;
  root.updateMatrixWorld(true);
  const visit = object => {
    if (moving.has(object)) {
      skipped++;
      if (skipSubtrees) return;
    } else if (object !== root || includeRoot) {
      // Bake the current local transform before disabling the update flag.
      object.updateMatrix();
      object.matrixAutoUpdate = false;
      frozen++;
    }
    for (const child of object.children ?? []) visit(child);
  };
  visit(root);
  root.updateMatrixWorld(true);
  return { frozen, skipped };
}

/**
 * A float, non-interleaved copy of `geometry`. GLBs packed with meshopt /
 * KHR_mesh_quantization store positions, normals and UVs as normalized
 * integers (often interleaved); applyMatrix4 writes metres back into those
 * integer arrays, which shredded the picnic props into shards. Reading through
 * getX/Y/Z/W denormalizes, so the copy holds real values.
 */
function floatGeometry(THREE, geometry) {
  const copy = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(geometry.attributes)) {
    const size = attribute.itemSize;
    let array;
    // Plain Float32 attributes (the procedural venue boxes) need no
    // denormalizing: one bulk copy instead of four getter calls per vertex.
    if (!attribute.isInterleavedBufferAttribute && !attribute.normalized &&
        attribute.array instanceof Float32Array) {
      array = attribute.array.slice(0, attribute.count * size);
    } else {
      array = new Float32Array(attribute.count * size);
      const read = ['getX', 'getY', 'getZ', 'getW'];
      for (let i = 0; i < attribute.count; i++) {
        for (let k = 0; k < size; k++) array[i * size + k] = attribute[read[k]](i);
      }
    }
    copy.setAttribute(name, new THREE.BufferAttribute(array, size));
  }
  if (geometry.index) copy.setIndex(Array.from(geometry.index.array.subarray?.(0, geometry.index.count) ?? geometry.index.array));
  for (const group of geometry.groups) copy.addGroup(group.start, group.count, group.materialIndex);
  return copy;
}

/** Mirrored meshes rely on three flipping the front face; baked copies must flip their winding. */
function flipWinding(geometry) {
  if (geometry.index) {
    const index = geometry.index.array;
    for (let i = 0; i + 2 < index.length; i += 3) {
      const swap = index[i + 1]; index[i + 1] = index[i + 2]; index[i + 2] = swap;
    }
    geometry.index.needsUpdate = true;
    return;
  }
  for (const attribute of Object.values(geometry.attributes)) {
    const size = attribute.itemSize, array = attribute.array;
    for (let i = 0; i + 2 < attribute.count; i += 3) {
      for (let k = 0; k < size; k++) {
        const a = (i + 1) * size + k, b = (i + 2) * size + k;
        const swap = array[a]; array[a] = array[b]; array[b] = swap;
      }
    }
    attribute.needsUpdate = true;
  }
}

function geometrySignature(geometry) {
  const attributes = Object.keys(geometry.attributes ?? {}).sort().map(name => {
    const attribute = geometry.attributes[name];
    return `${name}:${attribute.itemSize}`;
  });
  return `${geometry.index ? 'indexed' : 'raw'}|${attributes.join(',')}`;
}

/**
 * Batch static meshes that share a material into one draw call.
 *
 * Venue architecture and furniture are built from hundreds of small boxes
 * that reuse a handful of materials. Each box is its own draw call today.
 * This walks a subtree that is known to be static, bakes each mesh world
 * matrix into a copy of its geometry, merges the copies per material, and
 * replaces the originals with one mesh per material.
 *
 * Meshes that animate on their own (props, characters) must not be passed
 * here. Transparent, skinned, instanced and morphed meshes are left alone.
 *
 * @returns {{ before: number, after: number, merged: number }}
 */
function collectStaticBatches(root, min, exclude) {
  root.updateWorldMatrix(true, true);
  const groups = new Map();
  const meshes = [];
  root.traverse(object => {
    if (!object.isMesh || object.isSkinnedMesh || object.isInstancedMesh) return;
    if (exclude?.(object)) return;
    const material = object.material;
    if (!material || Array.isArray(material) || material.visible === false) return;
    if (material.transparent || material.depthWrite === false) return;
    const geometry = object.geometry;
    if (!geometry?.attributes?.position) return;
    if (Object.keys(geometry.morphAttributes ?? {}).length) return;
    meshes.push(object);
    const key = `${material.uuid}|${geometrySignature(geometry)}`;
    let group = groups.get(key);
    if (!group) { group = { material, meshes: [] }; groups.set(key, group); }
    group.meshes.push(object);
  });
  return { meshes, groups: [...groups.values()].filter(group => group.meshes.length >= min) };
}

function finishBatch(THREE, root, inverseRoot, { material, meshes: list }, mergeGeometries, matrix) {
  const copies = [];
  let receiveShadow = false;
  for (const mesh of list) {
    // World transform relative to the batching root.
    matrix.multiplyMatrices(inverseRoot, mesh.matrixWorld);
    const copy = floatGeometry(THREE, mesh.geometry).applyMatrix4(matrix);
    if (matrix.determinant() < 0) flipWinding(copy);
    copies.push(copy);
    if (mesh.receiveShadow) receiveShadow = true;
  }
  let geometry;
  try {
    geometry = mergeGeometries(copies, false);
  } catch {
    geometry = null;
  }
  if (!geometry) {
    for (const copy of copies) copy.dispose();
    return 0;
  }
  const batched = new THREE.Mesh(geometry, material);
  batched.name = `Batched ${material.name || 'material'} (${list.length})`;
  batched.receiveShadow = receiveShadow;
  batched.castShadow = false;
  // Preserve render layers of the merged sources (the bedroom mirror and the
  // stereo cubemap rely on layer 27; losing it leaves reflected walls black).
  let layerMask = 0;
  for (const mesh of list) layerMask |= mesh.layers.mask;
  batched.layers.mask = layerMask;
  batched.matrixAutoUpdate = false;
  batched.updateMatrix();
  root.add(batched);
  for (const mesh of list) mesh.removeFromParent();
  for (const copy of copies) copy.dispose();
  return list.length;
}

export function batchStaticMeshes(THREE, root, { min = 4, exclude = null, merge = null } = {}) {
  if (!root) return { before: 0, after: 0, merged: 0 };
  const mergeGeometries = merge ?? mergeThreeGeometries;
  if (typeof mergeGeometries !== 'function') return { before: 0, after: 0, merged: 0 };
  const { meshes, groups } = collectStaticBatches(root, min, exclude);
  const inverseRoot = root.matrixWorld.clone().invert();
  let merged = 0;
  let batches = 0;
  const matrix = new THREE.Matrix4();
  for (const group of groups) {
    const count = finishBatch(THREE, root, inverseRoot, group, mergeGeometries, matrix);
    if (!count) continue;
    merged += count;
    batches++;
  }
  root.updateMatrixWorld(true);
  const before = meshes.length;
  return { before, after: before - merged + batches, merged, batches };
}

/**
 * Same as batchStaticMeshes, but yields to the event loop every few
 * milliseconds so batching a venue's architecture does not block a frame.
 */
export async function batchStaticMeshesAsync(THREE, root, {
  min = 4, exclude = null, merge = null, nextSlice = () => new Promise(resolve => setTimeout(resolve, 0)),
  sliceMs = 3, maxGroupMeshes = 40,
  now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())
} = {}) {
  if (!root) return { before: 0, after: 0, merged: 0 };
  const mergeGeometries = merge ?? mergeThreeGeometries;
  if (typeof mergeGeometries !== 'function') return { before: 0, after: 0, merged: 0 };
  const { meshes, groups } = collectStaticBatches(root, min, exclude);
  const inverseRoot = root.matrixWorld.clone().invert();
  let merged = 0;
  let batches = 0;
  const matrix = new THREE.Matrix4();
  let sliceStart = now();
  for (const { material, meshes: all } of groups) {
    // Merge long same-material runs in chunks: one huge merged geometry is a
    // single un-splittable buffer upload (and one long merge task); a couple
    // of extra draw calls keep each upload small.
    for (let start = 0; start < all.length; start += maxGroupMeshes) {
      const list = all.slice(start, start + maxGroupMeshes);
      const copies = [];
      let receiveShadow = false;
      for (const mesh of list) {
        if (now() - sliceStart >= sliceMs) {
          await nextSlice();
          sliceStart = now();
        }
        matrix.multiplyMatrices(inverseRoot, mesh.matrixWorld);
        const copy = floatGeometry(THREE, mesh.geometry).applyMatrix4(matrix);
        if (matrix.determinant() < 0) flipWinding(copy);
        copies.push(copy);
        if (mesh.receiveShadow) receiveShadow = true;
      }
      if (now() - sliceStart >= sliceMs) {
        await nextSlice();
        sliceStart = now();
      }
      let geometry;
      try {
        geometry = mergeGeometries(copies, false);
      } catch {
        geometry = null;
      }
      if (!geometry) {
        for (const copy of copies) copy.dispose();
        continue;
      }
      const batched = new THREE.Mesh(geometry, material);
      batched.name = `Batched ${material.name || 'material'} (${list.length})`;
      batched.receiveShadow = receiveShadow;
      batched.castShadow = false;
      let layerMask = 0;
      for (const mesh of list) layerMask |= mesh.layers.mask;
      batched.layers.mask = layerMask;
      batched.matrixAutoUpdate = false;
      batched.updateMatrix();
      root.add(batched);
      for (const mesh of list) mesh.removeFromParent();
      for (const copy of copies) copy.dispose();
      merged += list.length;
      batches++;
    }
  }
  root.updateMatrixWorld(true);
  const before = meshes.length;
  return { before, after: before - merged + batches, merged, batches };
}
