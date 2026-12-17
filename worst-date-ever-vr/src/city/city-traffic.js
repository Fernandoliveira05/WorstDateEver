// Renders the city traffic simulation (city-traffic-core.mjs) with instancing:
// one InstancedMesh per vehicle model, one for every wheel and one for the
// blob shadows. `update(dt)` advances the simulation and rewrites instance
// matrices from preallocated scratch objects (no per-frame allocations).

import { createTrafficSim, VEHICLE_TYPES } from './city-traffic-core.mjs';

function blobTexture(THREE) {
  const size = 32;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    // Rounded-rectangle falloff (the quad is stretched to the car footprint).
    const u = Math.abs((x + .5) / size * 2 - 1), v = Math.abs((y + .5) / size * 2 - 1);
    const d = Math.pow(Math.pow(u, 4) + Math.pow(v, 4), .25);
    const a = Math.max(0, Math.min(1, (1 - d) / .45));
    const i = (y * size + x) * 4;
    data[i] = data[i + 1] = data[i + 2] = 0;
    data[i + 3] = Math.round(a * a * 255);
  }
  const texture = new THREE.DataTexture(data, size, size);
  texture.needsUpdate = true;
  return texture;
}

/**
 * @param {typeof import('three')} THREE
 * @param {object} options
 * @param {object} options.graph lane graph (city-roads.mjs buildLaneGraph)
 * @param {object} options.vehicles loaded city-vehicles.glb (gltf)
 * @param {object} [options.materials] createCityMaterials() instance
 */
export function createCityTraffic(THREE, { graph, vehicles, materials, count, seed, y = -.27 } = {}) {
  const group = new THREE.Group();
  group.name = 'City traffic';
  const models = new Map();
  let wheelSource = null;
  vehicles.scene.traverse(object => {
    if (!object.isMesh) return;
    const name = object.name.replace(/^vehicle_/, '');
    if (name === 'wheel') wheelSource = object;
    else if (VEHICLE_TYPES[name]) models.set(name, object);
  });
  // Lengths come from the models themselves so spacing matches what is drawn.
  const lengths = {};
  for (const [name, mesh] of models) if (mesh.userData.length) lengths[name] = mesh.userData.length;
  const types = Object.fromEntries(Object.entries(VEHICLE_TYPES).filter(([name]) => models.has(name)));
  const sim = createTrafficSim(graph, { count, seed, types, lengths });

  const material = mesh => materials ? materials.adopt(mesh.material, 'instanced') : mesh.material;
  const batches = new Map();
  const slot = new Int16Array(sim.vehicles.length);
  for (const [i, vehicle] of sim.vehicles.entries()) {
    let batch = batches.get(vehicle.typeName);
    if (!batch) {
      const source = models.get(vehicle.typeName);
      batch = { source, users: [], mesh: null, wheels: source.userData.wheels ?? [], radius: source.userData.wheelRadius ?? .33 };
      batches.set(vehicle.typeName, batch);
    }
    slot[i] = batch.users.length;
    batch.users.push(i);
  }
  let wheelCount = 0;
  for (const [name, batch] of batches) {
    const mesh = new THREE.InstancedMesh(batch.source.geometry, material(batch.source), batch.users.length);
    mesh.name = `traffic ${name}`;
    mesh.frustumCulled = false;   // instances span the whole city
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    batch.mesh = mesh;
    group.add(mesh);
    wheelCount += batch.users.length * batch.wheels.length;
  }
  const wheels = wheelSource ? new THREE.InstancedMesh(wheelSource.geometry, material(wheelSource), wheelCount) : null;
  if (wheels) {
    wheels.name = 'traffic wheels';
    wheels.frustumCulled = false;
    wheels.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    group.add(wheels);
  }
  const shadowTexture = blobTexture(THREE);
  const shadowGeometry = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const shadows = new THREE.InstancedMesh(shadowGeometry, new THREE.MeshBasicMaterial({
    color: 0x000000, alphaMap: shadowTexture, transparent: true, opacity: .5, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
  }), sim.vehicles.length);
  shadows.name = 'traffic shadows';
  shadows.frustumCulled = false;
  shadows.renderOrder = 1;
  shadows.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  group.add(shadows);

  const body = new THREE.Matrix4(), part = new THREE.Matrix4(), spin = new THREE.Matrix4();
  const position = new THREE.Vector3(), scale = new THREE.Vector3(), quaternion = new THREE.Quaternion();
  const axisY = new THREE.Vector3(0, 1, 0);

  function write() {
    const { poses, vehicles: list } = sim;
    let w = 0;
    for (let i = 0; i < list.length; i++) {
      const vehicle = list[i];
      const batch = batches.get(vehicle.typeName);
      position.set(poses[i * 4], y, poses[i * 4 + 1]);
      quaternion.setFromAxisAngle(axisY, poses[i * 4 + 2]);
      scale.set(1, 1, 1);
      body.compose(position, quaternion, scale);
      batch.mesh.setMatrixAt(slot[i], body);
      if (wheels) {
        spin.makeRotationX(poses[i * 4 + 3]);
        const axles = batch.wheels;
        for (let k = 0; k < axles.length; k++) {
          part.makeScale(batch.radius, batch.radius, batch.radius).premultiply(spin);
          part.setPosition(axles[k][0], axles[k][1], axles[k][2]);
          wheels.setMatrixAt(w++, part.premultiply(body));
        }
      }
      const source = batch.source.userData;
      position.y = y + .012;
      scale.set((source.width ?? 1.8) * 1.15, 1, (source.length ?? vehicle.length) * 1.08);
      part.compose(position, quaternion, scale);
      shadows.setMatrixAt(i, part);
    }
    for (const batch of batches.values()) batch.mesh.instanceMatrix.needsUpdate = true;
    if (wheels) wheels.instanceMatrix.needsUpdate = true;
    shadows.instanceMatrix.needsUpdate = true;
  }
  write();

  return {
    group, sim,
    /** Advance traffic by dt seconds (clamped so a stalled tab does not teleport cars). */
    update(dt) {
      if (!group.visible) return;
      sim.step(Math.min(dt, .1));
      write();
    },
    /** Run the simulation ahead without rendering (e.g. before a cinematic). */
    warm(seconds) { sim.warm(seconds); write(); },
    dispose() {
      for (const batch of batches.values()) batch.mesh.dispose();
      wheels?.dispose();
      shadows.dispose();
      shadowGeometry.dispose();
      shadowTexture.dispose();
      shadows.material.dispose();
    }
  };
}
