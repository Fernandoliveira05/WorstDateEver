import { Box3, BufferAttribute, Vector3 } from 'three';

const stepSeconds = 1 / 120;
const radius = .21;
const maxSpeed = .35;
const maxLift = .035;

export function createCurtain(mesh) {
  const geometry = mesh.geometry.clone();
  const source = geometry.getAttribute('position');
  const rest = new Float32Array(source.count * 3);
  for (let i = 0; i < source.count; i++) {
    rest[i * 3] = source.getX(i);
    rest[i * 3 + 1] = source.getY(i);
    rest[i * 3 + 2] = source.getZ(i);
  }
  const position = new BufferAttribute(rest.slice(), 3);
  geometry.setAttribute('position', position);
  const restBox = new Box3().setFromBufferAttribute(position);
  geometry.boundingBox = restBox.clone().expandByScalar(maxLift);
  geometry.computeBoundingSphere();
  geometry.boundingSphere.radius += maxLift;
  mesh.geometry = geometry;

  const neighbors = Array.from({ length: source.count }, () => new Set());
  const index = geometry.getIndex();
  for (let i = 0; i < index.count; i += 3) {
    for (let j = 0; j < 3; j++) {
      const a = index.getX(i + j);
      const b = index.getX(i + (j + 1) % 3);
      neighbors[a].add(b);
      neighbors[b].add(a);
    }
  }
  const joints = neighbors.map(link => [...link]);
  const pinned = joints.map((_, i) => rest[i * 3 + 1] >= restBox.max.y - .014);
  const edges = joints.flatMap((list, a) => list.filter(b => a < b).map(b => {
    const span = Math.hypot(rest[a * 3] - rest[b * 3], rest[a * 3 + 1] - rest[b * 3 + 1]);
    return [a, b, Math.max(.0015, span * .40)];
  }));
  // The solver below runs 120 times a second per vertex: flat typed arrays
  // (same order, same arithmetic) instead of arrays of arrays and destructured
  // edge tuples, which allocated and chased pointers on every pass.
  const jointStart = new Uint32Array(source.count + 1);
  for (let i = 0; i < source.count; i++) jointStart[i + 1] = jointStart[i] + joints[i].length;
  const jointList = new Uint32Array(jointStart[source.count]);
  for (let i = 0; i < source.count; i++) jointList.set(joints[i], jointStart[i]);
  const edgeA = Uint32Array.from(edges, edge => edge[0]);
  const edgeB = Uint32Array.from(edges, edge => edge[1]);
  const edgeLimit = Float64Array.from(edges, edge => edge[2]);
  const edgeCount = edges.length;
  const pinnedFlags = Uint8Array.from(pinned, flag => (flag ? 1 : 0));
  const bounds = restBox.clone().expandByVector(new Vector3(.035, .035, .065));
  const local = new Vector3();
  const velocity = new Float32Array(source.count);
  let offset = new Float32Array(source.count);
  let next = new Float32Array(source.count);
  let active = false;
  let time = 0;

  const triangles = index?.array ?? null;
  // geometry.computeVertexNormals() with the same arithmetic (float32
  // accumulation, area-weighted face normals, normalize as x * (1 / length))
  // on bare typed arrays: no Vector3 per corner, no attribute accessors.
  let normalAttribute = geometry.getAttribute('normal');
  let normalArray = null, normalStride = 3, normalOffset = 0;
  function bindNormals() {
    normalAttribute = geometry.getAttribute('normal');
    if (!normalAttribute || normalAttribute.itemSize !== 3) { normalArray = null; return; }
    const interleaved = normalAttribute.isInterleavedBufferAttribute === true;
    normalArray = interleaved ? normalAttribute.data.array : normalAttribute.array;
    if (!(normalArray instanceof Float32Array)) { normalArray = null; return; }
    normalStride = interleaved ? normalAttribute.data.stride : 3;
    normalOffset = interleaved ? normalAttribute.offset : 0;
  }
  bindNormals();
  function updateNormals() {
    if (!normalArray || !triangles) {
      geometry.computeVertexNormals();
      bindNormals();
      return;
    }
    const p = position.array, n = normalArray, stride = normalStride, base = normalOffset;
    const count = source.count;
    for (let v = 0, k = base; v < count; v++, k += stride) { n[k] = 0; n[k + 1] = 0; n[k + 2] = 0; }
    for (let t = 0; t < triangles.length; t += 3) {
      const a = triangles[t] * 3, b = triangles[t + 1] * 3, c = triangles[t + 2] * 3;
      const cbx = p[c] - p[b], cby = p[c + 1] - p[b + 1], cbz = p[c + 2] - p[b + 2];
      const abx = p[a] - p[b], aby = p[a + 1] - p[b + 1], abz = p[a + 2] - p[b + 2];
      const x = cby * abz - cbz * aby, y = cbz * abx - cbx * abz, z = cbx * aby - cby * abx;
      const na = triangles[t] * stride + base, nb = triangles[t + 1] * stride + base, nc = triangles[t + 2] * stride + base;
      n[na] += x; n[na + 1] += y; n[na + 2] += z;
      n[nb] += x; n[nb + 1] += y; n[nb + 2] += z;
      n[nc] += x; n[nc + 1] += y; n[nc + 2] += z;
    }
    for (let v = 0, k = base; v < count; v++, k += stride) {
      const x = n[k], y = n[k + 1], z = n[k + 2];
      const scale = 1 / (Math.sqrt(x * x + y * y + z * z) || 1);
      n[k] = x * scale; n[k + 1] = y * scale; n[k + 2] = z * scale;
    }
    normalAttribute.needsUpdate = true;
  }

  function touch(worldPoint, impulse) {
    if (Math.abs(impulse) < .001) return;
    mesh.worldToLocal(local.copy(worldPoint));
    if (!bounds.containsPoint(local)) return;
    for (let i = 0; i < source.count; i++) {
      if (pinned[i]) continue;
      const dx = rest[i * 3] - local.x;
      const dy = rest[i * 3 + 1] - local.y;
      const weight = 1 - (dx * dx + dy * dy) / (radius * radius);
      if (weight <= 0) continue;
      const limit = Math.max(-.3, Math.min(.3, impulse));
      velocity[i] = Math.max(-maxSpeed, Math.min(maxSpeed, velocity[i] + limit * weight * weight));
      active = true;
    }
  }

  function tick(delta) {
    if (!active) return;
    time += Math.min(delta, .05);
    let motion = false;
    let update = false;
    while (time >= stepSeconds) {
      time -= stepSeconds;
      update = true;
      motion = false;
      for (let i = 0; i < source.count; i++) {
        if (pinnedFlags[i]) continue;
        let mean = 0;
        const from = jointStart[i], to = jointStart[i + 1];
        for (let j = from; j < to; j++) mean += offset[jointList[j]];
        const stretch = mean / Math.max(to - from, 1) - offset[i];
        const acceleration = stretch * 380 - offset[i] * 61 - velocity[i] * 7.5;
        velocity[i] = Math.max(-maxSpeed, Math.min(maxSpeed, velocity[i] + acceleration * stepSeconds));
        const raw = offset[i] + velocity[i] * stepSeconds;
        next[i] = Math.max(-maxLift, Math.min(maxLift, raw));
        if (Math.abs(raw) > maxLift) velocity[i] = 0;
        motion ||= Math.abs(next[i]) > .00022 || Math.abs(velocity[i]) > .0014;
      }
      for (let pass = 0; pass < 3; pass++) {
        for (let e = 0; e < edgeCount; e++) {
          const a = edgeA[e], b = edgeB[e], limit = edgeLimit[e];
          const difference = next[a] - next[b];
          const excess = difference - Math.max(-limit, Math.min(limit, difference));
          if (excess === 0 || (pinnedFlags[a] && pinnedFlags[b])) continue;
          if (!pinnedFlags[a]) next[a] -= excess * (pinnedFlags[b] ? 1 : .5);
          if (!pinnedFlags[b]) next[b] += excess * (pinnedFlags[a] ? 1 : .5);
        }
      }
      [offset, next] = [next, offset];
    }
    if (!update) return;
    if (!motion) {
      offset.fill(0);
      velocity.fill(0);
      time = 0;
    }
    for (let i = 0; i < source.count; i++) position.setZ(i, rest[i * 3 + 2] + offset[i]);
    position.needsUpdate = true;
    updateNormals();
    active = motion;
  }

  return { touch, tick, updateNormals };
}
