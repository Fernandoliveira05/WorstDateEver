import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { batchStaticMeshes } from './static-matrices.mjs';

/**
 * Groups of the bedroom scene that only hold scenery which never moves, never
 * toggles its own visibility and never swaps its own material after setup.
 * Material *properties* may still change (time of day tints, lantern glow):
 * a batched mesh keeps the original material object.
 */
export const STATIC_BEDROOM_GROUPS = ['Neighborhood meshes', 'Static bedroom meshes', 'Acabamentos do quarto'];

/**
 * Merge the static scenery of the bedroom into one mesh per material and
 * geometry layout (Quest 2 draw-call budget). Every mesh with an ancestor in
 * `dynamic` (physics props, drawers, doors, garments, curtains, traffic,
 * window fixtures, pickables...) stays as authored, as do transparent,
 * skinned, instanced and morphed meshes (see batchStaticMeshes).
 *
 * Call it once, after every setup pass that replaces materials.
 * @returns {{ before: number, after: number, merged: number, batches: number }}
 */
export function batchBedroomStatics(THREE, root, dynamic, { groups = STATIC_BEDROOM_GROUPS } = {}) {
  const moving = dynamic instanceof Set ? dynamic : new Set(dynamic);
  const total = { before: 0, after: 0, merged: 0, batches: 0 };
  const exclude = mesh => {
    for (let object = mesh; object && object !== root; object = object.parent) {
      if (moving.has(object) || object.userData?.roomAction) return true;
    }
    return false;
  };
  for (const name of groups) {
    const group = root.getObjectByName(name);
    if (!group) continue;
    const paint = mergeFlatColorMeshes(THREE, group, { exclude });
    const result = batchStaticMeshes(THREE, group, { min: 2, exclude });
    total.before += paint.before + result.before - paint.after;
    total.merged += paint.merged + result.merged;
    total.batches += paint.batches + result.batches;
    total.after += result.after;
  }
  return total;
}

const TEXTURE_SLOTS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'alphaMap',
  'bumpMap', 'displacementMap', 'lightMap', 'envMap'];

/** A plain, untextured, opaque, non-glowing standard material with no shader hooks. */
function flatColor(material) {
  return material?.isMeshStandardMaterial && !material.isMeshPhysicalMaterial && !material.transparent &&
    material.visible !== false && material.depthWrite !== false && !material.vertexColors &&
    material.emissive.getHex() === 0 && TEXTURE_SLOTS.every(slot => !material[slot]) &&
    !Object.hasOwn(material, 'onBeforeCompile') && !Object.hasOwn(material, 'customProgramCacheKey');
}

/**
 * The scene export gives every flat paint colour its own material, so the
 * street and room render one draw call per colour. Meshes whose materials
 * differ only by colour are merged into one mesh per (roughness, metalness,
 * side, flatShading) with the colour baked into a vertex colour attribute.
 * Only position and normal are kept: an untextured material reads nothing
 * else.
 * @returns {{ before: number, after: number, merged: number, batches: number }}
 */
