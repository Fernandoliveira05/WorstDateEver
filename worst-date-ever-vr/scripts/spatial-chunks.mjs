// Spatial chunking for frustum culling (glTF Transform document transform).
//
// The venue rooms were exported as one primitive per material spanning the
// whole street or park: three.js culls per mesh, so a 250k-triangle room was
// drawn in full even with most of it behind the player. This splits each large
// primitive into compact spatial clusters (recursive median split of triangle
// centroids along the longest axis) as extra primitives of the same mesh and
// material. GLTFLoader turns each primitive into its own child mesh with its
// own bounding sphere, so three's (two-eye union) frustum test can skip the
// clusters out of view, and the venue's BatchedMesh pass merges same-material
// clusters back into one multi-draw with per-instance culling.
//
// Lossless: every triangle, vertex attribute and material is kept; vertices
// are only copied into the cluster that uses them.

const TRIANGLES = 4;

/**
 * @param {object} options
 * @param {(nodeName: string) => boolean} options.allow nodes whose meshes may be split
 * @param {number} [options.minTriangles=24000] only split primitives at least this big
 * @param {number} [options.targetTriangles=12000] cluster size
 */
export function spatialChunks({ allow, minTriangles = 24000, targetTriangles = 12000, report } = {}) {
  return document => {
    const root = document.getRoot();
    const users = new Map();
    for (const node of root.listNodes()) {
      const mesh = node.getMesh();
      if (!mesh) continue;
      if (!users.has(mesh)) users.set(mesh, []);
      users.get(mesh).push(node.getName());
    }
    const stats = { primitives: 0, chunks: 0 };
    for (const [mesh, names] of users) {
      if (!names.every(name => allow(name))) continue;
      for (const prim of mesh.listPrimitives()) {
        if (prim.getMode() !== TRIANGLES || !prim.getIndices()) continue;
        if (prim.getAttribute('JOINTS_0') || prim.listTargets().length) continue;
        const count = prim.getIndices().getCount() / 3;
        if (count < minTriangles) continue;
        const chunks = splitPrimitive(document, mesh, prim, targetTriangles);
        if (chunks > 1) { stats.primitives++; stats.chunks += chunks; }
      }
    }
    report?.(stats);
  };
}

function splitPrimitive(document, mesh, prim, target) {
  const indices = prim.getIndices().getArray();
  const position = prim.getAttribute('POSITION');
  const triangles = indices.length / 3;
  const centroid = new Float32Array(triangles * 3);
  const el = [0, 0, 0];
  for (let t = 0; t < triangles; t++) {
    for (let c = 0; c < 3; c++) {
      position.getElement(indices[t * 3 + c], el);
      centroid[t * 3] += el[0] / 3; centroid[t * 3 + 1] += el[1] / 3; centroid[t * 3 + 2] += el[2] / 3;
    }
  }
  // Recursive median split on the longest centroid axis.
  const clusters = [];
  const split = list => {
    if (list.length <= target) { clusters.push(list); return; }
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (const t of list) for (let a = 0; a < 3; a++) {
      const v = centroid[t * 3 + a];
      if (v < min[a]) min[a] = v;
      if (v > max[a]) max[a] = v;
    }
    const axis = [0, 1, 2].reduce((best, a) => (max[a] - min[a] > max[best] - min[best] ? a : best), 0);
    list.sort((a, b) => centroid[a * 3 + axis] - centroid[b * 3 + axis]);
    const half = list.length >> 1;
    split(list.slice(0, half));
    split(list.slice(half));
  };
  split(Array.from({ length: triangles }, (_, t) => t));
  if (clusters.length < 2) return 1;

  const semantics = prim.listSemantics();
  const attributes = semantics.map(semantic => prim.getAttribute(semantic));
  clusters.forEach((cluster, index) => {
    // Keep the original triangle order inside the cluster (vertex-cache order).
    cluster.sort((a, b) => a - b);
    const remap = new Map();
    const order = [];
    const local = new Uint32Array(cluster.length * 3);
    cluster.forEach((t, i) => {
      for (let c = 0; c < 3; c++) {
        const v = indices[t * 3 + c];
        let mapped = remap.get(v);
        if (mapped === undefined) { mapped = order.length; remap.set(v, mapped); order.push(v); }
        local[i * 3 + c] = mapped;
      }
    });
    const target = index === 0 ? prim : prim.clone();
    semantics.forEach((semantic, k) => {
      const source = attributes[k];
      const size = source.getElementSize();
      const array = source.getArray();
      const out = new array.constructor(order.length * size);
      order.forEach((v, i) => { for (let c = 0; c < size; c++) out[i * size + c] = array[v * size + c]; });
      target.setAttribute(semantic, document.createAccessor(source.getName()).setArray(out).setType(source.getType())
        .setNormalized(source.getNormalized()).setBuffer(source.getBuffer()));
    });
    const IndexArray = order.length > 65535 ? Uint32Array : Uint16Array;
    target.setIndices(document.createAccessor(prim.getIndices().getName()).setArray(IndexArray.from(local))
      .setType('SCALAR').setBuffer(prim.getIndices().getBuffer()));
    if (index > 0) mesh.addPrimitive(target);
  });
  return clusters.length;
}
