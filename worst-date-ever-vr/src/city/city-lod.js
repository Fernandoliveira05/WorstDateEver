// View-dependent detail for the city statics.
//
// From the bedroom the city is only ever seen through one window. `window`
// detail drops the small parts of far geometry (window frames, sills, rooftop
// clutter, props) from each chunk's index buffer: every connected piece is
// measured once and kept only if it is big enough for its distance from the
// window. The chunks are flat-shaded merges of hundreds of small pieces, which
// edge-collapse simplifiers cannot reduce (every face is its own island), so
// pruning whole pieces is both cheaper and cleaner. `full` detail swaps the
// original indices back (the opening flight, exterior scenes). Swapping is
// just `geometry.setIndex`, so it can happen between two frames.

/** Minimum piece size (bounding-box diagonal, metres) kept at a distance. */
export function minimumPieceSize(distance) {
  return distance < 18 ? 0 : distance < 35 ? .45 : distance < 60 ? 1.1 : 2;
}

/**
 * Keep/drop decision for one GPU-instanced small asset, matching the static
 * piece-size rule above (so trees/poles stay, while distant small bins and roof
 * clutter are dropped in the bedroom `window` detail).
 * @param {number[]} instance [x, y, z, yaw, scale, r, g, b]
 * @param {number} diagonal prototype bounding-box diagonal (metres)
 * @param {number[]} eye viewpoint
 */
export function keepInstance(instance, diagonal, eye, minimum = minimumPieceSize, view = null) {
  const scale = instance[4] ?? 1;
  const dx = instance[0] - eye[0], dy = instance[1] - eye[1], dz = instance[2] - eye[2];
  if (diagonal * scale < minimum(Math.hypot(dx, dy, dz))) return false;
  if (!view) return true;
  const fx = view.dirX ?? 0, fz = view.dirZ ?? 1;
  const forward = dx * fx + dz * fz;
  if (forward < (view.minForward ?? 0)) return false;
  const dist = Math.hypot(dx, dz);
  if (dist > (view.maxDistance ?? Infinity)) return false;
  const side = Math.abs(dx * fz - dz * fx);
  return side <= (view.halfWidth ?? 12) + Math.max(0, forward) * (view.spread ?? .9);
}

/**
 * Order the instances of one prototype so the ones kept at `eye` come first;
 * the caller draws only the first `count` instances in `window` detail.
 * @returns {{order: Uint32Array, count: number}}
 */
export function pruneInstances(instances, diagonal, eye, minimum = minimumPieceSize, view = null) {
  const keep = [], drop = [];
  for (let i = 0; i < instances.length; i++) {
    (keepInstance(instances[i], diagonal, eye, minimum, view) ? keep : drop).push(i);
  }
  return { order: Uint32Array.from([...keep, ...drop]), count: keep.length };
}

/** Generous cone of the bedroom window view (city local +z from the sill). */
export const WINDOW_INSTANCE_VIEW = Object.freeze({
  dirX: 0, dirZ: 1, minForward: -1.0, maxDistance: 88, halfWidth: 8, spread: .9
});

/**
 * Indices of the triangles to keep (pure: testable without THREE).
 * @param {ArrayLike<number>} index triangle indices
 * @param {Float32Array} world world-space positions (xyz per vertex)
 * @param {number[]} eye viewpoint
 * @param {(distance: number) => number} [minimum]
 */
