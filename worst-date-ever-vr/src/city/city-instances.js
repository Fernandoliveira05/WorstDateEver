// GPU-instanced city dressing: one THREE.InstancedMesh per prototype (trees,
// poles, lamps, bins, water tanks, AC units, antennas, parked cars), built from
// city-instances.glb (prototype meshes) and city-instances.json (transforms).
// `window` detail reorders each prototype's instances so distant small dressing
// is dropped with the same rule the static chunks use (city-lod.js).
import { buildInstanceMatrices, buildInstanceColors, applyInstanceOrder } from './city-instances.mjs';
import { pruneInstances, minimumPieceSize, WINDOW_INSTANCE_VIEW } from './city-lod.js';

export function createCityInstances(THREE, { prototypes, data, materials, viewpoint = [1.2, 1.6, 3.5], windowView = WINDOW_INSTANCE_VIEW } = {}) {
  const group = new THREE.Group();
  group.name = 'City instances';
  const meshes = [];
  const stats = { prototypes: 0, instances: 0, triangles: 0, windowInstances: 0, windowTriangles: 0, meshes: 0 };
  if (!prototypes || !data?.instances) {
    return { group, meshes, stats, setWindow() {}, dispose() { group.removeFromParent(); } };
  }
  const sources = new Map();
  const metaByNode = new Map();
  for (const [key, meta] of Object.entries(data.prototypes ?? {})) {
    if (meta?.node) metaByNode.set(meta.node, key);
  }
  prototypes.scene.updateMatrixWorld(true);
  prototypes.scene.traverse(object => {
    if (!object.isMesh) return;
    // GLTFLoader may wrap a multi-primitive node in a Group; map the mesh or
    // its parent name back to the prototype key.
    const key = metaByNode.get(object.name) ?? metaByNode.get(object.parent?.name);
    if (key && !sources.has(key)) sources.set(key, object);
  });
  const eye = Array.isArray(viewpoint) ? viewpoint : [viewpoint.x, viewpoint.y, viewpoint.z];
  const identity = new THREE.Matrix4();

  for (const [key, list] of Object.entries(data.instances)) {
    if (!Array.isArray(list) || !list.length) continue;
    const meta = data.prototypes?.[key];
    const source = sources.get(key);
    if (!meta || !source) {
      console.warn('[city] missing instance prototype', key);
      continue;
    }
    let geometry = source.geometry;
    if (source.matrixWorld && !source.matrixWorld.equals(identity)) {
      geometry = geometry.clone();
      geometry.applyMatrix4(source.matrixWorld);
    }
    const fullMatrices = buildInstanceMatrices(list);
    const fullColors = buildInstanceColors(list);
    const material = materials ? materials.adopt(source.material, fullColors ? 'instancedColor' : 'instanced') : source.material;
    const pick = pruneInstances(list, meta.diagonal ?? 1, eye, minimumPieceSize, windowView);
    const ordered = applyInstanceOrder(list, pick.order);
    const winMatrices = buildInstanceMatrices(ordered);
    const winColors = fullColors
      ? (buildInstanceColors(ordered) ?? new Float32Array(ordered.length * 3).fill(1))
      : null;
    const mesh = new THREE.InstancedMesh(geometry, material, list.length);
    mesh.name = `city instances ${key}`;
    mesh.matrixAutoUpdate = false;
    mesh.castShadow = mesh.receiveShadow = false;
    mesh.frustumCulled = false;   // instances span the whole city
    mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    mesh.instanceMatrix.array.set(fullMatrices);
    mesh.instanceMatrix.needsUpdate = true;
    if (fullColors) {
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(fullColors), 3);
      mesh.instanceColor.setUsage(THREE.StaticDrawUsage);
    }
    mesh.count = list.length;
    mesh.userData.prototype = key;
    group.add(mesh);
    const triangles = Math.round((geometry.index ? geometry.index.count : geometry.attributes.position.count) / 3);
    meshes.push({ mesh, key, fullCount: list.length, winCount: pick.count, fullMatrices, winMatrices, fullColors, winColors, triangles });
    stats.prototypes++;
    stats.instances += list.length;
    stats.triangles += triangles * list.length;
    stats.windowInstances += pick.count;
    stats.windowTriangles += triangles * pick.count;
  }
  stats.meshes = meshes.length;

  function apply(entry, windowMode) {
    const { mesh } = entry;
    mesh.instanceMatrix.array.set(windowMode ? entry.winMatrices : entry.fullMatrices);
    mesh.instanceMatrix.needsUpdate = true;
    mesh.count = windowMode ? entry.winCount : entry.fullCount;
    if (entry.fullColors && mesh.instanceColor) {
      mesh.instanceColor.array.set(windowMode ? entry.winColors : entry.fullColors);
      mesh.instanceColor.needsUpdate = true;
    }
  }

  return {
    group, meshes, stats,
    setWindow(on) { for (const entry of meshes) apply(entry, Boolean(on)); },
    dispose() {
      for (const entry of meshes) {
        entry.mesh.dispose?.();
        entry.mesh.geometry?.dispose?.();
      }
      group.removeFromParent();
    }
  };
}
