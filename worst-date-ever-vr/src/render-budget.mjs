/**
 * Low-level render budget helpers. Kept free of three.js imports so they can
 * be unit tested with plain objects and used from any renderer revision.
 */

function squaredDistance(position, anchor) {
  const x = Number(position?.x ?? 0) - anchor.x;
  const y = Number(position?.y ?? 0) - anchor.y;
  const z = Number(position?.z ?? 0) - anchor.z;
  return x * x + y * y + z * z;
}

/**
 * Keep the lights closest to the action.
 *
 * Every visible light is evaluated for every lit fragment, whether or not the
 * light actually reaches that fragment. Venue flavour lights are mostly
 * decoration around the room; the cheap win is keeping the few nearest the
 * table and letting the emissive bulbs carry the rest of the look.
 *
 * Lights with zero intensity (a QTE accent waiting to be switched on) or
 * `visible === false` are not candidates.
 */
export function selectNearestLights(lights, anchor, limit) {
  const candidates = (lights ?? []).filter(light =>
    light && light.visible !== false && Number(light.intensity ?? 1) > 0);
  candidates.sort((a, b) =>
    squaredDistance(a.position, anchor) - squaredDistance(b.position, anchor));
  return candidates.slice(0, Math.max(0, limit));
}

/**
 * Count the objects that matter for a per-frame budget: geometry, dynamic
 * matrices, lights and shadow casters. Used by the `?perf` log.
 */
export function runtimeCounts(root) {
  const counts = {
    objects: 0,
    meshes: 0,
    skinnedMeshes: 0,
    lights: 0,
    pointLights: 0,
    spotLights: 0,
    shadowLights: 0,
    shadowCasters: 0,
    matrixAutoUpdate: 0,
    matrixFrozen: 0
  };
  if (!root?.traverse) return counts;
  root.traverse(object => {
    counts.objects++;
    if (object.isMesh) counts.meshes++;
    if (object.isSkinnedMesh) counts.skinnedMeshes++;
    if (object.isLight) {
      counts.lights++;
      if (object.isPointLight) counts.pointLights++;
      if (object.isSpotLight) counts.spotLights++;
      if (object.castShadow) counts.shadowLights++;
    }
    if (object.castShadow && object.isMesh) counts.shadowCasters++;
    if (object.matrixAutoUpdate === false) counts.matrixFrozen++;
    else counts.matrixAutoUpdate++;
  });
  return counts;
}
