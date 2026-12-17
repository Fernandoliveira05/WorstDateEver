// The ice in the beer bucket: dressing, not physics.
//
// The bucket model ships with its 19 ice cubes baked into the same mesh as the
// bucket. They are not bodies and must never become bodies (a pile of free
// cubes against a bottle and a hollow bucket never rests), but they do have to
// look right next to the bottle: the bottle stands down in the ice, and when
// the player or the bird takes it out (or puts it back) the ice has to react.
//
//   splitBucketIce    separates the cubes from the bucket mesh, once, into one
//                     extra draw call whose vertices are moved on the CPU;
//   createIceBed      each frame, moves every cube with a damped spring toward
//                     a target: pushed out around the bottle's body while it is
//                     in the ice (the ice is arranged around/under it), slumped
//                     into the void and a little lower once it is out. Settled
//                     cubes cost nothing: updating stops until the bottle moves.
//
// Pure maths first (testable without a renderer); THREE is passed in like in
// the other date modules.

export const ICE_CUBE_MAX_SIZE = 0.06;        // m: bigger components are the bucket
export const ICE_CUBE_MAX_VERTICES = 48;      // a cube with split normals has 24
export const BOTTLE_RADIUS = 0.052;           // widest part of the bottle's body
export const BOTTLE_LENGTH = 0.302;
export const CUBE_RADIUS = 0.021;
export const ICE_INTERIOR = { x: 0.088, z: 0.088, floor: -0.045 }; // bucket-local clearance for cube centres
const SLUMP_DEPTH = 0.008;                    // how far the ice sinks where the bottle was
const SLUMP_INWARD = 0.006;                   // ... and slides toward the hole
const SLUMP_REACH = 0.1;                      // cubes this close to the old axis slump
const SPRING = 110;
const DAMPING = 7.5;
const TILT_PER_METER = 5;                     // radians of tumble per metre of displacement

/**
 * Closest point of the bottle's axis segment (bottom -> bottom + up * length) to
 * `point`. All plain {x,y,z}; returns a new array [x, y, z] and the parameter t.
 */
export function closestOnSegment(point, bottom, up, length) {
  const rx = point.x - bottom.x, ry = point.y - bottom.y, rz = point.z - bottom.z;
  const t = Math.max(0, Math.min(length, rx * up.x + ry * up.y + rz * up.z));
  return { x: bottom.x + up.x * t, y: bottom.y + up.y * t, z: bottom.z + up.z * t, t };
}

/**
 * Where a cube wants to rest. `home` is its baked position. With the bottle in
 * the ice (`bottle` = { bottom, up, length, radius }, all bucket-local) a cube
 * that would intersect it is pushed out to touch its surface and rides up a
 * little; without it, cubes near the old axis slump toward the hole.
 */
export function iceTarget(home, bottle, slumpAxis, out = { x: 0, y: 0, z: 0 }) {
  out.x = home.x; out.y = home.y; out.z = home.z;
  let displaced = false;
  if (bottle) {
    const p = closestOnSegment(home, bottle.bottom, bottle.up, bottle.length ?? BOTTLE_LENGTH);
    const reach = (bottle.radius ?? BOTTLE_RADIUS) + CUBE_RADIUS;
    let dx = home.x - p.x, dy = home.y - p.y, dz = home.z - p.z;
    const distance = Math.hypot(dx, dy, dz);
    if (distance < reach) {
      if (distance < 1e-5) {          // dead on the axis: fall away from the bucket centre
        dx = home.x || 1e-3; dz = home.z; dy = 0;
      }
      const scale = reach / Math.hypot(dx, dy, dz);
      out.x = p.x + dx * scale;
      out.y = p.y + dy * scale + (reach - distance) * 0.2;
      out.z = p.z + dz * scale;
      displaced = true;
    }
  } else if (slumpAxis) {
    const dx = home.x - slumpAxis.x, dz = home.z - slumpAxis.z;
    const distance = Math.hypot(dx, dz);
    if (distance < SLUMP_REACH) {
      const w = 1 - distance / SLUMP_REACH;
      displaced = true;
      out.y -= SLUMP_DEPTH * w;
      if (distance > 1e-5) { out.x -= dx / distance * SLUMP_INWARD * w; out.z -= dz / distance * SLUMP_INWARD * w; }
    }
  }
  // A cube that was moved stays inside the bucket's walls and above its floor.
  if (displaced) {
    out.x = Math.max(-ICE_INTERIOR.x, Math.min(ICE_INTERIOR.x, out.x));
    out.z = Math.max(-ICE_INTERIOR.z, Math.min(ICE_INTERIOR.z, out.z));
    out.y = Math.max(ICE_INTERIOR.floor, out.y);
  }
  return out;
}

