// Interior cull for the opening flight.
//
// While the camera is outdoors and the bedroom window is out of view, nothing
// inside the bedroom can be seen (the city's house wraps the room), so its
// furniture and props need not be drawn. Only meshes whose whole world bounds
// lie inside the room volume are hidden: the room shell, lights, the sky, the
// street walkers and the city (house, sill, traffic) are never touched.
//
// The previous `setBedroomInteriorVisible` hook hid every sibling along the
// city's ancestor chain, which took the sky, the city statics and the traffic
// with it (the plum "black frame" mid-flight). This one is selective and
// restores each mesh's own `visible` exactly.

/**
 * @param {typeof import('three')} THREE
 * @param {object} o
 * @param {object} o.root       Object3D to scan (the scene)
 * @param {{min:number[], max:number[]}} o.room  bedroom volume (bedroom-window.json `room`)
 * @param {object[]} [o.exclude] subtrees never culled (city group, bird, camera rig)
 * @param {number} [o.margin]   metres the bounds may poke past the room box
 */
export function createInteriorCull(THREE, { root, room, exclude = [], margin = .02 }) {
  const volume = new THREE.Box3(new THREE.Vector3(...room.min), new THREE.Vector3(...room.max)).expandByScalar(margin);
  const skip = new Set(exclude.filter(Boolean));
  const box = new THREE.Box3();
  let members = null;
  let hidden = null;

  function collect() {
    members = [];
    root.updateMatrixWorld(true);
    const walk = object => {
      if (skip.has(object) || object.isCamera) return;
      if (object.isMesh && !object.isSkinnedMesh) {
        box.makeEmpty();
        if (object.isBatchedMesh || object.isInstancedMesh) {
          object.computeBoundingBox?.();
          if (object.boundingBox) box.copy(object.boundingBox).applyMatrix4(object.matrixWorld);
        } else if (object.geometry?.attributes?.position) {
          if (!object.geometry.boundingBox) object.geometry.computeBoundingBox();
          box.copy(object.geometry.boundingBox).applyMatrix4(object.matrixWorld);
        }
        if (!box.isEmpty() && volume.containsBox(box)) members.push(object);
      }
      for (const child of object.children) walk(child);
    };
    walk(root);
  }

  return {
    get count() { return members?.length ?? 0; },
    /** Meshes the cull can hide (for the pre-gate texture/geometry warm-up). */
    get objects() { if (!members) collect(); return members; },
    get hidden() { return Boolean(hidden); },
    set(show) {
      if (show) {
        if (!hidden) return;
        for (const [mesh, was] of hidden) mesh.visible = was;
        hidden = null;
        return;
      }
      if (hidden) return;
      if (!members) collect();
      hidden = new Map();
      for (const mesh of members) {
        hidden.set(mesh, mesh.visible);
        mesh.visible = false;
      }
    }
  };
}

/**
 * Angle (degrees) a window `width` metres wide subtends from `distance` metres.
 */
export function windowSubtendedDegrees(width, distance) {
  if (!(distance > 0)) return 180;
  return 2 * Math.atan(width / 2 / distance) * 180 / Math.PI;
}

/**
 * Whether the bedroom interior must be drawn from outside, decided each frame
 * from the window alone (the room is only ever seen through it):
 *  - the window must be in the view frustum (the original rule), and
 *  - it must subtend at least `minDegrees`: from the 100 m of the city
 *    establishing shot the window is a ~0.9 deg speck (a handful of pixels in
 *    the headset) and the 300 draw calls / 700 k triangles of furniture behind
 *    it cannot be resolved. Hysteresis (`release` x `minDegrees`) keeps the
 *    switch from chattering when the camera hovers at the threshold.
 * @returns {boolean} true = draw the interior
 */
export function shouldDrawInterior({ inFrustum, width, distance, minDegrees = 0, wasShown = true, release = .85 }) {
  if (!inFrustum) return false;
  if (!(minDegrees > 0)) return true;
  const angle = windowSubtendedDegrees(width, distance);
  return angle >= (wasShown ? minDegrees * release : minDegrees);
}
