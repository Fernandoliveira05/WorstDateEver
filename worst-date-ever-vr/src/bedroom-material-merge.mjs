/**
 * Quest 2 draw-call budget: fold the bedroom's many single-colour materials
 * into a small palette of shared vertex-colour materials.
 *
 * The scene export gives every flat paint colour its own material, so the
 * prop batches (`createPropBatches`) render one draw call per colour. Meshes
 * whose materials differ only by colour (and, for standard materials, by
 * near-identical roughness/metalness) are re-tinted through a per-vertex
 * `color` attribute instead, and their material is replaced by a shared
 * white/vertex-colour twin. `createPropBatches` then folds them into one
 * batch per palette entry instead of one per colour.
 *
 * Only opaque, untextured, flat materials with no custom shader hooks are
 * touched. Metallic materials keep their own material (metalness is not
 * quantised away), and textured `Surface-*`/`Paint-*` finishes are left for
 * the texture-atlas pass. Every mesh keeps its own geometry and the source
 * material object is never mutated: a grabbable prop still picks, grasps and
 * breaks exactly as before.
 */

const TEXTURE_SLOTS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap',
  'alphaMap', 'bumpMap', 'displacementMap', 'lightMap', 'envMap', 'specularMap', 'gradientMap'];

/** Below this metalness the paint is treated as dielectric (metalness → 0). */
const METALLIC_FLOOR = 0.03;

function flatColorMaterial(material) {
  if (!material || material.visible === false || material.transparent) return false;
  if (material.depthWrite === false || material.vertexColors) return false;
  if (Object.hasOwn(material, 'onBeforeCompile') || Object.hasOwn(material, 'customProgramCacheKey')) return false;
  if (material.wdeAnimated) return false; // per-frame colour animation (signals, car lamps, clouds, panes)
  if (Object.keys(material.userData ?? {}).length) return false;
  if (material.isMeshStandardMaterial && !material.isMeshPhysicalMaterial) {
    if (material.emissive.getHex() !== 0) return false;
    if (TEXTURE_SLOTS.some(slot => material[slot])) return false;
    return true;
  }
  if (material.isMeshBasicMaterial) {
    // Canvas screens swap their map per mesh and must stay separate.
    if (material.map) return false;
    return true;
  }
  return false;
}

const quant = value => Math.round(value * 20) / 20;

/**
 * Re-tint flat-colour meshes under `groups` with shared vertex-colour palette
 * materials. Run once, after static batching and street LOD, before
 * `createPropBatches`.
 *
 * @param {object} THREE three namespace
 * @param {object} root bedroom root
 * @param {object} options
 * @param {string[]} options.groups group names to scan (defaults to every mesh)
 * @param {(mesh: object) => boolean} options.exclude meshes to leave untouched
 * @returns {{baked:number, materials:number, skippedMetallic:number}}
 */
export function mergePropMaterials(THREE, root, { groups = null, exclude = () => false } = {}) {
  const shared = new Map();
  const bakedGeometry = new Map(); // geometry -> colour it was baked with (guards shared geometry)
  let baked = 0;
  let skippedMetallic = 0;

  const paletteFor = material => {
    let key, roughness, metalness;
    if (material.isMeshStandardMaterial) {
      roughness = quant(material.roughness);
      metalness = material.metalness < METALLIC_FLOOR ? 0 : quant(material.metalness);
      key = `std|${material.side}|${material.flatShading ? 1 : 0}|${roughness}|${metalness}`;
    } else {
      key = `basic|${material.side}|${material.flatShading ? 1 : 0}|${material.toneMapped ? 1 : 0}|${material.fog ? 1 : 0}`;
    }
    let twin = shared.get(key);
    if (!twin) {
      twin = material.clone();
      twin.color.setRGB(1, 1, 1);
      twin.vertexColors = true;
      twin.name = `Prop palette ${key}`;
      if (material.isMeshStandardMaterial) {
        twin.roughness = roughness;
        twin.metalness = metalness;
      }
      shared.set(key, twin);
    }
    return twin;
  };

  const visit = mesh => {
    if (!mesh.isMesh || mesh.isSkinnedMesh || mesh.isInstancedMesh) return;
    if (Array.isArray(mesh.material)) return;
    if (Object.keys(mesh.geometry?.morphAttributes ?? {}).length) return;
    if (!mesh.geometry?.attributes?.position) return;
    if (exclude(mesh)) return;
    // Already-merged geometry (the city chunks) opts out with userData.noBatch.
    for (let object = mesh; object; object = object.parent) if (object.userData?.noBatch) return;
    const material = mesh.material;
    if (!flatColorMaterial(material)) return;
    if (material.isMeshStandardMaterial && material.metalness >= METALLIC_FLOOR) {
      skippedMetallic++;
      return;
    }
    const geometry = mesh.geometry;
    const color = material.color;
    const previous = bakedGeometry.get(geometry);
    if (previous) {
      // A shared geometry already re-tinted by another mesh. Reuse its colour
      // only when it matches, otherwise leave this mesh on its own material.
      if (!previous.equals(color)) return;
      mesh.material = paletteFor(material);
      baked++;
      return;
    }
    const count = geometry.attributes.position.count;
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      colors[i * 3] = color.r;
      colors[i * 3 + 1] = color.g;
      colors[i * 3 + 2] = color.b;
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    bakedGeometry.set(geometry, color.clone());
    mesh.material = paletteFor(material);
    baked++;
  };

  for (const name of groups ?? []) {
    const group = root.getObjectByName(name);
    if (group) group.traverse(visit);
  }
  if (!groups) root.traverse(visit);

  return { baked, materials: shared.size, skippedMetallic };
}
