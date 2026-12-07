// Light-aware tessellation (glTF Transform document transform).
//
// The bedroom and the bistro light their lamps per vertex (src/vertex-lights.mjs).
// A 2 m floorboard quad 40 cm from the bedside lamp has its vertices outside
// the lamp's pool, so interpolating per-vertex light across it would lose the
// pool that per-fragment lighting drew. This step splits exactly those edges
// at their midpoints until every edge inside a light's range is short relative
// to its distance from the light.
//
// It is shape-preserving: new vertices lie on the original flat triangles and
// every attribute is linearly interpolated (normals/tangents renormalised),
// so the silhouette, UVs and shading normals are unchanged. The edge decision
// depends only on the two endpoint positions, so the duplicated vertices of a
// UV seam or hard edge split identically on both sides: no T-junctions.
// Idempotent: a refined mesh already satisfies the criterion.

const TRIANGLES = 4;

/**
 * @param {{position: number[], range: number}[]} lights demoted (per-vertex) point/spot lights, world space
 * @param {object} [options]
 * @param {number} [options.maxRatio=.5] longest allowed edge, as a fraction of its distance to the light
 * @param {number} [options.minDistance=.12] distances closer than this count as this (bulb radius)
 * @param {number} [options.minEdge=.03] never split edges shorter than this (metres)
 * @param {number} [options.maxLevels=16] high enough that minEdge, not the level cap, ends the refinement (idempotent)
 * @param {(stats: object) => void} [options.report]
 */
export function lightTessellation(lights, { maxRatio = .5, minDistance = .12, minEdge = .03, maxLevels = 16, report } = {}) {
  return document => {
    const root = document.getRoot();
    const instances = new Map(); // mesh -> world matrices
    for (const node of root.listNodes()) {
      const mesh = node.getMesh();
      if (!mesh) continue;
      if (!instances.has(mesh)) instances.set(mesh, []);
      instances.get(mesh).push(node.getWorldMatrix());
    }
    const stats = { primitives: 0, trianglesBefore: 0, trianglesAfter: 0 };
    for (const [mesh, matrices] of instances) {
      for (const prim of mesh.listPrimitives()) {
        if (prim.getMode() !== TRIANGLES || !prim.getIndices()) continue;
        if (prim.getAttribute('JOINTS_0') || prim.listTargets().length) continue; // skinned / morphing: dynamic anyway
        const before = prim.getIndices().getCount() / 3;
        const after = refinePrimitive(document, prim, matrices, lights, { maxRatio, minDistance, minEdge, maxLevels });
        if (after !== before) {
          stats.primitives++;
          stats.trianglesBefore += before;
          stats.trianglesAfter += after;
        }
      }
    }
    report?.(stats);
  };
}

function transform(m, x, y, z, out) {
  out[0] = m[0] * x + m[4] * y + m[8] * z + m[12];
  out[1] = m[1] * x + m[5] * y + m[9] * z + m[13];
  out[2] = m[2] * x + m[6] * y + m[10] * z + m[14];
  return out;
}

function needsSplit(pa, pb, matrices, lights, options) {
  const a = [0, 0, 0], b = [0, 0, 0];
  for (const m of matrices) {
    transform(m, pa[0], pa[1], pa[2], a);
    transform(m, pb[0], pb[1], pb[2], b);
    const length = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    if (length < options.minEdge) continue;
    const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, mz = (a[2] + b[2]) / 2;
    for (const light of lights) {
      const [lx, ly, lz] = light.position;
      // Closest distance from the light to the edge, so a long edge passing
      // right under the bulb is caught even when its midpoint is far.
      const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
      const t = Math.max(0, Math.min(1, ((lx - a[0]) * dx + (ly - a[1]) * dy + (lz - a[2]) * dz) / (length * length)));
      const near = Math.hypot(a[0] + dx * t - lx, a[1] + dy * t - ly, a[2] + dz * t - lz);
      if (near > light.range) continue;
      const distance = Math.max(options.minDistance, Math.min(near, Math.hypot(mx - lx, my - ly, mz - lz)));
      if (length > options.maxRatio * distance) return true;
    }
  }
  return false;
}

