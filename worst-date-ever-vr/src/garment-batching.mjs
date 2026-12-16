import { attributeKey } from './bedroom-prop-batching.mjs';

/**
 * Batched rendering for the resting (baked) soft-garment statics.
 *
 * A soft garment (sweater, socks, shirt, jacket, blazer) is a `SkinnedMesh`
 * while it hangs or is held; when every part of it comes to rest the physics
 * world bakes its pose into a static twin and drops skinning
 * (see `bakeGarment` in bedroom-physics.js). Those static twins all share the
 * `Surface-Weave` shader/uniforms and one weave texture source but differ in
 * tint (and slightly in roughness/strength), so each is otherwise drawn as its
 * own textured mesh — the largest remaining block of draw calls at night after
 * the stress scenario scatters them.
 *
 * Like `createPropBatches`, the source meshes stay in the graph (physics, grip,
 * container hiding keep working); only their rendering moves into a
 * `THREE.BatchedMesh` per material+layout. The tint is baked into a per-vertex
 * colour attribute so materials that differ only in colour share one canonical
 * material, exactly as `mergePropMaterials` does for flat props. A garment that
 * is picked up is removed from the batch (`restoreGarment`) and re-added when it
 * settles again.
 */

/** Layer reserved for source meshes drawn through a batched twin (matches prop batching). */
const GARMENT_SOURCE_LAYER = 30;

// Resting garments are bounded: five garments, ~63 static twins, ~37 k vertices
// and ~180 k indices in total. Allocate one generous batch per material and
// recycle the slots across bake/restore cycles (deleteGeometry + optimize).
const MAX_GEOMETRIES = 256;
const MAX_VERTICES = 65535; // <= 65535 keeps the batch's index buffer on Uint16
const MAX_INDICES = 262144;
const MAX_INSTANCES = 256;