/** Group welded vertices into connected components (indexed triangles). */
export function connectedComponents(positions, index) {
  const count = positions.length / 3;
  const parent = Array.from({ length: count }, (_, i) => i);
  const find = a => { while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; } return a; };
  const union = (a, b) => { parent[find(a)] = find(b); };
  const first = new Map();
  for (let i = 0; i < count; i++) {
    const key = `${Math.round(positions[i * 3] * 1e5)},${Math.round(positions[i * 3 + 1] * 1e5)},${Math.round(positions[i * 3 + 2] * 1e5)}`;
    if (first.has(key)) union(i, first.get(key)); else first.set(key, i);
  }
  for (let i = 0; i < index.length; i += 3) { union(index[i], index[i + 1]); union(index[i], index[i + 2]); }
  const groups = new Map();
  for (let i = 0; i < count; i++) {
    const root = find(i);
    let group = groups.get(root);
    if (!group) groups.set(root, group = { vertices: [], min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] });
    group.vertices.push(i);
    for (let k = 0; k < 3; k++) {
      group.min[k] = Math.min(group.min[k], positions[i * 3 + k]);
      group.max[k] = Math.max(group.max[k], positions[i * 3 + k]);
    }
  }
  return [...groups.values()].map(group => ({ ...group,
    center: group.min.map((v, k) => (v + group.max[k]) / 2),
    size: group.min.map((v, k) => group.max[k] - v) }));
}

/** Which components are ice: small, few vertices, inside the bucket's opening. */
export function isIceCube(component) {
  return component.vertices.length <= ICE_CUBE_MAX_VERTICES &&
    Math.max(...component.size) <= ICE_CUBE_MAX_SIZE &&
    Math.abs(component.center[0]) < 0.11 && Math.abs(component.center[2]) < 0.11;
}

/**
 * Split the bucket mesh in place: `mesh.geometry` keeps the bucket (rims,
 * handles, walls) and a new sibling mesh holds all the ice cubes. Returns null
 * when the mesh has no recognisable ice. The ice geometry stores every cube's
 * vertices relative to the cube centre so a cube can be moved and tilted alone.
 */
export function splitBucketIce(THREE, mesh) {
  const geometry = mesh.geometry;
  const positions = geometry.attributes.position.array;
  const index = geometry.index ? geometry.index.array : Uint32Array.from({ length: positions.length / 3 }, (_, i) => i);
  const components = connectedComponents(positions, index);
  const cubes = components.filter(isIceCube);
  if (!cubes.length) return null;
  const ice = new Set();
  const owner = new Map();
  cubes.forEach((cube, id) => { for (const v of cube.vertices) { ice.add(v); owner.set(v, id); } });

  const attributes = Object.keys(geometry.attributes);
  const shellIndex = [];
  const iceIndex = [];
  const iceVertices = [];             // original vertex ids, in the ice geometry's order
  const remap = new Map();
  for (let i = 0; i < index.length; i += 3) {
    const tri = [index[i], index[i + 1], index[i + 2]];
    if (!ice.has(tri[0])) { shellIndex.push(...tri); continue; }
    for (const v of tri) {
      if (!remap.has(v)) { remap.set(v, iceVertices.length); iceVertices.push(v); }
      iceIndex.push(remap.get(v));
    }
  }
  const iceGeometry = new THREE.BufferGeometry();
  for (const name of attributes) {
    const source = geometry.attributes[name];
    const size = source.itemSize;
    const array = new source.array.constructor(iceVertices.length * size);
    iceVertices.forEach((v, i) => { for (let k = 0; k < size; k++) array[i * size + k] = source.array[v * size + k]; });
    iceGeometry.setAttribute(name, new THREE.BufferAttribute(array, size, source.normalized));
  }
  iceGeometry.setIndex(iceIndex);
  const iceMesh = new THREE.Mesh(iceGeometry, mesh.material);
  iceMesh.name = 'ice-cubes';
  iceMesh.castShadow = mesh.castShadow;
  iceMesh.receiveShadow = mesh.receiveShadow;
  iceMesh.renderOrder = mesh.renderOrder;
  iceMesh.frustumCulled = false;      // cubes move; the bucket is tiny anyway

  const shell = new THREE.BufferGeometry();
  for (const name of attributes) shell.setAttribute(name, geometry.attributes[name]);
  shell.setIndex(shellIndex);
  shell.computeBoundingSphere();
  mesh.geometry = shell;

  const iceNormals = iceGeometry.attributes.normal;
  const rest = new Float32Array(iceGeometry.attributes.position.array);
  const vertexCube = new Int32Array(iceVertices.length);
  iceVertices.forEach((v, i) => { vertexCube[i] = owner.get(v); });
  iceGeometry.attributes.position.setUsage?.(THREE.DynamicDrawUsage);
  if (iceNormals) iceNormals.setUsage?.(THREE.DynamicDrawUsage);
  mesh.parent?.add(iceMesh);
  iceMesh.position.copy(mesh.position);
  iceMesh.quaternion.copy(mesh.quaternion);
  iceMesh.scale.copy(mesh.scale);
  return { mesh: iceMesh, shell: mesh, centers: cubes.map(cube => ({ x: cube.center[0], y: cube.center[1], z: cube.center[2] })),
    rest, vertexCube, hasNormals: Boolean(iceNormals) };
}