export function mergeFlatColorMeshes(THREE, root, { exclude = null, min = 2 } = {}) {
  root.updateWorldMatrix(true, true);
  const inverseRoot = root.matrixWorld.clone().invert();
  const groups = new Map();
  let before = 0;
  root.traverse(mesh => {
    if (!mesh.isMesh || mesh.isSkinnedMesh || mesh.isInstancedMesh || Array.isArray(mesh.material)) return;
    if (!flatColor(mesh.material) || exclude?.(mesh)) return;
    const geometry = mesh.geometry;
    if (!geometry?.attributes?.position || !geometry.attributes.normal ||
        Object.keys(geometry.morphAttributes ?? {}).length) return;
    before++;
    const { roughness, metalness, side, flatShading } = mesh.material;
    const key = [roughness.toFixed(2), metalness.toFixed(2), side, flatShading].join('|');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(mesh);
  });
  let merged = 0, batches = 0;
  const matrix = new THREE.Matrix4();
  for (const list of groups.values()) {
    if (list.length < min) continue;
    const copies = list.map(mesh => {
      matrix.multiplyMatrices(inverseRoot, mesh.matrixWorld);
      const source = mesh.geometry;
      const copy = new THREE.BufferGeometry();
      const position = source.attributes.position, normal = source.attributes.normal;
      const count = position.count;
      const positions = new Float32Array(count * 3), normals = new Float32Array(count * 3), colors = new Float32Array(count * 3);
      const { r, g, b } = mesh.material.color;
      for (let i = 0; i < count; i++) {
        positions.set([position.getX(i), position.getY(i), position.getZ(i)], i * 3);
        normals.set([normal.getX(i), normal.getY(i), normal.getZ(i)], i * 3);
        colors.set([r, g, b], i * 3);
      }
      copy.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      copy.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
      copy.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      if (source.index) copy.setIndex(Array.from(source.index.array.subarray(0, source.index.count)));
      copy.applyMatrix4(matrix);
      if (matrix.determinant() < 0 && copy.index) {
        const index = copy.index.array;
        for (let i = 0; i + 2 < index.length; i += 3) [index[i + 1], index[i + 2]] = [index[i + 2], index[i + 1]];
      }
      return copy;
    });
    // mergeGeometries needs all-indexed or all-raw inputs.
    const indexed = copies.every(copy => copy.index);
    const inputs = indexed ? copies : copies.map(copy => copy.index ? copy.toNonIndexed() : copy);
    let geometry = null;
    try { geometry = mergeGeometries(inputs, false); } catch { geometry = null; }
    for (const copy of new Set([...copies, ...inputs])) copy.dispose();
    if (!geometry) continue;
    const material = list[0].material.clone();
    material.color.setRGB(1, 1, 1);
    material.vertexColors = true;
    material.name = `Batched paint ${material.roughness.toFixed(2)}/${material.metalness.toFixed(2)}`;
    const batched = new THREE.Mesh(geometry, material);
    batched.name = `Batched paint (${list.length})`;
    batched.receiveShadow = list.some(mesh => mesh.receiveShadow);
    batched.castShadow = false;
    batched.layers.mask = list[0].layers.mask;
    batched.matrixAutoUpdate = false;
    batched.updateMatrix();
    root.add(batched);
    for (const mesh of list) mesh.removeFromParent();
    merged += list.length;
    batches++;
  }
  root.updateMatrixWorld(true);
  return { before, after: before - merged + batches, merged, batches };
}

/**
 * Share identical materials: three.js uploads uniforms and binds state per
 * material, and batching merges only meshes that share the very same object.
 * Two materials are identical when their serialisable state matches (colour,
 * maps, PBR terms, flags) and neither carries custom shader hooks.
 * @returns {number} meshes whose material was replaced by a shared twin
 */
export function shareIdenticalMaterials(root, { skip = () => false } = {}) {
  if (!root) return 0;
  const shared = new Map();
  let replaced = 0;
  const signature = material => {
    // Custom shader hooks are own properties; leave those materials alone.
    if (Object.hasOwn(material, 'onBeforeCompile') || Object.hasOwn(material, 'customProgramCacheKey')) return null;
    if (!material.isMeshStandardMaterial || Object.keys(material.userData ?? {}).length) return null;
    // Glowing materials (street lanterns, signals) are kept by reference and
    // re-lit at night; sharing one would leave its other users dark.
    if (material.emissive.getHex() !== 0) return null;
    const keys = ['type', 'color', 'emissive', 'emissiveIntensity', 'roughness', 'metalness', 'map', 'normalMap',
      'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'alphaMap', 'transparent', 'opacity', 'side',
      'vertexColors', 'flatShading', 'depthWrite', 'depthTest', 'alphaTest', 'visible', 'toneMapped', 'fog'];
    return keys.map(key => {
      const value = material[key];
      if (value?.isColor) return value.getHexString();
      if (value?.isTexture) return value.uuid;
      return String(value);
    }).join('|');
  };
  root.traverse(mesh => {
    if (!mesh.isMesh || Array.isArray(mesh.material) || skip(mesh)) return;
    const key = signature(mesh.material);
    if (key == null) return;
    const twin = shared.get(key);
    if (!twin) shared.set(key, mesh.material);
    else if (twin !== mesh.material) {
      mesh.material = twin;
      replaced++;
    }
  });
  return replaced;
}