function refinePrimitive(document, prim, matrices, lights, options) {
  const semantics = prim.listSemantics();
  const attributes = semantics.map(semantic => prim.getAttribute(semantic));
  const position = prim.getAttribute('POSITION');
  // Work on plain arrays; written back once at the end.
  const data = attributes.map(accessor => {
    const size = accessor.getElementSize();
    const values = [];
    const element = new Array(size);
    for (let i = 0; i < accessor.getCount(); i++) values.push(accessor.getElement(i, element).slice());
    return values;
  });
  const positions = data[semantics.indexOf('POSITION')];
  let indices = Array.from(prim.getIndices().getArray());
  let changed = false;

  for (let level = 0; level < options.maxLevels; level++) {
    const midpoint = new Map(); // "lo:hi" -> new vertex index, or -1 = no split
    const splitOf = (i, j) => {
      const key = i < j ? i + ':' + j : j + ':' + i;
      let value = midpoint.get(key);
      if (value === undefined) {
        value = needsSplit(positions[i], positions[j], matrices, lights, options) ? addMidpoint(i, j) : -1;
        midpoint.set(key, value);
      }
      return value;
    };
    function addMidpoint(i, j) {
      const index = positions.length;
      semantics.forEach((semantic, k) => {
        const a = data[k][i], b = data[k][j];
        const v = a.map((x, c) => (x + b[c]) / 2);
        if (semantic === 'NORMAL' || semantic === 'TANGENT') {
          const length = Math.hypot(v[0], v[1], v[2]) || 1;
          v[0] /= length; v[1] /= length; v[2] /= length;
          if (semantic === 'TANGENT') v[3] = a[3];
        }
        data[k].push(v);
      });
      return index;
    }
    const next = [];
    let splits = 0;
    for (let t = 0; t < indices.length; t += 3) {
      const v = [indices[t], indices[t + 1], indices[t + 2]];
      const m = [splitOf(v[0], v[1]), splitOf(v[1], v[2]), splitOf(v[2], v[0])];
      const count = m.filter(x => x >= 0).length;
      if (count === 0) { next.push(v[0], v[1], v[2]); continue; }
      splits++;
      if (count === 3) {
        next.push(v[0], m[0], m[2], m[0], v[1], m[1], m[2], m[1], v[2], m[0], m[1], m[2]);
        continue;
      }
      // Rotate (keeping the winding) so the pattern is canonical.
      let r = 0;
      if (count === 1) r = m.findIndex(x => x >= 0);          // split edge -> e0
      else r = (m.findIndex(x => x < 0) + 1) % 3;              // unsplit edge -> e2
      const V = [v[r], v[(r + 1) % 3], v[(r + 2) % 3]];
      const M = [m[r], m[(r + 1) % 3], m[(r + 2) % 3]];
      if (count === 1) next.push(V[0], M[0], V[2], M[0], V[1], V[2]);
      else next.push(M[0], V[1], M[1], V[0], M[0], M[1], V[0], M[1], V[2]);
    }
    if (!splits) break;
    indices = next;
    changed = true;
  }
  if (!changed) return indices.length / 3;

  semantics.forEach((semantic, k) => {
    const accessor = attributes[k];
    const size = accessor.getElementSize();
    const ArrayType = accessor.getArray().constructor;
    const out = new ArrayType(data[k].length * size);
    // setElement handles normalised integer attributes.
    const copy = document.createAccessor(accessor.getName()).setArray(out).setType(accessor.getType())
      .setNormalized(accessor.getNormalized()).setBuffer(accessor.getBuffer());
    for (let i = 0; i < data[k].length; i++) copy.setElement(i, data[k][i]);
    prim.setAttribute(semantic, copy);
  });
  const IndexArray = positions.length > 65535 ? Uint32Array : Uint16Array;
  prim.setIndices(document.createAccessor(prim.getIndices().getName()).setArray(new IndexArray(indices))
    .setType('SCALAR').setBuffer(prim.getIndices().getBuffer()));
  return indices.length / 3;
}
