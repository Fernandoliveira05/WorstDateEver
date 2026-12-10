/**
 * Quest 2 draw-call budget: batch the bedroom's opaque meshes by material with
 * `THREE.BatchedMesh`.
 *
 * The bedroom keeps every prop as an independently simulated rigid body: the
 * source meshes stay exactly where the physics code, the grasp proxy and the
 * ray picker expect them. Only their rendering changes. Each source mesh is
 * moved to a private layer that no camera renders and becomes one (or, for a
 * multi-material mesh, several) instance of a batched mesh. The instance matrix
 * is copied from the source mesh's world matrix, so a held, thrown or broken
 * prop still follows its body; the source mesh keeps its original geometry,
 * material and visibility flags, so grabbing, breaking, key presses and
 * container hiding all keep working.
 *
 * Skinned, morphed, transparent and custom-shader meshes are left alone: they
 * either cannot be instanced or depend on per-mesh state (screen swaps, cloth
 * shaders, glass sorting).
 */

/** Groups of `organizeBedroomObjects` that are safe to batch. */
export const BATCHABLE_GROUPS = Object.freeze([
  'Static bedroom meshes',
  'Door and drawers',
  'Loose props',
  'Objetos do guia do quarto',
  'Clothing and bedding',
  'Phone and preparation',
  'Window and mirror',
  'Neighborhood meshes',
  'Exterior effects'
]);

/** Layer reserved for source meshes that are drawn through a batched twin. */
export const BATCHED_SOURCE_LAYER = 30;

const TEXTURE_SLOTS = Object.freeze(['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap',
  'alphaMap', 'bumpMap', 'displacementMap', 'lightMap', 'envMap', 'specularMap', 'gradientMap']);

/**
 * A stable key for materials that can share one batched draw. The key covers
 * every property three uses to pick a program and the visual inputs three feeds
 * it, so two meshes with the same key look identical. Anything animated per
 * material (custom shader hooks, emissive effects, canvas screens) is refused;
 * those are not safely shareable through a canonical material.
 * @returns {string|null} null when the material must stay on its own mesh
 */
export function materialSignature(material) {
  if (!material || material.visible === false || material.transparent) return null;
  if (material.depthWrite === false) return null;
  if (material.isShaderMaterial || material.isSpriteMaterial || material.isRawShaderMaterial) return null;
  // Canvas textures (phone screen, monitor, laptop LCD) are swapped per mesh.
  if (material.isMeshBasicMaterial && material.map) return null;
  const parts = [
    material.type, material.vertexColors, material.flatShading, material.side, material.alphaTest,
    material.depthWrite, material.depthTest, material.blending, material.toneMapped, material.fog,
    material.wireframe, material.opacity,
    material.color?.getHexString?.() ?? '',
    material.emissive?.getHexString?.() ?? '',
    material.emissiveIntensity ?? '',
    material.roughness ?? '',
    material.metalness ?? ''
  ];
  for (const slot of TEXTURE_SLOTS) parts.push(material[slot]?.uuid ?? '');
  // A material with custom shader hooks (the procedural bedroom "Surface"
  // paints) or per-object userData may carry state that is not described by
  // its serialisable fields. Batch it only against itself: every instance then
  // shares the very same material object, so its uniforms keep applying.
  const stateful = Object.hasOwn(material, 'onBeforeCompile') ||
    Object.hasOwn(material, 'customProgramCacheKey') ||
    Object.keys(material.userData ?? {}).length > 0;
  if (stateful) parts.unshift(`stateful:${material.uuid}`);
  return parts.join('|');
}

export const attributeKey = geometry => {
  const names = Object.keys(geometry.attributes).sort();
  return names.map(name => {
    const attribute = geometry.attributes[name];
    return `${name}:${attribute.itemSize}:${attribute.normalized ? 1 : 0}`;
  }).join(',') + (geometry.index ? '|indexed' : '|raw');
};

const verticesOf = geometry => {
  const index = geometry.index;
  return index ? index.count : (geometry.attributes.position?.count ?? 0);
};

