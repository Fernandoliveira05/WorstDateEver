import { materialSignature, attributeKey } from './bedroom-prop-batching.mjs';

/**
 * Batched rendering for the breakable debris fragments.
 *
 * Every broken prop spawns a handful of shards, keys or glass triangles; each
 * is a real rigid body and its own mesh, so a burst of breaks adds ~35-45 draw
 * calls. Like `createPropBatches`, the source meshes stay in the graph (the
 * physics tick moves them and the picker still sees them), but they render
 * through one `THREE.BatchedMesh` per material signature. The instance matrix
 * is copied from the source mesh's world matrix while its body is awake; a
 * settled fragment freezes its instance and a removed one is hidden.
 */

const FRAGMENT_LAYER = 30; // shared private layer (matches prop batching)

// Fragments are small (16-340 triangles each) and bounded in number; allocate
// one generous batch per material up front instead of growing it dynamically.
const MAX_GEOMETRIES = 128;
const MAX_VERTICES = 96_000;
const MAX_INDICES = 144_000;
const MAX_INSTANCES = 128;

export function createFragmentBatching(THREE, root) {
  root.updateMatrixWorld(true);
  const inverseRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const matrix = new THREE.Matrix4();

  // signature -> { batch, byMesh: Map<mesh, instanceId> }
  const batches = new Map();
  // mesh -> { entry, instanceId }
  const records = new Map();

  function batchFor(signature, material) {
    let entry = batches.get(signature);
    if (entry) return entry;
    const batch = new THREE.BatchedMesh(MAX_GEOMETRIES, MAX_VERTICES, MAX_INDICES, material);
    batch.name = 'Fragmentos ' + (material.name || material.type);
    batch.frustumCulled = false;
    batch.matrixAutoUpdate = false;
    batch.updateMatrix();
    batch.layers.enable(0);
    batch.receiveShadow = true;
    // Debris never casts a shadow (it is tiny and off the mirror layer): keep it
    // out of both the shadow pass and the mirror's reduced reflection set.
    batch.castShadow = false;
    root.add(batch);
    entry = { batch, byMesh: new Map() };
    batches.set(signature, entry);
    return entry;
  }

  /** Route every mesh of a newly spawned fragment into its material's batch. */
  function add(object) {
    object.updateMatrixWorld(true, true);
    object.traverse(mesh => {
      if (!mesh.isMesh || records.has(mesh)) return;
      const signature = materialSignature(mesh.material);
      if (signature === null) return;
      // Key by geometry layout as well as material: the material-merge pass
      // bakes flat colours into a `color` attribute on *shared* geometries,
      // so two fragments with the same material signature can still carry
      // different attribute sets. BatchedMesh refuses to mix them, so give
      // each layout its own batch (mirrors `createPropBatches`).
      const entry = batchFor(`${signature}|${attributeKey(mesh.geometry)}`, mesh.material);
      const geometryId = entry.batch.addGeometry(mesh.geometry);
      const instanceId = entry.batch.addInstance(geometryId);
      matrix.multiplyMatrices(inverseRoot, mesh.matrixWorld);
      entry.batch.setMatrixAt(instanceId, matrix);
      entry.batch.setVisibleAt(instanceId, true);
      entry.byMesh.set(mesh, instanceId);
      records.set(mesh, { entry, instanceId });
      entry.batch.visible = true;
      mesh.layers.set(FRAGMENT_LAYER);
      // The bedroom prop batches skip meshes owned here, so a fracture piece
      // that used to be a resting part of its prop is never drawn twice.
      mesh.userData.fragmentBatched = true;
    });
  }

  /** Update the instances for fragments whose body moved this tick. */
  function sync(objects) {
    const touched = new Set();
    for (const object of objects ?? []) {
      object.traverse(mesh => {
        const record = records.get(mesh);
        if (!record || touched.has(record)) return;
        touched.add(record);
        matrix.multiplyMatrices(inverseRoot, mesh.matrixWorld);
        record.entry.batch.setMatrixAt(record.instanceId, matrix);
      });
    }
  }

  /** Drop a removed fragment's instances from the batches. */
  function remove(object) {
    object.traverse(mesh => {
      const record = records.get(mesh);
      if (!record) return;
      record.entry.batch.setVisibleAt(record.instanceId, false);
      records.delete(mesh);
      record.entry.byMesh.delete(mesh);
      mesh.userData.fragmentBatched = false;
      // An emptied batch is one more draw call for zero triangles; hide it so
      // the renderer skips it until a new fragment reuses the material.
      if (record.entry.byMesh.size === 0) record.entry.batch.visible = false;
    });
  }

  return { add, sync, remove, count: () => batches.size };
}