export function createGarmentBatching(THREE, root) {
  root.updateMatrixWorld(true);
  const inverseRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const matrix = new THREE.Matrix4();

  // key -> { batch, byMesh: Map<mesh, { instanceId, geometryId }> }
  const batches = new Map();
  // mesh -> { entry, instanceId, geometryId }
  const records = new Map();

  const quant = value => Math.round(value * 100) / 100;

  function batchable(mesh) {
    if (!mesh.isMesh || mesh.isSkinnedMesh || mesh.isInstancedMesh) return false;
    if (Array.isArray(mesh.material)) return false;
    const material = mesh.material;
    if (!material || material.visible === false || material.transparent) return false;
    if (material.depthWrite === false) return false;
    if (material.isShaderMaterial || material.isRawShaderMaterial || material.isSpriteMaterial) return false;
    if (material.isMeshBasicMaterial && material.map) return false;
    return Boolean(mesh.geometry?.attributes?.position);
  }

  /**
   * Everything that determines how a material renders, except its colour: the
   * tint is baked into vertex colour so it can be shared. The `Surface-Weave`
   * materials differ only in tint, strength and roughness, all of which are
   * captured here (strength is tagged by the style pass as `wdeSurfaceStrength`).
   */
  function keyFor(material) {
    const map = material.map;
    return [
      material.type,
      map ? (map.source?.uuid ?? map.uuid) : '',
      material.wdeSurfaceStrength ?? '',
      quant(material.roughness),
      quant(material.metalness),
      material.side,
      material.flatShading ? 1 : 0,
      material.alphaTest,
      material.emissive?.getHexString?.() ?? '',
      material.toneMapped ? 1 : 0,
      material.fog ? 1 : 0
    ].join('|');
  }

  /** A white, vertex-colour twin of `source` that keeps its shader hooks. */
  function canonicalMaterial(source) {
    const material = source.clone();
    material.name = 'Batched garment ' + (source.name || source.type);
    material.color.setRGB(1, 1, 1);
    material.vertexColors = true;
    // `clone()` drops the shader hooks; carry them across so the shared
    // `bedroomSurface` program and its strength uniform keep applying.
    if (source.onBeforeCompile) material.onBeforeCompile = source.onBeforeCompile;
    if (source.onBeforeRender) material.onBeforeRender = source.onBeforeRender;
    if (source.customProgramCacheKey) material.customProgramCacheKey = source.customProgramCacheKey;
    return material;
  }

  function batchFor(mesh, material) {
    const key = `${keyFor(material)}|${attributeKey(mesh.geometry)}`;
    let entry = batches.get(key);
    if (entry) return entry;
    const batch = new THREE.BatchedMesh(MAX_GEOMETRIES, MAX_VERTICES, MAX_INDICES, canonicalMaterial(material));
    batch.name = `Batched garments (${material.name || material.type})`;
    batch.frustumCulled = false;
    batch.matrixAutoUpdate = false;
    batch.updateMatrix();
    batch.layers.mask = 0;
    batch.layers.enable(0);
    batch.receiveShadow = true;
    batch.castShadow = false;
    root.add(batch);
    entry = { batch, byMesh: new Map() };
    batches.set(key, entry);
    return entry;
  }

  /** Bake the material's tint into the geometry so the batch can share one material. */
  function bakeTint(geometry, material) {
    if (material.vertexColors || geometry.attributes.color) return;
    const position = geometry.attributes.position;
    const count = position.count;
    const { r, g, b } = material.color;
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      colors[i * 3] = r;
      colors[i * 3 + 1] = g;
      colors[i * 3 + 2] = b;
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  }

  /** Route a baked static twin into its material's batch. */
  function add(mesh) {
    if (!batchable(mesh)) return false;
    const material = mesh.material;
    bakeTint(mesh.geometry, material);
    mesh.updateWorldMatrix(true, true);
    matrix.multiplyMatrices(inverseRoot, mesh.matrixWorld);
    // Negatively scaled matrices are not supported by BatchedMesh; such a mesh
    // keeps its own draw.
    if (matrix.determinant() < 0) return false;
    let entry;
    try {
      entry = batchFor(mesh, material);
      const geometryId = entry.batch.addGeometry(mesh.geometry);
      const instanceId = entry.batch.addInstance(geometryId);
      entry.batch.setMatrixAt(instanceId, matrix);
      entry.batch.setVisibleAt(instanceId, visibleUnder(mesh, root));
      if (mesh.layers.mask & (1 << 27)) entry.batch.layers.enable(27);
      if (mesh.layers.mask & (1 << 26)) entry.batch.layers.enable(26);
      entry.byMesh.set(mesh, { instanceId, geometryId });
      records.set(mesh, { entry, instanceId, geometryId });
      entry.batch.visible = true;
    } catch (error) {
      console.warn('[wde] could not batch a garment', error?.message ?? error);
      return false;
    }
    mesh.layers.set(GARMENT_SOURCE_LAYER);
    return true;
  }

  /** Drop a removed static's instance and geometry from the batch. */
  function remove(mesh) {
    const record = records.get(mesh);
    if (!record) return;
    record.entry.batch.deleteGeometry(record.geometryId); // also deletes its instance
    records.delete(mesh);
    record.entry.byMesh.delete(mesh);
    // Reclaim the vertex/index space so repeated bake/restore cycles do not
    // exhaust the fixed buffer, and hide an emptied batch.
    if (record.entry.byMesh.size === 0) {
      record.entry.batch.visible = false;
      record.entry.batch.optimize();
    }
  }

  /** Reconcile instance visibility (container hiding toggles ancestor `.visible`). */
  function syncVisibility() {
    const visibleBatches = new Set();
    for (const [mesh, record] of records) {
      const visible = visibleUnder(mesh, root);
      record.entry.batch.setVisibleAt(record.instanceId, visible);
      if (visible) visibleBatches.add(record.entry.batch);
    }
    for (const { batch } of batches.values()) batch.visible = visibleBatches.has(batch);
  }

  /**
   * Refresh batched instance matrices for resting garments whose parent moved
   * (drawer trays, carried containers, wardrobe doors). Baked statics are
   * children of the prop, so their world matrix follows the physics object;
   * the BatchedMesh twin needs the same world matrix copied into it.
   */
  function syncObjects(objects) {
    if (!objects || !objects.size) return;
    for (const [mesh, record] of records) {
      let moved = false;
      for (let object = mesh; object; object = object.parent) {
        if (objects.has(object)) { moved = true; break; }
      }
      if (!moved) continue;
      mesh.updateWorldMatrix(true, false);
      matrix.multiplyMatrices(inverseRoot, mesh.matrixWorld);
      record.entry.batch.setMatrixAt(record.instanceId, matrix);
    }
  }

  function dispose() {
    for (const { batch } of batches.values()) { batch.removeFromParent(); batch.dispose?.(); }
    for (const mesh of records.keys()) mesh.layers.enable(0);
    batches.clear();
    records.clear();
  }

  return {
    add,
    remove,
    syncVisibility,
    syncObjects,
    dispose,
    get batches() { return batches.size; },
    get instances() { return records.size; },
    isDrawn: mesh => { const record = records.get(mesh); return record ? record.entry.batch.getVisibleAt(record.instanceId) : false; },
    isBatched: mesh => records.has(mesh)
  };
}

/** True when `mesh` and every ancestor up to (and including) `root` is visible. */
function visibleUnder(mesh, root) {
  if (mesh.parent === null) return false;
  for (let object = mesh; object; object = object.parent) {
    if (object.visible === false) return false;
    if (object === root) return true;
  }
  return false;
}