/** Build the sub-geometry of one `geometry.groups` entry, keeping the source
 * attribute arrays alive (BatchedMesh copies them) and slicing the index only.
 * Multi-material GLB meshes use one group per material: batching needs one
 * geometry per group, otherwise every group would share the first material. */
function groupGeometry(THREE, geometry, group) {
  const copy = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(geometry.attributes)) {
    copy.setAttribute(name, attribute);
  }
  if (geometry.index) {
    const index = geometry.index.array;
    copy.setIndex(new THREE.BufferAttribute(index.slice(group.start, group.start + group.count), 1));
  } else {
    // Non-indexed groups address vertices, not indices: emit a sequential
    // index for the slice so BatchedMesh has one uniform layout to draw.
    const start = group.start, count = group.count;
    const index = new Uint32Array(count);
    for (let i = 0; i < count; i++) index[i] = start + i;
    copy.setIndex(new THREE.BufferAttribute(index, 1));
  }
  return copy;
}

/**
 * Batch every eligible mesh under the named groups of `root`.
 *
 * @param {object} THREE three namespace (A-Frame's copy is passed in)
 * @param {object} root bedroom root that all meshes live under
 * @param {object} options
 * @param {string[]} options.groups group names to scan
 * @param {(mesh: object) => boolean} options.exclude meshes that must keep rendering themselves
 * @param {number} options.minInstances only build a batch when it saves a draw
 * @returns {{batches:number, instances:number, meshes:number, materials:number, update:Function, syncVisibility:Function, dispose:Function}}
 */
