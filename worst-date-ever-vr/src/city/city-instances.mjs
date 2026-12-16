// Pure helpers for the GPU-instanced small assets (trees, poles, lamps, bins,
// roof equipment, parked cars). Prototypes + transforms are produced by
// tools/city/build-city.py (city-instances.glb + city-instances.json); the
// THREE side lives in city-instances.js.

/** Column-major THREE.Matrix4 elements for each [x,y,z,yaw,scale,...] entry. */
export function buildInstanceMatrices(instances) {
  const out = new Float32Array(instances.length * 16);
  for (let i = 0; i < instances.length; i++) {
    const item = instances[i];
    const x = item[0], y = item[1], z = item[2];
    const yaw = item[3] ?? 0, scale = item[4] ?? 1;
    const c = Math.cos(yaw) * scale, s = Math.sin(yaw) * scale;
    const o = i * 16;
    out[o] = c; out[o + 1] = 0; out[o + 2] = -s; out[o + 3] = 0;
    out[o + 4] = 0; out[o + 5] = scale; out[o + 6] = 0; out[o + 7] = 0;
    out[o + 8] = s; out[o + 9] = 0; out[o + 10] = c; out[o + 11] = 0;
    out[o + 12] = x; out[o + 13] = y; out[o + 14] = z; out[o + 15] = 1;
  }
  return out;
}

/** Per-instance tint colours, or null when every instance is untinted white. */
export function buildInstanceColors(instances) {
  let tinted = false;
  for (const item of instances) {
    if (item.length < 8 || item[5] !== 1 || item[6] !== 1 || item[7] !== 1) { tinted = true; break; }
  }
  if (!tinted) return null;
  const out = new Float32Array(instances.length * 3);
  for (let i = 0; i < instances.length; i++) {
    const item = instances[i];
    out[i * 3] = item[5] ?? 1;
    out[i * 3 + 1] = item[6] ?? 1;
    out[i * 3 + 2] = item[7] ?? 1;
  }
  return out;
}

/** Reorder instance entries by an index list (see city-lod pruneInstances). */
export function applyInstanceOrder(instances, order) {
  const out = new Array(order.length);
  for (let i = 0; i < order.length; i++) out[i] = instances[order[i]];
  return out;
}

/** Compute triangle count from a glTF-ish geometry descriptor (optional helper). */
export function countInstanceTriangles(instances, prototypeTriangles) {
  let triangles = 0;
  for (const [key, list] of Object.entries(instances ?? {})) {
    triangles += (prototypeTriangles?.[key] ?? 0) * list.length;
  }
  return triangles;
}
