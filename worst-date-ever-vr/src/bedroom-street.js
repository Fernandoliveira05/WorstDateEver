import { fitSourced } from './date/sourced.js';

const facades = [
  ['street-shop-wide', [-4.20, 2.80, 14.02], [5.20, 5.60, 4.20], 0xd6b97e],
  ['street-shop-corner', [4.20, 2.80, 14.00], [5.20, 5.60, 4.20], 0x83a8a1],
  ['street-house-teal', [10.45, 2.40, 15.21], [3.60, 4.80, 2.80], 0xd4a279],
  ['street-house-pair', [-10.45, 2.40, 15.80], [3.60, 4.80, 2.80], 0xc2bea4]
];

export const STREET_MODELS = facades.map(([id]) => id);

// The scene export combines each material into one mesh. Clip only the old
// buildings, preserving the street, pavements, vegetation and moving traffic.
const keep = /Asphalt|Concrete|Floorboards|^street_Paint-(5C7A52|758C57)$/;
export function dressBedroomStreet(THREE, root, models) {
  const street = root.getObjectByName('Neighborhood meshes');
  if (!street) return;
  const replaced = [];
  const lanterns = [];
  for (const [id, center, size, paint] of facades) {
    const model = fitSourced(THREE, models[id], size, center);
    if (!model) continue;
    const [x, , z] = center;
    const [w, , d] = size;
    replaced.push(new THREE.Box3(
      new THREE.Vector3(x - w / 2 - .30, -.25, z - d / 2 - .33),
      new THREE.Vector3(x + w / 2 + .30, center[1] + size[1] / 2 + .45, z + d / 2 + .37)));
    model.traverse(mesh => {
      if (!mesh.isMesh) return;
      mesh.castShadow = false;
      const tint = material => {
        const color = material.clone();
        if (material.name === '_defaultMat') color.color.setHex(paint);
        if (material.name === 'window') {
          color.emissive.setHex(0xffb86e);
          lanterns.push(color);
        }
        return color;
      };
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(tint) : tint(mesh.material);
    });
    street.add(model);
  }

  root.updateWorldMatrix(true, true);
  const point = new THREE.Vector3();
  function inside(model, i) {
    return replaced.some(bounds => bounds.containsPoint(
      point.fromBufferAttribute(model.geometry.attributes.position, i).applyMatrix4(model.matrixWorld)));
  }
  root.traverse(mesh => {
    if (!mesh.isMesh || keep.test(mesh.name)) return;
    if (/^wde_1[4-9]$/.test(mesh.name)) {
      const bounds = new THREE.Box3().setFromObject(mesh);
      if (replaced.some(building => building.containsPoint(bounds.getCenter(point)))) mesh.visible = false;
      return;
    }
    if (!mesh.name.startsWith('street_') || !mesh.geometry.index) return;
    const index = mesh.geometry.index;
    const rest = [];
    for (let i = 0; i < index.count; i += 3) {
      const triangle = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
      if (!triangle.every(vertex => inside(mesh, vertex))) rest.push(...triangle);
    }
    if (rest.length !== index.count) mesh.geometry.setIndex(rest);
  });
  return night => { for (const window of lanterns) window.emissiveIntensity = night ? .68 : .045; };
}