export function prunePieces(index, world, eye, minimum = minimumPieceSize) {
  const vertexCount = world.length / 3;
  // Weld coincident positions (flat shading splits them) so a box is one piece.
  const canonical = new Int32Array(vertexCount);
  const seen = new Map();
  for (let v = 0; v < vertexCount; v++) {
    const key = `${Math.round(world[v * 3] * 500)},${Math.round(world[v * 3 + 1] * 500)},${Math.round(world[v * 3 + 2] * 500)}`;
    const id = seen.get(key);
    if (id === undefined) { seen.set(key, v); canonical[v] = v; } else canonical[v] = id;
  }
  const parent = new Int32Array(vertexCount).map((_, i) => i);
  const find = v => { while (parent[v] !== v) { parent[v] = parent[parent[v]]; v = parent[v]; } return v; };
  for (let t = 0; t < index.length; t += 3) {
    const a = find(canonical[index[t]]), b = find(canonical[index[t + 1]]);
    if (a !== b) parent[b] = a;
    const r = find(a), c = find(canonical[index[t + 2]]);
    if (r !== c) parent[c] = r;
  }
  const bounds = new Map();
  for (let t = 0; t < index.length; t++) {
    const v = index[t], root = find(canonical[v]);
    let box = bounds.get(root);
    if (!box) bounds.set(root, box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]);
    for (let k = 0; k < 3; k++) {
      const p = world[v * 3 + k];
      if (p < box[k]) box[k] = p;
      if (p > box[k + 3]) box[k + 3] = p;
    }
  }
  const keep = new Map();
  for (const [root, box] of bounds) {
    const size = Math.hypot(box[3] - box[0], box[4] - box[1], box[5] - box[2]);
    const dx = Math.max(box[0] - eye[0], 0, eye[0] - box[3]);
    const dy = Math.max(box[1] - eye[1], 0, eye[1] - box[4]);
    const dz = Math.max(box[2] - eye[2], 0, eye[2] - box[5]);
    keep.set(root, size >= minimum(Math.hypot(dx, dy, dz)));
  }
  const out = [];
  for (let t = 0; t < index.length; t += 3) {
    if (keep.get(find(canonical[index[t]]))) out.push(index[t], index[t + 1], index[t + 2]);
  }
  return Uint32Array.from(out);
}

/**
 * @param {typeof import('three')} THREE
 * @param {object} statics city statics root (meshes merged per chunk)
 * @param {object} [options]
 * @param {number[]} [options.viewpoint] where `window` detail is judged from (the bedroom window)
 */
export function createCityLod(THREE, statics, { viewpoint = [1.2, 1.6, 3.5], minTriangles = 1000 } = {}) {
  const entries = [];
  statics.updateMatrixWorld(true);
  statics.traverse(mesh => {
    if (!mesh.isMesh || !mesh.geometry.index || mesh.geometry.index.count / 3 < minTriangles) return;
    entries.push({ mesh, full: mesh.geometry.index, reduced: null });
  });
  let mode = 'full';
  let prepared = null;
  const point = new THREE.Vector3();

  async function prepare() {
    const started = performance.now();
    const stats = { meshes: 0, before: 0, after: 0, ms: 0 };
    for (const entry of entries) {
      const { geometry, matrixWorld } = entry.mesh;
      const position = geometry.attributes.position;
      const world = new Float32Array(position.count * 3);
      for (let v = 0; v < position.count; v++) {
        point.fromBufferAttribute(position, v).applyMatrix4(matrixWorld);
        world[v * 3] = point.x; world[v * 3 + 1] = point.y; world[v * 3 + 2] = point.z;
      }
      const index = prunePieces(entry.full.array, world, viewpoint);
      const before = entry.full.count / 3, after = index.length / 3;
      stats.before += before;
      stats.after += after;
      if (after > before * .97) continue;
      entry.reduced = new THREE.BufferAttribute(index, 1);
      stats.meshes++;
      // Yield between chunks so a loading screen keeps animating.
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    stats.ms = Math.round(performance.now() - started);
    return stats;
  }

  return {
    get mode() { return mode; },
    /** 'window' (small far pieces pruned) or 'full'. Resolves with pruning stats. */
    async set(next) {
      if (next === 'window') prepared ??= prepare();
      const stats = next === 'window' ? await prepared : null;
      mode = next;
      for (const entry of entries) if (entry.reduced) entry.mesh.geometry.setIndex(next === 'window' ? entry.reduced : entry.full);
      return stats;
    }
  };
}
