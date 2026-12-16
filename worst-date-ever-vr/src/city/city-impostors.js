// Distant background neighbourhood impostors: one flat-shaded, vertex-coloured
// mesh ring around the playable blocks (geometry in city-impostors.mjs). It
// shares the city material (distance haze, night window glow) and one draw call
// with the same shader program as the city statics.
import { buildImpostorGeometry } from './city-impostors.mjs';

export function createCityImpostors(THREE, { materials, bounds, groundY = -.31, corridors, ...options } = {}) {
  const data = buildImpostorGeometry(bounds ?? { min: [-86, -82], max: [86, 90] }, groundY,
    { corridors, ...options });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(data.positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(data.colors, 4));
  geometry.computeVertexNormals();   // non-indexed: flat facets
  geometry.computeBoundingSphere();
  const material = materials.patch(new THREE.MeshBasicMaterial({ vertexColors: true }));
  material.name = 'city/impostors';
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'City impostors';
  mesh.castShadow = mesh.receiveShadow = false;
  mesh.matrixAutoUpdate = false;
  mesh.frustumCulled = false;   // rings the whole playable area
  return {
    mesh, triangles: data.triangles, buildings: data.buildings,
    dispose() { geometry.dispose(); material.dispose(); mesh.removeFromParent(); }
  };
}
