import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Vehicle coordinates are in metres. +Z is the nose, +X is the driver's left.
export function rideParts(T) {
  function paint(color, metalness = .08, roughness = .37) {
    return new T.MeshStandardMaterial({ color, metalness, roughness, side: T.DoubleSide });
  }
  const light = color => new T.MeshBasicMaterial({ color, toneMapped: false, side: T.DoubleSide });
  function put(parent, geometry, material, x = 0, y = 0, z = 0) {
    const mesh = new T.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }
  function box(parent, material, x, y, z, w, h, d, radius = 0) {
    return put(parent, radius ? new RoundedBoxGeometry(w, h, d, 2, radius) : new T.BoxGeometry(w, h, d), material, x, y, z);
  }
  function oval(parent, material, x, y, z, w, h, d) {
    const mesh = put(parent, new T.SphereGeometry(1, 22, 14), material, x, y, z);
    mesh.scale.set(w, h, d);
    return mesh;
  }
  function rod(parent, material, from, to, radius, sides = 10) {
    const a = new T.Vector3(...from), b = new T.Vector3(...to);
    const mesh = put(parent, new T.CylinderGeometry(radius, radius, a.distanceTo(b), sides), material);
    mesh.position.lerpVectors(a, b, .5);
    mesh.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), b.sub(a).normalize());
    return mesh;
  }
  function curve(parent, material, points, radius) {
    const path = new T.CatmullRomCurve3(points.map(p => new T.Vector3(...p)));
    return put(parent, new T.TubeGeometry(path, points.length * 4, radius, 8), material);
  }
  function hoop(parent, material, x, y, z, radius, thickness) {
    const ring = put(parent, new T.TorusGeometry(radius, thickness, 10, 40), material, x, y, z);
    ring.rotation.y = Math.PI / 2;
    return ring;
  }
  function panel(parent, material, points) {
    const geometry = new T.BufferGeometry();
    geometry.setAttribute('position', new T.Float32BufferAttribute(points.flat(), 3));
    const indices = [];
    for (let i = 2; i < points.length; i++) indices.push(0, i - 1, i);
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    return put(parent, geometry, material);
  }
  return { paint, light, put, box, oval, rod, curve, hoop, panel };
}

// Collapse stationary parts of a chassis or a single wheel by material.
// Moving subgroups and textured plates keep their own transforms and UVs.
export function batchParts(group) {
  const batches = new Map();
  for (const part of group.children) {
    if (!part.isMesh || part.material.map || part.material.transparent) continue;
    if (!batches.has(part.material)) batches.set(part.material, []);
    batches.get(part.material).push(part);
  }
  for (const parts of batches.values()) {
    if (parts.length < 2) continue;
    const geometries = parts.map(part => {
      part.updateMatrix();
      const g = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry;
      g.deleteAttribute('uv');
      g.applyMatrix4(part.matrix);
      if (g !== part.geometry) part.geometry.dispose();
      return g;
    });
    const combined = mergeGeometries(geometries);
    for (const geometry of geometries) geometry.dispose();
    for (const part of parts.slice(1)) part.removeFromParent();
    const first = parts[0];
    first.geometry = combined;
    first.position.set(0, 0, 0);
    first.quaternion.identity();
    first.scale.setScalar(1);
  }
}