/**
 * Animate the split ice. `bottlePose()` returns the bottle in bucket-local space
 * ({ bottom: {x,y,z}, up: {x,y,z}, length?, radius? }) or null when it is not in
 * reach (absent, escaped, carried away). Call update(dt) every frame.
 */
export function createIceBed(THREE, ice, bottlePose) {
  const { centers, rest, vertexCube, mesh } = ice;
  const n = centers.length;
  const offset = centers.map(() => ({ x: 0, y: 0, z: 0 }));
  const velocity = centers.map(() => ({ x: 0, y: 0, z: 0 }));
  const target = { x: 0, y: 0, z: 0 };
  const tilt = new THREE.Quaternion();
  const axis = new THREE.Vector3();
  const vertex = new THREE.Vector3();
  const position = mesh.geometry.attributes.position;
  let slumpAxis = null;                // where the bottle last stood (bucket-local)
  let lastKey = null;
  let asleep = false;

  const targets = centers.map(() => ({ x: 0, y: 0, z: 0 }));

  function pose() {
    const bottle = bottlePose();
    if (!bottle) return null;
    // Only a bottle within the ice's reach matters; one in the air above or far
    // away leaves the ice to settle.
    const reach = BOTTLE_RADIUS + CUBE_RADIUS + .09;
    const top = bottle.bottom.y + (bottle.length ?? BOTTLE_LENGTH) * bottle.up.y;
    const low = Math.min(bottle.bottom.y, top);
    if (Math.abs(bottle.bottom.x) > reach + .12 || Math.abs(bottle.bottom.z) > reach + .12 || low > .13) return null;
    return bottle;
  }

  function write() {
    const out = position.array;
    for (let v = 0; v < vertexCube.length; v++) {
      const c = vertexCube[v];
      const o = offset[c];
      const home = centers[c];
      const r = rest[v * 3] - home.x, s = rest[v * 3 + 1] - home.y, t = rest[v * 3 + 2] - home.z;
      const length = Math.hypot(o.x, o.z);
      if (length > 1e-5) {
        // Tumble about the horizontal axis perpendicular to the slide.
        axis.set(o.z / length, 0, -o.x / length);
        tilt.setFromAxisAngle(axis, Math.min(.5, length * TILT_PER_METER));
        vertex.set(r, s, t).applyQuaternion(tilt);
        out[v * 3] = home.x + o.x + vertex.x; out[v * 3 + 1] = home.y + o.y + vertex.y; out[v * 3 + 2] = home.z + o.z + vertex.z;
      } else {
        out[v * 3] = home.x + o.x + r; out[v * 3 + 1] = home.y + o.y + s; out[v * 3 + 2] = home.z + o.z + t;
      }
    }
    position.needsUpdate = true;
    mesh.geometry.computeVertexNormals?.();
  }

  function update(dt) {
    const bottle = pose();
    if (bottle) slumpAxis = { x: bottle.bottom.x, z: bottle.bottom.z };
    const key = bottle ? [bottle.bottom.x, bottle.bottom.y, bottle.bottom.z, bottle.up.x, bottle.up.y, bottle.up.z]
      .map(v => Math.round(v * 2000)).join(',') : 'out';
    if (asleep && key === lastKey) return false;
    lastKey = key;
    asleep = false;
    const step = Math.min(dt, 1 / 30);
    let energy = 0;
    for (let i = 0; i < n; i++) {
      iceTarget(centers[i], bottle, slumpAxis, target);
      const o = offset[i], v = velocity[i];
      for (const k of ['x', 'y', 'z']) {
        const goal = target[k] - centers[i][k];
        v[k] += (SPRING * (goal - o[k]) - DAMPING * v[k]) * step;
        o[k] += v[k] * step;
        energy += Math.abs(v[k]) + Math.abs(goal - o[k]);
      }
    }
    write();
    if (energy < 0.004 * n) {
      asleep = true;
    }
    return true;
  }

  /** Snap to the resting arrangement (the bottle is in the ice at load). */
  function settle() {
    const bottle = pose();
    if (bottle) slumpAxis = { x: bottle.bottom.x, z: bottle.bottom.z };
    for (let i = 0; i < n; i++) {
      iceTarget(centers[i], bottle, slumpAxis, targets[i]);
      offset[i].x = targets[i].x - centers[i].x; offset[i].y = targets[i].y - centers[i].y; offset[i].z = targets[i].z - centers[i].z;
      velocity[i].x = velocity[i].y = velocity[i].z = 0;
    }
    lastKey = bottle ? [bottle.bottom.x, bottle.bottom.y, bottle.bottom.z, bottle.up.x, bottle.up.y, bottle.up.z]
      .map(v => Math.round(v * 2000)).join(',') : 'out';
    asleep = true;
    write();
  }

  return { update, settle, offsets: () => offset, isAsleep: () => asleep, count: n };
}
