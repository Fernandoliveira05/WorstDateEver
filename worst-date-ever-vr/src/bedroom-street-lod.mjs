/**
 * One-time LOD pass for the street seen through the bedroom window.
 *
 * The window view renders ~500k triangles of street; a handful of merged paint
 * meshes alone are ~370k. They are far away (8-25 m) and read through a window
 * frame, so halving their triangle count is invisible in play while it buys a
 * large slice of the Quest 2 frame budget. Meshopt's simplifier is run once at
 * load, attribute-aware (colour/UV/normal) so flat paint stays flat.
 *
 * Nothing here touches the dynamic street actors (cars, pedestrians): they are
 * groups whose matrices update every frame and their silhouettes matter.
 */
import { MeshoptSimplifier } from 'meshoptimizer/meshopt_simplifier.module.js';

const WEIGHTS = Object.freeze({ color: .20, uv: .15, normal: .10 });

function attributesFor(geometry) {
  const weights = [];
  const arrays = [];
  const push = (name, weight) => {
    const attribute = geometry.attributes[name];
    if (!attribute) return;
    const array = attribute.array instanceof Float32Array
      ? attribute.array : Float32Array.from(attribute.array, value => value / 255);
    for (let i = 0; i < attribute.itemSize; i++) weights.push(weight);
    arrays.push(array);
  };
  push('normal', WEIGHTS.normal);
  push('color', WEIGHTS.color);
  push('uv', WEIGHTS.uv);
  return { weights, arrays };
}

function concatenate(arrays) {
  const total = arrays.reduce((sum, array) => sum + array.length, 0);
  const out = new Float32Array(total);
  let offset = 0;
  for (const array of arrays) { out.set(array, offset); offset += array.length; }
  return out;
}

/**
 * @param {object} THREE three namespace
 * @param {object} root bedroom root
 * @param {object} options
 * @param {string[]} options.groups groups to decimate (default street)
 * @param {(mesh: object) => boolean} options.exclude keep a mesh untouched
 * @param {number} options.minTriangles ignore small meshes
 * @param {number} options.attributeError error for attribute-aware simplification
 * @param {number} options.positionError error for the position-only fallback
 * @returns {Promise<{meshes:number, before:number, after:number, ms:number, skipped:number}>}
 */
export async function simplifyStreetGeometry(THREE, root, {
  groups = ['Neighborhood meshes'],
  exclude = () => false,
  minTriangles = 600,
  ratio = triangles => triangles > 100000 ? .10 : triangles > 10000 ? .20 : .45,
  attributeError = .035,
  positionError = .08
} = {}) {
  const started = performance.now();
  const stats = { meshes: 0, before: 0, after: 0, skipped: 0, ms: 0 };
  await MeshoptSimplifier.ready;
  MeshoptSimplifier.useExperimentalFeatures = true;

  const candidates = [];
  for (const name of groups) {
    const group = root.getObjectByName(name);
    if (!group) continue;
    group.traverse(mesh => {
      if (!mesh.isMesh || mesh.isSkinnedMesh || mesh.isInstancedMesh) return;
      if (Object.keys(mesh.geometry?.morphAttributes ?? {}).length) return;
      if (!mesh.geometry?.attributes?.position) return;
      if (exclude(mesh)) return;
      const count = mesh.geometry.index ? mesh.geometry.index.count : mesh.geometry.attributes.position.count;
      const triangles = count / 3;
      if (triangles < minTriangles) { stats.skipped++; return; }
      const target = Math.max(12, Math.floor(triangles * ratio(triangles) / 3) * 3);
      candidates.push({ mesh, triangles, target });
    });
  }

  for (const { mesh, triangles, target } of candidates) {
    const geometry = mesh.geometry;
    const { weights, arrays } = attributesFor(geometry);
    const position = geometry.attributes.position.array;
    const sourceIndex = geometry.index?.array ?? Uint32Array.from({ length: geometry.attributes.position.count }, (_, i) => i);
    let simplified = null;
    if (arrays.length) {
      const attributes = concatenate(arrays);
      try {
        simplified = MeshoptSimplifier.simplifyWithAttributes(
          new Uint32Array(sourceIndex), new Float32Array(position), 3,
          attributes, weights.length, weights, target * 3, attributeError, []
        )[0];
      } catch (error) {
        if (typeof console !== 'undefined') console.warn('[wde] street LOD skipped a mesh', error?.message ?? error);
      }
    }
    // Projected street surfaces (the `Surface-*-Projected` facades) resist
    // attribute-aware simplification: their UV changes a lot under edge
    // collapse, so the attribute error never lets the simplifier below ~99%.
    // They are 8-25 m behind the window glass and their texture is world-
    // projected, so a position-only simplification at a larger error is
    // invisible and still buys the triangles back. The original vertices are
    // re-indexed (a subset), so normals and UVs stay intact.
    if (!simplified || simplified.length >= sourceIndex.length * .7) {
      try {
        simplified = MeshoptSimplifier.simplify(
          new Uint32Array(sourceIndex), new Float32Array(position), 3,
          target * 3, positionError, []
        )[0];
      } catch (error) {
        simplified = null;
      }
    }
    if (!simplified || simplified.length >= sourceIndex.length) continue;
    geometry.setIndex(new THREE.BufferAttribute(simplified, 1));
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    stats.meshes++;
    stats.before += triangles;
    stats.after += simplified.length / 3;
  }
  stats.ms = Math.round(performance.now() - started);
  return stats;
}
