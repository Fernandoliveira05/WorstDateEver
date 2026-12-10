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