export function createPropBatches(THREE, root, {
  groups = null,
  exclude = () => false,
  minInstances = 2,
  hiddenLayer = BATCHED_SOURCE_LAYER
} = {}) {
  root.updateMatrixWorld(true);
  const inverseRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const lastRoot = new THREE.Matrix4().copy(root.matrixWorld);

  /** @type {Array<{ mesh: object, geometry: object, material: object, key: string, signature: string }>} */
  const items = [];
  const candidates = new Set();

  const visit = mesh => {
    if (!mesh.isMesh || mesh.isSkinnedMesh || mesh.isInstancedMesh) return;
    if (!mesh.geometry?.attributes?.position) return;
    if (Object.keys(mesh.geometry.morphAttributes ?? {}).length) return;
    if (mesh.renderOrder !== 0 || exclude(mesh) || optedOut(mesh)) return;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    if (!materials.length || materials.some(material => materialSignature(material) === null)) return;
    candidates.add(mesh);
    if (Array.isArray(mesh.material)) {
      const geometryGroups = mesh.geometry.groups ?? [];
      if (!geometryGroups.length) {
        candidates.delete(mesh);
        return;
      }
      for (const group of geometryGroups) {
        const material = mesh.material[group.materialIndex];
        if (!material) { candidates.delete(mesh); return; }
        const signature = materialSignature(material);
        if (signature === null) { candidates.delete(mesh); return; }
        items.push({ mesh, geometry: groupGeometry(THREE, mesh.geometry, group), material, signature,
          key: `${signature}|${attributeKey(mesh.geometry)}` });
      }
      return;
    }
    const signature = materialSignature(mesh.material);
    items.push({ mesh, geometry: mesh.geometry, material: mesh.material, signature,
      key: `${signature}|${attributeKey(mesh.geometry)}` });
  };

  for (const name of groups ?? []) {
    const group = root.getObjectByName(name);
    if (group) group.traverse(visit);
  }
  if (!groups) root.traverse(visit);

  const byKey = new Map();
  for (const item of items) {
    if (!byKey.has(item.key)) byKey.set(item.key, []);
    byKey.get(item.key).push(item);
  }

  // A mesh is only hidden from the camera when *all* of its groups made it into
  // a batch. A lone unique material stays on its own mesh instead of vanishing.
  const batchedKeys = new Set([...byKey].filter(([, list]) => list.length >= minInstances).map(([key]) => key));

  const batches = [];
  const records = [];
  const createdKeys = new Set();
  const matrix = new THREE.Matrix4();
  const local = new THREE.Matrix4();
  const meshBatched = new Map();

  for (const [key, list] of byKey) {
    if (!batchedKeys.has(key)) continue;
    const geometryIds = new Map();
    let maxVertices = 0, maxIndices = 0, indexed = false;
    for (const item of list) {
      if (geometryIds.has(item.geometry)) continue;
      const position = item.geometry.attributes.position;
      if (!position) continue;
      geometryIds.set(item.geometry, null);
      maxVertices += position.count;
      if (item.geometry.index) { maxIndices += item.geometry.index.count; indexed = true; }
    }
    if (!geometryIds.size || maxVertices === 0) continue;
    let batch;
    try {
      batch = new THREE.BatchedMesh(list.length, maxVertices, indexed ? maxIndices : Math.max(1, maxVertices), list[0].material);
    } catch (error) {
      if (typeof console !== 'undefined') console.warn('[wde] could not batch a bedroom material', error?.message ?? error);
      continue;
    }
    batch.name = `Batched props (${list.length}) ${list[0].material.name || list[0].material.type}`;
    batch.frustumCulled = false;
    batch.matrixAutoUpdate = false;
    batch.updateMatrix();
    batch.layers.mask = 0;
    batch.layers.enable(0);
    batch.receiveShadow = list.some(item => item.mesh.receiveShadow);
    batch.castShadow = false;
    for (const item of list) {
      if (!geometryIds.has(item.geometry) || geometryIds.get(item.geometry) == null) {
        geometryIds.set(item.geometry, batch.addGeometry(item.geometry));
      }
      const instanceId = batch.addInstance(geometryIds.get(item.geometry));
      const owner = item.mesh;
      // Negatively scaled matrices are not supported by BatchedMesh. Such a
      // mesh (none in the bedroom today) keeps its own draw.
      if (matrix.multiplyMatrices(inverseRoot, owner.matrixWorld).determinant() < 0) {
        batch.setVisibleAt(instanceId, false);
        meshBatched.set(owner, false);
        records.push({ mesh: owner, item, batch, instanceId, visible: false, batched: false });
        continue;
      }
      if (owner.layers.mask & (1 << 27)) batch.layers.enable(27);
      if (owner.layers.mask & (1 << 26)) batch.layers.enable(26);
      local.multiplyMatrices(inverseRoot, owner.matrixWorld);
      batch.setMatrixAt(instanceId, local);
      const visible = visibleUnder(owner, root);
      batch.setVisibleAt(instanceId, visible);
      records.push({ mesh: owner, item, batch, instanceId, visible, batched: true,
        last: new Float32Array(local.elements) });
    }
    if (!batch.instanceCount) { batch.dispose?.(); continue; }
    batches.push(batch);
    createdKeys.add(key);
    batch.visible = records.some(record => record.batch === batch && record.visible);
  }

  // Only hide a source mesh once every one of its groups actually landed in a
  // live batch. A batch that failed to allocate must not swallow the mesh.
  for (const item of items) {
    const ok = createdKeys.has(item.key);
    const all = meshBatched.get(item.mesh) ?? true;
    meshBatched.set(item.mesh, all && ok);
  }
  for (const record of records) {
    if (!record.batched) continue;
    if (meshBatched.get(record.mesh) !== false) continue;
    record.batched = false;
    record.visible = false;
    record.batch.setVisibleAt(record.instanceId, false);
  }

  // Everything whose groups all landed in a batch leaves the camera layers.
  // The source objects stay in the graph (raycast, physics, animations).
  let hiddenMeshes = 0;
  for (const mesh of candidates) {
    if (meshBatched.get(mesh) !== true) continue;
    mesh.layers.set(hiddenLayer);
    hiddenMeshes++;
  }
  for (const batch of batches) root.add(batch);

  function isVisible(mesh) {
    // A fracture piece handed to the fragment batches is drawn there.
    if (mesh.userData.fragmentBatched) return false;
    return visibleUnder(mesh, root);
  }

  let visibleInstances = 0;

  // Reverse index: source object -> the records whose mesh is that object or a
  // descendant. The physics tick reports the objects whose matrixWorld changed
  // this frame, and syncObjects re-syncs exactly those instances instead of
  // walking all of them.
  const recordsByObject = new Map();
  for (const record of records) {
    if (!record.batched) continue;
    for (let object = record.mesh; object; object = object.parent) {
      let list = recordsByObject.get(object);
      if (!list) { list = []; recordsByObject.set(object, list); }
      list.push(record);
      if (object === root) break;
    }
  }

  function refreshRoot() {
    // The bedroom root moves only when the whole room is re-staged; keep the
    // batch local frame in sync if it did.
    if (!lastRoot.equals(root.matrixWorld)) {
      lastRoot.copy(root.matrixWorld);
      inverseRoot.copy(root.matrixWorld).invert();
    }
  }

  function syncRecord(record) {
    if (!record.batched) return;
    local.multiplyMatrices(inverseRoot, record.mesh.matrixWorld);
    record.batch.setMatrixAt(record.instanceId, local);
    if (record.last === undefined) record.last = new Float32Array(local.elements);
    else record.last.set(local.elements);
  }

  /**
   * Re-sync only the instances under the given objects (the awake/moved set).
   * Visibility is deliberately left to `syncVisibility`, which the container
   * hiding and exterior toggles call when something actually shows or hides.
   */
  function syncObjects(objects) {
    refreshRoot();
    const touched = new Set();
    for (const object of objects ?? []) {
      const list = recordsByObject.get(object);
      if (!list) continue;
      for (const record of list) {
        if (touched.has(record)) continue;
        touched.add(record);
        syncRecord(record);
      }
    }
  }

  function syncVisibility() {
    const visibleBatches = new Set();
    visibleInstances = 0;
    for (const record of records) {
      if (!record.batched) { record.batch.setVisibleAt(record.instanceId, false); continue; }
      const visible = isVisible(record.mesh);
      if (visible !== record.visible) {
        record.visible = visible;
        record.batch.setVisibleAt(record.instanceId, visible);
      }
      if (visible) { visibleBatches.add(record.batch); visibleInstances++; }
    }
    for (const batch of batches) batch.visible = visibleBatches.has(batch);
  }

  function update() {
    refreshRoot();
    for (const record of records) {
      if (!record.batched) continue;
      const source = record.mesh.matrixWorld.elements;
      const changed = record.last === undefined || !sameElements(record.last, source);
      if (changed) {
        local.multiplyMatrices(inverseRoot, record.mesh.matrixWorld);
        record.batch.setMatrixAt(record.instanceId, local);
        if (record.last === undefined) record.last = new Float32Array(local.elements);
        else record.last.set(local.elements);
      }
    }
    syncVisibility();
  }

  function dispose() {
    for (const batch of batches) { batch.removeFromParent(); batch.dispose?.(); }
    for (const mesh of candidates) mesh.layers.enable(0);
  }

  // Initial matrices/visibility: setup happens before the first frame, so the
  // closed drawers' contents are hidden from frame one.
  syncVisibility();

  return {
    batches: batches.length,
    instances: records.filter(record => record.batched).length,
    meshes: hiddenMeshes,
    materials: new Set(items.map(item => item.signature)).size,
    get visibleInstances() { return visibleInstances; },
    update,
    syncObjects,
    syncVisibility,
    /** Whether `mesh` is currently drawn through a batch instance (QA). */
    isDrawn: mesh => records.some(record => record.mesh === mesh && record.batched
      && record.batch.getVisibleAt(record.instanceId)),
    /** Whether `mesh` has a batch instance at all (QA). */
    isBatched: mesh => records.some(record => record.mesh === mesh && record.batched),
    dispose,
    meshList: batches
  };
}

const sameElements = (a, b) => {
  for (let i = 0; i < 16; i++) if (a[i] !== b[i]) return false;
  return true;
};

/** True when `mesh` and every ancestor up to (and including) `root` is visible. */
/** True when the mesh or an ancestor opts out of batching (`userData.noBatch`). */
export function optedOut(mesh) {
  for (let object = mesh; object; object = object.parent) if (object.userData?.noBatch) return true;
  return false;
}

function visibleUnder(mesh, root) {
  if (mesh.parent === null) return false;
  for (let object = mesh; object; object = object.parent) {
    if (object.visible === false) return false;
    if (object === root) return true;
  }
  return false;
}
