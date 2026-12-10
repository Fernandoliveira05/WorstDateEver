// The city's horizon skirt: outer ground + rings of low hills, one mesh, one
// draw call, no shadows, opaque. Geometry in city-horizon.mjs; the shading
// (city fog, far-plane squeeze) is the shared city material (CITY_HORIZON).
import { buildHorizonGeometry } from './city-horizon.mjs';

/**
 * @param {typeof import('three')} THREE
 * @param {object} statics city statics root (has the `ground` mesh)
 * @param {object} materials createCityMaterials() result
 */
export function createCityHorizon(THREE, statics, materials, options = {}) {
  const groundMesh = statics.getObjectByName('ground');
  const box = new THREE.Box3();
  if (groundMesh) box.setFromObject(groundMesh);
  else box.set(new THREE.Vector3(-146, -.16, -142), new THREE.Vector3(146, -.16, 150));
  const ground = { minX: box.min.x, maxX: box.max.x, minZ: box.min.z, maxZ: box.max.z, y: box.max.y };
  const groundColor = groundPaint(THREE, groundMesh) ?? [.33, .42, .2];

  const { positions, colors, triangles } = buildHorizonGeometry(ground, groundColor, options);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.computeVertexNormals();   // non-indexed: flat facets
  geometry.computeBoundingSphere();

  const material = materials.patch(new THREE.MeshBasicMaterial({ vertexColors: true }), { horizon: true, glowAlpha: false });
  material.name = 'city/horizon';
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'City horizon';
  mesh.castShadow = mesh.receiveShadow = false;
  mesh.matrixAutoUpdate = false;
  // Always around the viewer; the vertex shader keeps it inside the far plane,
  // which differs per camera (bedroom 170 m, flight 420 m).
  mesh.frustumCulled = false;
  const far = materials.uniforms.cityFar;
  mesh.onBeforeRender = (_renderer, _scene, camera) => { far.value = camera.far; };
  return { mesh, triangles, dispose() { geometry.dispose(); material.dispose(); } };
}

/**
 * Linear rgb the city ground is painted with: its palette texel (city_paint is
 * a colour atlas, the ground's UVs all point at one swatch) times its vertex
 * colour. Read once at load from the decoded image.
 */
function groundPaint(THREE, mesh) {
  if (!mesh) return null;
  const { color, uv } = mesh.geometry.attributes;
  const out = new THREE.Color(1, 1, 1);
  const image = mesh.material?.map?.image;
  if (uv && image?.width && typeof document !== 'undefined') {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 1;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      const u = THREE.MathUtils.euclideanModulo(uv.getX(0), 1), v = THREE.MathUtils.euclideanModulo(uv.getY(0), 1);
      const y = mesh.material.map.flipY ? 1 - v : v;
      context.drawImage(image, Math.floor(u * image.width), Math.floor(y * image.height), 1, 1, 0, 0, 1, 1);
      const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
      out.setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace);
    } catch (error) {
      console.warn('[city] horizon ground colour', error);
      return null;
    }
  } else if (!color) return null;
  if (color) out.multiply(new THREE.Color(color.getX(0), color.getY(0), color.getZ(0)));
  return [out.r, out.g, out.b];
}
